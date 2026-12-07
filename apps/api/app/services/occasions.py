import calendar
from datetime import date


def next_occurrence(original: date, today: date, feb29_policy: str = "feb28") -> date:
    """Next yearly occurrence on or after `today`.

    February 29 dates fall on Feb 28 or Mar 1 in non-leap years, per the
    user's chosen policy.
    """
    for year in (today.year, today.year + 1):
        candidate = _anniversary_in_year(original, year, feb29_policy)
        if candidate >= today:
            return candidate
    raise AssertionError("unreachable: next year's occurrence is always >= today")


def _anniversary_in_year(original: date, year: int, feb29_policy: str) -> date:
    if original.month == 2 and original.day == 29 and not calendar.isleap(year):
        return date(year, 3, 1) if feb29_policy == "mar1" else date(year, 2, 28)
    return date(year, original.month, original.day)
