"""Surprise page templates (spec §23). Each one is a starting document the owner then edits.

`{name}` is replaced with the recipient's name and `{sender}` with the owner's first name when a page is
created. Free plans get the basic templates; Plus adds the premium ones (spec §29). Every component a
template uses is fully working — there are no decorative stand-ins.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass, field

CATEGORIES = ("birthday", "anniversary", "friendship", "family", "proposal", "graduation", "wedding", "festival",
              "appreciation", "custom")


@dataclass(frozen=True)
class MomentTemplate:
    key: str
    name: str
    category: str
    description: str
    theme: str
    premium: bool
    components: list[dict] = field(default_factory=list)


def _c(type_: str, **fields) -> dict:
    return {"type": type_, **fields}


TEMPLATES: list[MomentTemplate] = [
    MomentTemplate("birthday-classic", "Birthday surprise", "birthday",
                   "A welcome, a cake to blow out, a gift to unwrap and a message wall.", "rose", False, [
                       _c("welcome", title="Happy birthday, {name}!", subtitle="Someone made you a little surprise.",
                          button_label="Open your surprise"),
                       _c("cake", message="Make a wish, {name}", candles=5, flavour="strawberry"),
                       _c("gift", style="box", wrap="crimson", reveal_title="A wish, just for you",
                          reveal_text="Here's to the year ahead — may it be your best yet."),
                       _c("greeting", text="Happy birthday, {name}! Thank you for being you.", signature="{sender}"),
                       _c("message_wall", title="Birthday wishes", prompt="Leave {name} a birthday wish"),
                       _c("finale", title="Happy birthday!", text="With love, {sender}", effect="confetti"),
                   ]),
    MomentTemplate("anniversary-classic", "Anniversary", "anniversary",
                   "Your story so far, a letter and a celebration.", "midnight", False, [
                       _c("welcome", title="Happy anniversary, {name}", subtitle="A few of our moments.",
                          button_label="Begin"),
                       _c("timeline", title="Our story", items=[
                           {"date_label": "The beginning", "title": "Where it all started", "text": ""}]),
                       _c("letter", title="To you", text="", signature="{sender}"),
                       _c("celebration", effect="hearts", text="Here's to many more."),
                   ]),
    MomentTemplate("friendship-classic", "For a friend", "friendship",
                   "Hidden notes, a quiz about your friendship and a gallery.", "rose", False, [
                       _c("welcome", title="Hey {name}!", subtitle="This one's for you.", button_label="Let's go"),
                       _c("hidden_messages", title="Tap to open", items=[
                           {"label": "Why you're the best", "message": "Write something here."}]),
                       _c("quiz", title="How well do you know us?", questions=[
                           {"question": "Where did we first meet?", "options": ["School", "Work"], "answer": 0,
                            "explanation": ""}]),
                       _c("gallery", title="Us", layout="scrapbook", photos=[]),
                       _c("finale", title="Thanks for everything", text="— {sender}", effect="sparkles"),
                   ]),
    MomentTemplate("family-classic", "Family celebration", "family",
                   "A warm message, family photos and a wall for everyone's wishes.", "pearl", False, [
                       _c("welcome", title="For {name}", subtitle="From all of us, with love.", button_label="Open"),
                       _c("greeting", text="", signature="{sender}"),
                       _c("gallery", title="Family moments", layout="grid", photos=[]),
                       _c("message_wall", title="Wishes from the family", prompt="Add your wishes for {name}"),
                       _c("finale", title="We love you", text="", effect="petals"),
                   ]),
    MomentTemplate("proposal-classic", "A question", "proposal",
                   "A countdown, your story and the big question.", "midnight", False, [
                       _c("welcome", title="{name}…", subtitle="I have something to ask you.",
                          button_label="Keep going"),
                       _c("timeline", title="How we got here", items=[
                           {"date_label": "", "title": "The day we met", "text": ""}]),
                       _c("letter", title="", text="", signature="{sender}"),
                       _c("finale", title="Will you…?", text="", effect="hearts"),
                   ]),
    MomentTemplate("graduation-classic", "Graduation", "graduation",
                   "Celebrate the achievement with a timeline and a wall of congratulations.", "gold", False, [
                       _c("welcome", title="Congratulations, {name}!", subtitle="You did it.", button_label="Celebrate"),
                       _c("timeline", title="The journey", items=[
                           {"date_label": "Day one", "title": "The first day", "text": ""}]),
                       _c("message_wall", title="Congratulations", prompt="Congratulate {name}"),
                       _c("finale", title="On to the next adventure", text="", effect="confetti"),
                   ]),
    MomentTemplate("wedding-classic", "Wedding wishes", "wedding",
                   "A letter, photos and a wall of blessings for the couple.", "pearl", False, [
                       _c("welcome", title="Congratulations, {name}", subtitle="Wishing you a lifetime of love.",
                          button_label="Open"),
                       _c("letter", title="Our wishes", text="", signature="{sender}"),
                       _c("gallery", title="", layout="slideshow", photos=[]),
                       _c("message_wall", title="Blessings", prompt="Leave a blessing for the couple"),
                       _c("finale", title="With love", text="", effect="petals"),
                   ]),
    MomentTemplate("festival-classic", "Festival greetings", "festival",
                   "A bright greeting with a celebration effect.", "gold", False, [
                       _c("welcome", title="Warm wishes, {name}", subtitle="", button_label="Open"),
                       _c("greeting", text="Wishing you and your family joy, light and good health.",
                          signature="{sender}"),
                       _c("celebration", effect="sparkles", text="Happy festivities!"),
                   ]),
    MomentTemplate("appreciation-classic", "Thank you", "appreciation",
                   "Say thank you with hidden notes and a letter.", "rose", False, [
                       _c("welcome", title="Thank you, {name}", subtitle="A few words I wanted to say.",
                          button_label="Read"),
                       _c("hidden_messages", title="Things I appreciate", items=[
                           {"label": "One", "message": "Write something here."}]),
                       _c("letter", title="", text="", signature="{sender}"),
                       _c("finale", title="Thank you", text="", effect="hearts"),
                   ]),
    MomentTemplate("custom-blank", "Start from scratch", "custom",
                   "A single welcome section. Add whatever you like.", "rose", False, [
                       _c("welcome", title="For {name}", subtitle="", button_label="Open"),
                   ]),
    MomentTemplate("invitation", "Invitation with RSVP", "custom",
                   "Invite people with the details, a countdown and an RSVP form.", "pearl", False, [
                       _c("invitation", title="You're invited", starts_at=None, timezone="Asia/Kolkata", venue="",
                          details="", dress_code="", map_url=None),
                       _c("countdown", title="Counting down", target=None, done_text="It's today!"),
                       _c("rsvp", title="Will you join us?", question="Let us know if you can make it.",
                          ask_guests=True, max_guests=4),
                   ]),
    # --- Premium (Plus) -----------------------------------------------------------------------------
    MomentTemplate("birthday-treasure", "Birthday treasure hunt", "birthday",
                   "Clues lead to the gift, with a cake, a quiz and a voice message.", "gold", True, [
                       _c("welcome", title="Happy birthday, {name}!", subtitle="Your gift is hidden. Find it.",
                          button_label="Start the hunt"),
                       _c("treasure_hunt", title="Follow the clues", steps=[
                           {"clue": "Where do we always go for coffee?", "answer": "", "hint": ""}],
                          final_text="You found it!"),
                       _c("gift", style="box", wrap="gold", reveal_title="", reveal_text=""),
                       _c("cake", message="Make a wish", candles=7, flavour="chocolate"),
                       _c("audio", title="A message for you", clip_id=None),
                       _c("finale", title="Happy birthday!", text="— {sender}", effect="confetti"),
                   ]),
    MomentTemplate("anniversary-golden", "Golden anniversary", "anniversary",
                   "A slideshow, a timeline of years, a letter and a song.", "gold", True, [
                       _c("welcome", title="Happy anniversary, {name}", subtitle="Every year with you.",
                          button_label="Begin"),
                       _c("gallery", title="Through the years", layout="slideshow", photos=[]),
                       _c("timeline", title="Our years", items=[{"date_label": "", "title": "Year one", "text": ""}]),
                       _c("audio", title="Our song", clip_id=None),
                       _c("letter", title="", text="", signature="{sender}"),
                       _c("finale", title="Forever", text="", effect="hearts"),
                   ]),
    MomentTemplate("proposal-countdown", "Proposal countdown", "proposal",
                   "A countdown to the moment, hidden notes and a final reveal.", "midnight", True, [
                       _c("countdown", title="Something is coming…", target=None, done_text="It's time."),
                       _c("hidden_messages", title="Reasons", items=[
                           {"label": "Reason one", "message": "Write something here."}]),
                       _c("audio", title="Listen", clip_id=None),
                       _c("finale", title="Will you marry me?", text="", effect="hearts"),
                   ]),
    MomentTemplate("festival-lights", "Festival of lights", "festival",
                   "A gift to unwrap, family photos and sparkling wishes.", "gold", True, [
                       _c("welcome", title="Happy festivities, {name}!", subtitle="", button_label="Light it up"),
                       _c("gift", style="box", wrap="gold", reveal_title="A little light for you", reveal_text=""),
                       _c("gallery", title="Celebrations", layout="grid", photos=[]),
                       _c("message_wall", title="Wishes", prompt="Share your festival wishes"),
                       _c("celebration", effect="sparkles", text="Wishing you light and joy."),
                   ]),
]
BY_KEY = {t.key: t for t in TEMPLATES}


def _fill(value, name: str, sender: str):
    if isinstance(value, str):
        return value.replace("{name}", name).replace("{sender}", sender)
    if isinstance(value, list):
        return [_fill(v, name, sender) for v in value]
    if isinstance(value, dict):
        return {k: _fill(v, name, sender) for k, v in value.items()}
    return value


def instantiate(template: MomentTemplate, recipient_name: str, sender_name: str) -> dict:
    """A fresh document with new section IDs and names filled in (truncated to field limits on validation)."""
    comps = []
    for c in template.components:
        filled = _fill(c, recipient_name or "you", sender_name or "")
        comps.append({"id": f"c{secrets.token_hex(4)}", **filled})
    return {"version": 1, "components": comps}
