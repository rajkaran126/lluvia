"""iCalendar (RFC 5545) export of occasions.

Exports only what a calendar needs: the occasion title and its date/recurrence. No notes, phone
numbers, emails or journal content leave LLUVIA this way.
"""

from __future__ import annotations

from datetime import date, datetime, timezone

from app.models import Occasion


def _escape(text: str) -> str:
    return (text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
            .replace("\r\n", "\\n").replace("\n", "\\n"))


def _fold(line: str) -> str:
    """Fold to 75 octets per line, never splitting a UTF-8 character."""
    out, current = [], b""
    for ch in line:
        encoded = ch.encode("utf-8")
        if len(current) + len(encoded) > (75 if not out else 74):
            out.append(current.decode("utf-8"))
            current = b""
        current += encoded
    out.append(current.decode("utf-8"))
    return "\r\n ".join(out)


def _rrule_and_start(o: Occasion, today: date) -> tuple[date, str | None]:
    d = o.occasion_date
    if (o.recurrence or "yearly") == "none":
        return d, None
    start = d if o.year_known else date(today.year if not (d.month == 2 and d.day == 29) else 2024, d.month, d.day)
    if d.month == 2 and d.day == 29:
        # Feb 29 in non-leap years: last day of February (feb28 policy) or the 60th day = Mar 1 (mar1 policy).
        rule = "FREQ=YEARLY;BYYEARDAY=60" if o.feb29_policy == "mar1" else "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1"
        return start, rule
    return start, "FREQ=YEARLY"


def occasions_to_ics(occasions: list[Occasion], today: date, calendar_name: str = "LLUVIA occasions") -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LLUVIA//Circle//EN", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", f"X-WR-CALNAME:{_escape(calendar_name)}"]
    for o in occasions:
        start, rule = _rrule_and_start(o, today)
        end = date.fromordinal(start.toordinal() + 1)
        lines += ["BEGIN:VEVENT", f"UID:{o.id}@lluvia.app", f"DTSTAMP:{stamp}",
                  f"DTSTART;VALUE=DATE:{start:%Y%m%d}", f"DTEND;VALUE=DATE:{end:%Y%m%d}",
                  f"SUMMARY:{_escape(o.title)}", "TRANSP:TRANSPARENT", f"CATEGORIES:{o.kind.upper()}"]
        if rule:
            lines.append(f"RRULE:{rule}")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(_fold(line) for line in lines) + "\r\n"
