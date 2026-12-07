import calendar
from datetime import date

# Stored year for occasions whose year is unknown. A leap year, so Feb 29 birthdays are storable.
UNKNOWN_YEAR = 1904


def next_occurrence(original: date, today: date, feb29_policy: str = "feb28") -> date:
    """Next yearly occurrence on or after `today`.

    February 29 dates fall on Feb 28 or Mar 1 in non-leap years, per the
    user's chosen policy.
    """
    for year in (today.year, today.year + 1):
        candidate = anniversary_in_year(original, year, feb29_policy)
        if candidate >= today:
            return candidate
    raise AssertionError("unreachable: next year's occurrence is always >= today")


def anniversary_in_year(original: date, year: int, feb29_policy: str = "feb28") -> date:
    if original.month == 2 and original.day == 29 and not calendar.isleap(year):
        return date(year, 3, 1) if feb29_policy == "mar1" else date(year, 2, 28)
    return date(year, original.month, original.day)


# Backwards-compatible private name used by older imports.
_anniversary_in_year = anniversary_in_year


def next_for(original: date, recurrence: str, today: date, feb29_policy: str = "feb28") -> date | None:
    """Next date for any supported recurrence; None for a one-time occasion that has passed."""
    if recurrence == "none":
        return original if original >= today else None
    return next_occurrence(original, today, feb29_policy)


def occurrences_between(original: date, recurrence: str, start: date, end: date,
                        feb29_policy: str = "feb28") -> list[date]:
    """All occurrences in [start, end] (inclusive)."""
    if recurrence == "none":
        return [original] if start <= original <= end else []
    out = []
    for year in range(start.year, end.year + 1):
        d = anniversary_in_year(original, year, feb29_policy)
        if start <= d <= end:
            out.append(d)
    return out
