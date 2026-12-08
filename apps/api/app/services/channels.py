"""
Provider-independent communication layer (spec §26).

Adapters:
  Email     ResendEmail (Resend REST API)          | DevOutbox  — development: writes the message to a
                                                                   local folder, marks it *simulated*
  WhatsApp  MetaWhatsApp (WhatsApp Business Cloud  | DevWhatsApp — development: simulated
            API, approved template, business
            sender, recipient consent)
  Push      ExpoPush (Expo push service)           | off unless PUSH_ENABLED

Rules that hold for every adapter:
* A provider accepting a message is "submitted", never "delivered". Only a delivery webhook moves a
  message to "delivered". Simulated messages stay "submitted" with simulated=true and are labelled.
* Personal WhatsApp accounts are never automated: personal sharing opens WhatsApp for the person to
  send themselves (handled in the apps). Automated messages come from LLUVIA's business number and
  say who they're from.
* Addresses on the opt-out list (unsubscribe link, hard bounce, complaint, STOP reply) are never sent to.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import html
import json
import logging
import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.models import ChannelOptOut, FeatureFlag

log = logging.getLogger("lluvia.channels")


@dataclass
class SendResult:
    provider: str
    message_id: str | None
    simulated: bool = False


class SendError(Exception):
    def __init__(self, code: str, message: str, retryable: bool):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


# ---------------------------------------------------------------------------
# Opt-outs and signed links
# ---------------------------------------------------------------------------
def normalise_address(channel: str, address: str) -> str:
    address = address.strip()
    return address.lower() if channel == "email" else re.sub(r"[^\d+]", "", address)


def address_hash(channel: str, address: str) -> str:
    return hashlib.sha256(f"{channel}:{normalise_address(channel, address)}".encode()).hexdigest()


async def is_opted_out(session: AsyncSession, channel: str, address: str) -> bool:
    return await session.get(ChannelOptOut, (channel, address_hash(channel, address))) is not None


async def opt_out(session: AsyncSession, channel: str, address: str, source: str) -> None:
    key = (channel, address_hash(channel, address))
    if await session.get(ChannelOptOut, key) is None:
        session.add(ChannelOptOut(channel=channel, address_hash=key[1], source=source))
        await session.flush()


_dev_link_secret = secrets.token_bytes(32)


def _link_secret(settings: Settings) -> bytes | None:
    if settings.link_signing_secret:
        return settings.link_signing_secret.encode()
    return _dev_link_secret if settings.is_dev else None


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sign_unsubscribe(channel: str, address: str, settings: Settings | None = None) -> str:
    secret = _link_secret(settings or get_settings())
    if secret is None:
        raise SendError("links_not_configured", "Unsubscribe links aren't configured on this server.", False)
    payload = json.dumps([channel, normalise_address(channel, address)], separators=(",", ":")).encode()
    mac = hmac.new(secret, payload, hashlib.sha256).digest()[:18]
    return f"{_b64(payload)}.{_b64(mac)}"


def verify_unsubscribe(token: str, settings: Settings | None = None) -> tuple[str, str] | None:
    secret = _link_secret(settings or get_settings())
    try:
        payload_b64, mac_b64 = token.split(".", 1)
        payload = _unb64(payload_b64)
        expected = hmac.new(secret or b"", payload, hashlib.sha256).digest()[:18]
        if secret is None or not hmac.compare_digest(expected, _unb64(mac_b64)):
            return None
        channel, address = json.loads(payload)
        return (channel, address) if channel in ("email", "whatsapp") else None
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def mask_address(channel: str, address: str) -> str:
    if channel == "email" and "@" in address:
        user, domain = address.split("@", 1)
        return f"{user[:1]}•••@{domain}"
    digits = re.sub(r"\D", "", address)
    return f"•••• {digits[-2:]}" if len(digits) >= 2 else "••••"


# ---------------------------------------------------------------------------
# Email
# ---------------------------------------------------------------------------
@dataclass
class EmailMessage:
    to: str
    subject: str
    html: str
    text: str
    headers: dict[str, str]
    idempotency_key: str


class ResendEmail:
    name = "resend"
    simulated = False

    def __init__(self, settings: Settings):
        self.key = settings.resend_api_key
        self.sender = settings.email_from

    async def send(self, msg: EmailMessage) -> SendResult:
        body = {"from": self.sender, "to": [msg.to], "subject": msg.subject, "html": msg.html, "text": msg.text,
                "headers": msg.headers}
        try:
            async with httpx.AsyncClient(timeout=20) as c:
                r = await c.post("https://api.resend.com/emails", json=body,
                                 headers={"Authorization": f"Bearer {self.key}",
                                          "Idempotency-Key": msg.idempotency_key})
        except httpx.HTTPError:
            raise SendError("email_unreachable", "The email service couldn't be reached.", True) from None
        if r.status_code == 429 or r.status_code >= 500:
            raise SendError(f"email_http_{r.status_code}", "The email service is busy. Will retry.", True)
        if r.status_code >= 300:
            log.warning("resend rejected status=%s", r.status_code)
            raise SendError(f"email_rejected_{r.status_code}", "The email service rejected this message.", False)
        return SendResult(provider=self.name, message_id=r.json().get("id"))


class DevOutbox:
    """Development only: nothing is sent. The message is written to DEV_OUTBOX_DIR for inspection."""
    name = "dev-outbox"
    simulated = True

    def __init__(self, settings: Settings):
        self.folder = Path(settings.dev_outbox_dir)

    async def send(self, msg: EmailMessage) -> SendResult:
        self.folder.mkdir(parents=True, exist_ok=True)
        message_id = f"dev-{msg.idempotency_key}"
        (self.folder / f"{message_id}.json").write_text(json.dumps({
            "simulated": True, "to": msg.to, "subject": msg.subject, "text": msg.text, "headers": msg.headers,
            "written_at": datetime.now(UTC).isoformat()}, ensure_ascii=False, indent=2), encoding="utf-8")
        (self.folder / f"{message_id}.html").write_text(msg.html, encoding="utf-8")
        return SendResult(provider=self.name, message_id=message_id, simulated=True)


def email_adapter(settings: Settings | None = None):
    settings = settings or get_settings()
    if settings.resend_api_key and _link_secret(settings):
        return ResendEmail(settings)
    if settings.is_dev:
        return DevOutbox(settings)
    return None


def render_greeting_email(*, sender: str, greeting: str, occasion_label: str, unsubscribe_url: str,
                          settings: Settings | None = None) -> tuple[str, str, str]:
    """Subject, HTML and plain text. Content is escaped; nothing is loaded from remote servers."""
    subject = f"A {occasion_label} message from {sender}"
    paragraphs = "".join(f'<p style="margin:0 0 16px">{html.escape(p).replace(chr(10), "<br>")}</p>'
                         for p in greeting.split("\n\n") if p.strip())
    body_html = f"""<!doctype html><html><body style="margin:0;background:#FFF5F7;font-family:Georgia,serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:20px;border:1px solid #F3D3DC">
<tr><td style="padding:36px 32px;color:#3F3036;font-size:18px;line-height:1.6">{paragraphs}
<p style="margin:24px 0 0;color:#79515E">— {html.escape(sender)}</p></td></tr></table>
<p style="max-width:560px;color:#79515E;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;margin:20px auto 0">
{html.escape(sender)} wrote this message and scheduled it with LLUVIA, which sent it on their behalf from LLUVIA's
address. Replies to this email aren't read.<br>
<a href="{html.escape(unsubscribe_url)}" style="color:#A4133C">Don't send me messages through LLUVIA</a></p>
</td></tr></table></body></html>"""
    text = (f"{greeting}\n\n— {sender}\n\n---\n{sender} wrote this message and scheduled it with LLUVIA, which sent "
            f"it on their behalf. Replies aren't read.\nStop messages through LLUVIA: {unsubscribe_url}\n")
    return subject, body_html, text


# ---------------------------------------------------------------------------
# WhatsApp (automated, business sender only)
# ---------------------------------------------------------------------------
# Meta template parameters may not contain newlines, tabs or more than four consecutive spaces.
def whatsapp_param(text: str) -> str:
    text = re.sub(r"\s*\n+\s*", " · ", text.strip())
    return re.sub(r"[ \t]{2,}", " ", text)


MAX_WHATSAPP_TEXT = 900
_PERMANENT_WA = {131026, 131047, 131051, 131052, 132000, 132001, 132005, 132007, 132012, 132015, 132016, 133010,
                 470, 100, 190}


class MetaWhatsApp:
    name = "meta-whatsapp"
    simulated = False

    def __init__(self, settings: Settings):
        self.settings = settings

    async def send(self, to: str, sender: str, text: str) -> SendResult:
        s = self.settings
        url = f"https://graph.facebook.com/{s.whatsapp_graph_version}/{s.whatsapp_phone_number_id}/messages"
        body = {
            "messaging_product": "whatsapp", "to": re.sub(r"\D", "", to), "type": "template",
            "template": {"name": s.whatsapp_template_name, "language": {"code": s.whatsapp_template_language},
                         "components": [{"type": "body", "parameters": [
                             {"type": "text", "text": whatsapp_param(sender)[:60]},
                             {"type": "text", "text": whatsapp_param(text)}]}]},
        }
        try:
            async with httpx.AsyncClient(timeout=20) as c:
                r = await c.post(url, json=body, headers={"Authorization": f"Bearer {s.whatsapp_access_token}"})
        except httpx.HTTPError:
            raise SendError("whatsapp_unreachable", "WhatsApp couldn't be reached.", True) from None
        if r.status_code < 300:
            messages = r.json().get("messages") or [{}]
            return SendResult(provider=self.name, message_id=messages[0].get("id"))
        try:
            code = int((r.json().get("error") or {}).get("code", 0))
        except ValueError:
            code = 0
        retryable = r.status_code >= 500 or code in (130429, 131048, 131056, 4, 80007) or r.status_code == 429
        if code in _PERMANENT_WA:
            retryable = False
        log.warning("whatsapp rejected status=%s code=%s", r.status_code, code)
        raise SendError(f"whatsapp_{code or r.status_code}",
                        "WhatsApp didn't accept this message." if not retryable else "WhatsApp is busy. Will retry.",
                        retryable)


class DevWhatsApp:
    """Development only: nothing is sent."""
    name = "dev-whatsapp"
    simulated = True

    async def send(self, to: str, sender: str, text: str) -> SendResult:
        return SendResult(provider=self.name, message_id=f"dev-wa-{secrets.token_hex(8)}", simulated=True)


async def flag_enabled(session: AsyncSession, key: str) -> bool:
    flag = await session.get(FeatureFlag, key)
    return bool(flag and flag.enabled)


async def whatsapp_adapter(session: AsyncSession, settings: Settings | None = None):
    settings = settings or get_settings()
    if settings.whatsapp_configured and await flag_enabled(session, "automated_whatsapp"):
        return MetaWhatsApp(settings)
    if settings.is_dev:
        return DevWhatsApp()
    return None


# ---------------------------------------------------------------------------
# Push (Expo)
# ---------------------------------------------------------------------------
class ExpoPush:
    name = "expo"

    def __init__(self, settings: Settings):
        self.token = settings.expo_access_token

    async def send(self, tokens: list[str], title: str, body: str, data: dict) -> list[str]:
        """Returns tokens Expo reports as no longer registered (to be removed)."""
        if not tokens:
            return []
        messages = [{"to": t, "title": title, "body": body, "data": data, "sound": "default"} for t in tokens]
        headers = {"Accept": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post("https://exp.host/--/api/v2/push/send", json=messages, headers=headers)
        if r.status_code >= 300:
            raise SendError(f"push_http_{r.status_code}", "The push service didn't accept the notification.",
                            r.status_code >= 500)
        dead = []
        for token, ticket in zip(tokens, r.json().get("data") or [], strict=False):
            if ticket.get("status") == "error" and (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
                dead.append(token)
        return dead


def push_adapter(settings: Settings | None = None) -> ExpoPush | None:
    settings = settings or get_settings()
    return ExpoPush(settings) if settings.push_enabled else None


# ---------------------------------------------------------------------------
# Webhook signatures
# ---------------------------------------------------------------------------
def verify_svix(secret: str, msg_id: str, timestamp: str, body: bytes, signatures: str, now: float) -> bool:
    """Resend signs webhooks with Svix: base64 HMAC-SHA256 of "{id}.{timestamp}.{body}"."""
    try:
        if abs(now - int(timestamp)) > 5 * 60:
            return False
        key = base64.b64decode(secret.split("_", 1)[1] if secret.startswith("whsec_") else secret)
    except (ValueError, TypeError):
        return False
    expected = base64.b64encode(hmac.new(key, f"{msg_id}.{timestamp}.".encode() + body, hashlib.sha256).digest())
    for sig in signatures.split():
        _, _, value = sig.partition(",")
        if value and hmac.compare_digest(value.encode(), expected):
            return True
    return False


def verify_meta(app_secret: str, body: bytes, header: str) -> bool:
    expected = "sha256=" + hmac.new(app_secret.encode(), body, hashlib.sha256).hexdigest()
    return bool(header) and hmac.compare_digest(expected, header)
