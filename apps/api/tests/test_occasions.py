from datetime import date

from app.services.occasions import next_occurrence


def test_later_this_year():
    assert next_occurrence(date(1998, 12, 20), date(2026, 12, 4)) == date(2026, 12, 20)


def test_today_counts_as_upcoming():
    assert next_occurrence(date(1990, 12, 4), date(2026, 12, 4)) == date(2026, 12, 4)


def test_already_passed_rolls_to_next_year():
    assert next_occurrence(date(2000, 3, 15), date(2026, 12, 4)) == date(2027, 3, 15)


def test_year_boundary():
    assert next_occurrence(date(1995, 1, 2), date(2026, 12, 31)) == date(2027, 1, 2)


def test_feb29_in_leap_year_stays_feb29():
    assert next_occurrence(date(2000, 2, 29), date(2028, 1, 10)) == date(2028, 2, 29)


def test_feb29_non_leap_default_feb28():
    assert next_occurrence(date(2000, 2, 29), date(2027, 1, 10)) == date(2027, 2, 28)


def test_feb29_non_leap_mar1_policy():
    assert next_occurrence(date(2000, 2, 29), date(2027, 1, 10), "mar1") == date(2027, 3, 1)


def test_feb29_after_feb28_in_non_leap_year_rolls_forward():
    # 2027-03-02: this year's substitute (Feb 28) has passed; 2028 is leap.
    assert next_occurrence(date(2000, 2, 29), date(2027, 3, 2)) == date(2028, 2, 29)
