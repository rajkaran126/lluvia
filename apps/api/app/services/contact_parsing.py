"""Parse vCard (.vcf) and CSV contact exports into import candidates.

Only the fields in spec §9 are read: names, phones, emails, birthday, organisation, job title and
a source identifier. NOTE and PHOTO properties are deliberately ignored ("do not automatically
import unnecessary private notes"; photos need storage, which arrives later).
"""

from __future__ import annotations

import csv
import io
import quopri
import re
from datetime import date, datetime
from typing import Any

MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_CANDIDATES = 2000

Candidate = dict[str, Any]


class ParseError(ValueError):
    pass


def decode_upload(data: bytes) -> str:
    if len(data) > MAX_FILE_BYTES:
        raise ParseError("The file is larger than 2 MB. Split it into smaller files.")
    for encoding in ("utf-8-sig", "utf-16"):
        try:
            text = data.decode(encoding)
            if "\x00" not in text:
                return text
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1")


def _empty() -> Candidate:
    return {"external_id": None, "first_name": "", "last_name": "", "display_name": "", "nickname": None,
            "phones": [], "emails": [], "birthday": None, "organisation": None, "job_title": None}


def _finish(c: Candidate) -> Candidate | None:
    c["first_name"] = c["first_name"].strip()[:120]
    c["last_name"] = c["last_name"].strip()[:120]
    name = c["display_name"].strip() or " ".join(p for p in (c["first_name"], c["last_name"]) if p)
    if not name:
        name = (c["organisation"] or "").strip() or (c["emails"][0] if c["emails"] else "") or (
            c["phones"][0] if c["phones"] else "")
    if not name:
        return None
    c["display_name"] = name[:120]
    for key in ("organisation", "job_title", "nickname"):
        if c[key]:
            c[key] = c[key].strip()[:120] or None
    c["phones"] = [p.strip() for p in c["phones"] if p and p.strip()][:10]
    c["emails"] = [e.strip() for e in c["emails"] if e and e.strip()][:10]
    return c


# ---------------------------------------------------------------------------
# Dates
# ---------------------------------------------------------------------------
_TEXT_DATE_FORMATS = ("%d %B %Y", "%B %d, %Y", "%d %b %Y", "%b %d, %Y", "%B %d %Y", "%b %d %Y")


def parse_partial_date(raw: str | None) -> dict | None:
    """Returns {"year": int|None, "month": int, "day": int} or None when unreadable/ambiguous."""
    value = (raw or "").strip()
    if not value:
        return None
    value = value.split("T")[0]
    m = re.fullmatch(r"(\d{4})-?(\d{2})-?(\d{2})", value)
    if m:
        return _checked(int(m[1]), int(m[2]), int(m[3]))
    m = re.fullmatch(r"--(\d{2})-?(\d{2})", value)  # vCard: year unknown
    if m:
        return _checked(None, int(m[1]), int(m[2]))
    m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", value)
    if m:
        a, b, year = int(m[1]), int(m[2]), int(m[3])
        if a > 12 >= b:
            return _checked(year, b, a)  # day first
        if b > 12 >= a:
            return _checked(year, a, b)  # month first
        if a == b:
            return _checked(year, a, b)
        return None  # e.g. 03/04/1990 — day/month order unknowable; let the user enter it
    for fmt in _TEXT_DATE_FORMATS:
        try:
            d = datetime.strptime(value, fmt).date()
            return {"year": d.year, "month": d.month, "day": d.day}
        except ValueError:
            continue
    return None


def _checked(year: int | None, month: int, day: int) -> dict | None:
    try:
        date(year or 2000, month, day)  # 2000 is a leap year, so Feb 29 is accepted without a year
    except ValueError:
        return None
    if year is not None and not 1900 <= year <= date.today().year:
        year = None
    return {"year": year, "month": month, "day": day}


# ---------------------------------------------------------------------------
# vCard 2.1 / 3.0 / 4.0
# ---------------------------------------------------------------------------
def _unfold(text: str) -> list[str]:
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        elif lines and lines[-1].endswith("=") and "QUOTED-PRINTABLE" in lines[-1].upper():
            lines[-1] = lines[-1][:-1] + raw  # quoted-printable soft line break
        else:
            lines.append(raw)
    return lines


def _unescape(value: str) -> str:
    return re.sub(r"\\([\\,;nN])", lambda m: "\n" if m[1] in "nN" else m[1], value)


def _split_structured(value: str) -> list[str]:
    return [_unescape(p) for p in re.split(r"(?<!\\);", value)]


def parse_vcard(text: str) -> tuple[list[Candidate], list[str]]:
    candidates: list[Candidate] = []
    warnings: list[str] = []
    current: Candidate | None = None
    skipped = 0
    for line in _unfold(text):
        if ":" not in line:
            continue
        head, value = line.split(":", 1)
        parts = head.split(";")
        name = parts[0].split(".")[-1].upper()  # drop "item1." groups
        params = [p.upper() for p in parts[1:]]
        if any("QUOTED-PRINTABLE" in p for p in params):
            charset = next((p.split("=", 1)[1] for p in params if p.startswith("CHARSET=")), "UTF-8")
            try:
                value = quopri.decodestring(value.encode("latin-1")).decode(charset.lower(), errors="replace")
            except (LookupError, UnicodeEncodeError):
                pass
        if name == "BEGIN" and value.strip().upper() == "VCARD":
            current = _empty()
            continue
        if current is None:
            continue
        if name == "END" and value.strip().upper() == "VCARD":
            finished = _finish(current)
            if finished:
                candidates.append(finished)
            else:
                skipped += 1
            current = None
            if len(candidates) >= MAX_CANDIDATES:
                warnings.append(f"Only the first {MAX_CANDIDATES} contacts were read.")
                break
            continue
        if name == "FN":
            current["display_name"] = _unescape(value)
        elif name == "N":
            fields = _split_structured(value) + [""] * 5
            current["last_name"], current["first_name"] = fields[0], fields[1]
        elif name == "NICKNAME":
            current["nickname"] = _unescape(value).split(",")[0]
        elif name == "TEL":
            current["phones"].append(_unescape(value).removeprefix("tel:"))
        elif name == "EMAIL":
            current["emails"].append(_unescape(value).removeprefix("mailto:"))
        elif name == "BDAY":
            current["birthday"] = parse_partial_date(value)
        elif name == "ORG":
            current["organisation"] = _split_structured(value)[0]
        elif name == "TITLE":
            current["job_title"] = _unescape(value)
        elif name == "UID":
            current["external_id"] = value.strip()[:200]
    if skipped:
        warnings.append(f"{skipped} card(s) had no name, phone or email and were skipped.")
    if not candidates and not skipped:
        raise ParseError("No contacts were found. Is this a vCard (.vcf) file?")
    return candidates, warnings


# ---------------------------------------------------------------------------
# CSV (Google Contacts, Outlook, Apple/Numbers exports and simple sheets)
# ---------------------------------------------------------------------------
def _norm_header(h: str) -> str:
    return re.sub(r"\s+", " ", (h or "").strip().lower().replace("_", " "))


_DISPLAY = {"name", "full name", "display name", "fn", "contact name"}
_FIRST = {"first name", "given name", "firstname", "first"}
_LAST = {"last name", "family name", "surname", "lastname", "last"}
_NICK = {"nickname", "nick name"}
_BDAY = {"birthday", "birth date", "date of birth", "dob", "birthdate"}
_ORG = {"organization", "organisation", "company", "organization 1 - name", "organization name", "company name"}
_TITLE = {"job title", "title", "organization 1 - title", "organization title", "position"}


def _is_value_column(h: str, *words: str) -> bool:
    return any(w in h for w in words) and not any(x in h for x in ("type", "label"))


def parse_csv(text: str) -> tuple[list[Candidate], list[str]]:
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text), dialect)
    rows = list(reader)
    if not rows:
        raise ParseError("The file is empty.")
    headers = [_norm_header(h) for h in rows[0]]
    known = _DISPLAY | _FIRST | _LAST
    if not any(h in known for h in headers) and not any(_is_value_column(h, "phone", "mobile", "e-mail", "email")
                                                        for h in headers):
        raise ParseError("We couldn't find name, phone or email columns. The first row must be column headings.")

    def cols(pred) -> list[int]:
        return [i for i, h in enumerate(headers) if pred(h)]

    display_c = cols(lambda h: h in _DISPLAY)
    first_c = cols(lambda h: h in _FIRST)
    last_c = cols(lambda h: h in _LAST)
    nick_c = cols(lambda h: h in _NICK)
    bday_c = cols(lambda h: h in _BDAY)
    org_c = cols(lambda h: h in _ORG)
    title_c = cols(lambda h: h in _TITLE)
    phone_c = cols(lambda h: _is_value_column(h, "phone", "mobile", "tel"))
    email_c = cols(lambda h: _is_value_column(h, "e-mail", "email"))

    candidates: list[Candidate] = []
    warnings: list[str] = []
    skipped = unreadable_birthdays = 0
    for row in rows[1:]:
        if not any(cell.strip() for cell in row):
            continue
        get = lambda idx: next((row[i].strip() for i in idx if i < len(row) and row[i].strip()), "")  # noqa: E731
        c = _empty()
        c["display_name"], c["first_name"], c["last_name"] = get(display_c), get(first_c), get(last_c)
        c["nickname"] = get(nick_c) or None
        c["organisation"], c["job_title"] = get(org_c) or None, get(title_c) or None
        for i in phone_c:
            if i < len(row):
                c["phones"] += [p for p in row[i].split(":::") if p.strip()]
        for i in email_c:
            if i < len(row):
                c["emails"] += [e for e in row[i].split(":::") if e.strip()]
        raw_bday = get(bday_c)
        if raw_bday:
            c["birthday"] = parse_partial_date(raw_bday)
            unreadable_birthdays += c["birthday"] is None
        finished = _finish(c)
        if finished:
            candidates.append(finished)
        else:
            skipped += 1
        if len(candidates) >= MAX_CANDIDATES:
            warnings.append(f"Only the first {MAX_CANDIDATES} rows were read.")
            break
    if skipped:
        warnings.append(f"{skipped} row(s) had no name, phone or email and were skipped.")
    if unreadable_birthdays:
        warnings.append(f"{unreadable_birthdays} birthday(s) couldn't be read reliably (for example 03/04/1990 "
                        "could be either order) and were left blank — you can add them by hand.")
    if not candidates:
        raise ParseError("No contacts were found in this file.")
    return candidates, warnings
