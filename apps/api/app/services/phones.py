"""Phone and email normalisation for contact storage and duplicate detection (spec §9)."""

from __future__ import annotations

from functools import lru_cache
from importlib import resources

import phonenumbers


@lru_cache(maxsize=1)
def _zone_countries() -> dict[str, str]:
    """IANA timezone -> ISO country code, from the tz database's own zone.tab."""
    mapping: dict[str, str] = {}
    text = resources.files("tzdata").joinpath("zoneinfo", "zone.tab").read_text(encoding="utf-8")
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) >= 3:
            mapping[parts[2]] = parts[0]
    # Legacy aliases still common on devices.
    mapping.setdefault("Asia/Calcutta", "IN")
    return mapping


def default_region(country_code: str | None, timezone: str | None) -> str | None:
    """Region used for numbers written without '+country'. None when it can't be known."""
    if country_code:
        return country_code.upper()
    if timezone:
        return _zone_countries().get(timezone)
    return None


def normalise_phone(raw: str, region: str | None) -> str | None:
    """E.164 when the number is valid; otherwise None (caller decides whether to keep the raw text).

    Numbers that already start with '+' or '00' parse without a region.
    """
    text = (raw or "").strip()
    if not text:
        return None
    if text.startswith("00"):
        text = "+" + text[2:]
    try:
        parsed = phonenumbers.parse(text, None if text.startswith("+") else region)
    except phonenumbers.NumberParseException:
        return None
    if not phonenumbers.is_valid_number(parsed):
        return None
    return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)


def clean_phone(raw: str, region: str | None) -> tuple[str, bool]:
    """(stored value, is_normalised). Invalid numbers are kept as typed (trimmed) — never dropped silently."""
    e164 = normalise_phone(raw, region)
    if e164:
        return e164, True
    return " ".join((raw or "").split())[:40], False


def phone_match_key(value: str) -> str:
    """Comparison key: E.164 values compare exactly; raw values compare by digits only."""
    if value.startswith("+"):
        return value
    return "".join(ch for ch in value if ch.isdigit())


def normalise_email(raw: str) -> str | None:
    value = (raw or "").strip().lower()
    if not value or "@" not in value or value.startswith("@") or value.endswith("@") or " " in value:
        return None
    return value[:254]


def dedupe(values: list[str], key=lambda v: v) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for value in values:
        k = key(value)
        if k and k not in seen:
            seen.add(k)
            out.append(value)
    return out
