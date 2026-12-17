"""
DEVELOPMENT DEMO DATA — SQLite dev database only. Mirrors supabase/seed/seed.sql.
All people are fictional and labelled "(Demo)". The three diary entries are invented demo text, also
labelled "(Demo)", so the Journal has something to show; supabase/seed/seed.sql seeds no diary content.
"""
import uuid
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Base, Contact, ContactGroup, ContactGroupMember, ContactSourceLink, Journal, JournalEntry, Memory, MoodRecord,
    Occasion, Profile, RecurrenceRule, Subscription, UserPreferences,
)
from app.services import journal_doc
from app.services.plans import ensure_plans

DEMO_USER_ID = uuid.UUID("00000000-0000-4000-8000-00000000d3e0")
DEMO_DEV_TOKEN = f"dev-{DEMO_USER_ID}"
DEMO_TIMEZONE = "Asia/Kolkata"


def _years_back(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year - years)
    except ValueError:  # Feb 29 -> non-leap year
        return d.replace(year=d.year - years, day=28)


async def create_schema(engine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def seed_demo(session: AsyncSession, today: date | None = None) -> None:
    await ensure_plans(session)
    if await session.get(Profile, DEMO_USER_ID) is not None:
        await session.commit()
        return

    # Same clock the dashboard uses for this user, so "in 3 days" is exact.
    today = today or datetime.now(ZoneInfo(DEMO_TIMEZONE)).date()
    session.add(Profile(id=DEMO_USER_ID, display_name="Ananya", preferred_language="en",
                        timezone=DEMO_TIMEZONE, onboarding_completed=True))
    await session.flush()
    session.add(UserPreferences(user_id=DEMO_USER_ID))
    session.add(Subscription(user_id=DEMO_USER_ID, plan_code="free", status="active",
                             provider="none", billing_interval="none"))

    yearly = RecurrenceRule(freq="yearly")
    session.add(yearly)
    await session.flush()

    family = ContactGroup(owner_id=DEMO_USER_ID, name="Family")
    session.add(family)
    await session.flush()

    # (name, relationship, occasion kind, title, days from today, years ago, phones, emails)
    people = [
        ("Rohit Sharma (Demo)", "friend", "birthday", "Rohit's Birthday", 3, 27,
         ["+919800000001"], ["rohit.demo@lluvia.test"]),
        ("Meera Iyer (Demo)", "colleague", "custom", "Meera's Work Anniversary", 12, 3, ["+919800000002"], []),
        ("Amma (Demo)", "family", "birthday", "Amma's Birthday", 26, 58, ["+919800000003"], []),
        ("Kabir Rao (Demo)", "mentor", "birthday", "Kabir's Birthday", 75, 45, [], ["kabir.demo@lluvia.test"]),
    ]
    # Invented demo memories, labelled "(Demo)", so Memories and Muse have something to show.
    memories = {"Amma (Demo)": ("Taught me her filter coffee (Demo)", "She says the secret is patience and a hot "
                                "steel tumbler.", "favourite_activity"),
                "Kabir Rao (Demo)": ("First code review together (Demo)", "He spent an hour explaining why naming "
                                     "matters. I still use his checklist.", "conversation")}
    for name, rel, kind, title, in_days, years, phones, emails in people:
        contact = Contact(owner_id=DEMO_USER_ID, display_name=name, first_name=name.split()[0],
                          relationship_type=rel, phones=phones, emails=emails)
        session.add(contact)
        await session.flush()
        session.add(ContactSourceLink(contact_id=contact.id, source="manual"))
        if rel == "family":
            session.add(ContactGroupMember(group_id=family.id, contact_id=contact.id))
        session.add(Occasion(owner_id=DEMO_USER_ID, contact_id=contact.id, kind=kind, title=title,
                             occasion_date=_years_back(today + timedelta(days=in_days), years),
                             recurrence_rule_id=yearly.id, timezone=DEMO_TIMEZONE))
        if name in memories:
            m_title, m_body, m_cat = memories[name]
            session.add(Memory(owner_id=DEMO_USER_ID, contact_id=contact.id, title=m_title, body=m_body,
                               category=m_cat))

    journal = Journal(owner_id=DEMO_USER_ID, name="My Journal", is_default=True)
    session.add(journal)
    await session.flush()
    tz = ZoneInfo(DEMO_TIMEZONE)
    # (days ago, type, title, text, tags, mood)
    entries = [
        (1, "gratitude", "Small things (Demo)",
         "Chai on the balcony before anyone else was awake.\nA long call with Amma.\n"
         "Finished the book I started in May.",
         ["gratitude", "family"], "grateful"),
        (6, "daily", "A slower Sunday (Demo)",
         "Didn't plan anything today and it was exactly right. Walked to the lake, came back, wrote this.",
         ["weekend"], "calm"),
        (365, "travel", "First evening in Kochi (Demo)",
         "The ferry ride at sunset. Fort Kochi smells of rain and fried fish.", ["travel"], "excited"),
    ]
    for days_ago, kind, title, text, tags, mood in entries:
        d = today - timedelta(days=days_ago)
        doc = journal_doc.from_plain_text(text)
        body_text = journal_doc.plain_text(doc)
        entry = JournalEntry(id=uuid.uuid5(DEMO_USER_ID, f"demo-entry-{days_ago}"), owner_id=DEMO_USER_ID,
                             journal_id=journal.id, entry_type=kind, title=title, body=doc, body_text=body_text,
                             word_count=journal_doc.word_count(body_text), entry_date=d, timezone=DEMO_TIMEZONE,
                             tags=tags)
        session.add(entry)
        await session.flush()
        session.add(MoodRecord(id=uuid.uuid5(DEMO_USER_ID, f"demo-mood-{days_ago}"), owner_id=DEMO_USER_ID,
                               mood=mood, intensity=3, recorded_at=datetime(d.year, d.month, d.day, 21, tzinfo=tz),
                               local_date=d, entry_id=entry.id))
    await session.commit()
