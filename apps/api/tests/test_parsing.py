from datetime import date
from types import SimpleNamespace
import uuid

import pytest

from app.services.contact_parsing import ParseError, parse_csv, parse_partial_date, parse_vcard
from app.services.ics import occasions_to_ics
from app.services.phones import clean_phone, default_region, normalise_email, normalise_phone

VCF = (
    "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Sharma;Priya;;;\r\nFN:Priya Sharma\r\n"
    "item1.TEL;TYPE=CELL:+91 98765 43210\r\nTEL;TYPE=HOME:080 2345 6789\r\n"
    "EMAIL;TYPE=INTERNET:Priya.S@Example.COM\r\nBDAY:--0512\r\nORG:Acme Ltd;Design\r\n"
    "TITLE:Lead\\, Product\r\nNOTE:private thoughts that must not be imported\r\n"
    "NICKNAME:Pri,P\r\nUID:abc-123\r\nEND:VCARD\r\n"
    "BEGIN:VCARD\r\nVERSION:2.1\r\nN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:R=C3=A9ka;Am=\r\nma;;;\r\n"
    "TEL:9800000009\r\nEND:VCARD\r\n"
    "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Long Name That Is\r\n  Folded\r\nBDAY:19900229\r\nEND:VCARD\r\n"
    "BEGIN:VCARD\r\nVERSION:3.0\r\nNOTE:nothing useful\r\nEND:VCARD\r\n"
)


def test_vcard_fields_folding_groups_and_encoding():
    candidates, warnings = parse_vcard(VCF)
    assert len(candidates) == 3
    priya, amma, folded = candidates
    assert priya["display_name"] == "Priya Sharma"
    assert (priya["first_name"], priya["last_name"]) == ("Priya", "Sharma")
    assert priya["phones"] == ["+91 98765 43210", "080 2345 6789"]
    assert priya["emails"] == ["Priya.S@Example.COM"]
    assert priya["birthday"] == {"year": None, "month": 5, "day": 12}
    assert priya["organisation"] == "Acme Ltd" and priya["job_title"] == "Lead, Product"
    assert priya["nickname"] == "Pri" and priya["external_id"] == "abc-123"
    assert "note" not in priya and "private" not in str(priya)  # notes are never imported
    assert (amma["first_name"], amma["last_name"]) == ("Amma", "Réka")  # quoted-printable + soft break
    assert folded["display_name"] == "Long Name That Is Folded"
    assert folded["birthday"] is None  # 1990 was not a leap year: an impossible date is dropped, not shifted
    assert any("skipped" in w for w in warnings)


def test_vcard_rejects_non_vcard():
    with pytest.raises(ParseError):
        parse_vcard("hello world")


def test_google_csv_with_multi_values():
    text = ("Name,Given Name,Family Name,Birthday,E-mail 1 - Type,E-mail 1 - Value,Phone 1 - Type,Phone 1 - Value,"
            "Notes\nAsha Rao,Asha,Rao,1988-07-04,* Home,asha@example.com,Mobile,+91 90000 11111 ::: 080 1111 2222,"
            "secret\n,,,,,,,,\nRavi,Ravi,,25/12/1990,,,,,\nSita,Sita,,03/04/1990,,,,,\n")
    candidates, warnings = parse_csv(text)
    asha, ravi, sita = candidates
    assert asha["phones"] == ["+91 90000 11111", "080 1111 2222"]
    assert asha["emails"] == ["asha@example.com"]
    assert asha["birthday"] == {"year": 1988, "month": 7, "day": 4}
    assert "secret" not in str(asha)
    assert ravi["birthday"] == {"year": 1990, "month": 12, "day": 25}   # day-first is unambiguous
    assert sita["birthday"] is None                                      # 03/04 is ambiguous: never guessed
    assert any("couldn't be read" in w for w in warnings)


def test_semicolon_csv_and_bad_headers():
    candidates, _ = parse_csv("First name;Last name;Mobile\nZoya;Khan;9812345678\n")
    assert candidates[0]["display_name"] == "Zoya Khan" and candidates[0]["phones"] == ["9812345678"]
    with pytest.raises(ParseError):
        parse_csv("foo,bar\n1,2\n")


@pytest.mark.parametrize("raw,expected", [
    ("1990-05-12", {"year": 1990, "month": 5, "day": 12}),
    ("--02-29", {"year": None, "month": 2, "day": 29}),
    ("12 May 1990", {"year": 1990, "month": 5, "day": 12}),
    ("1990-02-30", None),
    ("garbage", None),
])
def test_partial_dates(raw, expected):
    assert parse_partial_date(raw) == expected


def test_phone_normalisation_and_regions():
    assert default_region(None, "Asia/Kolkata") == "IN"
    assert default_region(None, "Europe/London") == "GB"
    assert default_region("ae", "Asia/Kolkata") == "AE"
    assert default_region(None, "UTC") is None
    assert normalise_phone("98765 43210", "IN") == "+919876543210"
    assert normalise_phone("0044 20 7946 0958", None) == "+442079460958"
    assert normalise_phone("+1 (415) 555-2671", "IN") == "+14155552671"
    assert normalise_phone("98765 43210", None) is None         # no country known: not guessed
    assert clean_phone("12-34", "IN") == ("12-34", False)       # kept as typed, flagged
    assert normalise_email("  Priya.S@Example.COM ") == "priya.s@example.com"
    assert normalise_email("not-an-email") is None


def _occ(**kw):
    base = dict(id=uuid.uuid4(), title="Asha's Birthday", kind="birthday", occasion_date=date(1990, 5, 12),
                year_known=True, recurrence="yearly", feb29_policy="feb28")
    return SimpleNamespace(**{**base, **kw})


def test_ics_export():
    ics = occasions_to_ics([
        _occ(),
        _occ(title="Leap, day; party", occasion_date=date(1992, 2, 29)),
        _occ(title="Leap March", occasion_date=date(1992, 2, 29), feb29_policy="mar1"),
        _occ(title="Once", kind="custom", recurrence="none", occasion_date=date(2027, 1, 2)),
        _occ(title="X" * 200),
    ], date(2026, 12, 7))
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n")
    assert "DTSTART;VALUE=DATE:19900512" in ics and "RRULE:FREQ=YEARLY\r\n" in ics
    assert "SUMMARY:Leap\\, day\\; party" in ics
    assert "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1" in ics and "RRULE:FREQ=YEARLY;BYYEARDAY=60" in ics
    assert ics.count("RRULE") == 4  # the one-time occasion does not repeat
    assert all(len(line.encode()) <= 75 for line in ics.split("\r\n"))
