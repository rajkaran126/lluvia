"""LLUVIA's own greeting and card templates (spec §21 "reusable templates", §22.1 "template selection").

They ship with the API rather than living in the database so every environment has the same set and
they are reviewed like code. People's own saved templates are rows in `templates`. Most are free; the
ones in `_PREMIUM_CARDS` / `_PREMIUM_GREETINGS` are LLUVIA Plus ("premium templates", spec §29).
"""

from __future__ import annotations

from app.services.card_doc import CardDoc

W, H = 1080, 1350


def _text(id_, text, y, size, *, font="playfair", weight=400, fill="#590D22", italic=False, h=None, x=90, w=900,
          align="center", spacing=0.0, lh=1.2):
    return {"id": id_, "type": "text", "x": x, "y": y, "width": w, "height": h or size * 1.4 * (text.count("\n") + 1),
            "text": text, "font": font, "size": size, "weight": weight, "italic": italic, "align": align,
            "fill": fill, "line_height": lh, "letter_spacing": spacing}


def _sticker(id_, sticker, x, y, size, fill, rotation=0, opacity=1.0):
    return {"id": id_, "type": "sticker", "sticker": sticker, "x": x, "y": y, "width": size, "height": size,
            "fill": fill, "rotation": rotation, "opacity": opacity}


def _shape(id_, shape, x, y, w, h, fill=None, stroke=None, stroke_width=0, radius=0, opacity=1.0):
    return {"id": id_, "type": "shape", "shape": shape, "x": x, "y": y, "width": w, "height": h, "fill": fill,
            "stroke": stroke, "stroke_width": stroke_width, "radius": radius, "opacity": opacity}


_CARDS = [
    ("card-birthday-rose-gold", "Rose-gold birthday", "birthday", {
        "version": 1, "width": W, "height": H, "background": {"kind": "solid", "color": "#FFF5F7"},
        "elements": [
            _shape("frame", "rect", 50, 50, W - 100, H - 100, fill=None, stroke="#C58A82", stroke_width=6, radius=36),
            _sticker("balloon1", "balloon", 120, 150, 180, "gradient:metallicRoseGold", rotation=-8),
            _sticker("balloon2", "balloon", 780, 120, 200, "gradient:metallicRosePink", rotation=10),
            _text("title", "Happy\nBirthday", 420, 150, fill="gradient:metallicRoseGold", weight=700, lh=1.05),
            _text("message", "Wishing you a year as lovely as you are.", 820, 44, font="inter", fill="#79515E", h=140),
            _sticker("cake", "cake", 465, 1010, 150, "gradient:metallicCrimson"),
        ]}),
    ("card-anniversary-crimson", "Crimson anniversary", "anniversary", {
        "version": 1, "width": W, "height": H, "background": {"kind": "gradient", "gradient": "metallicCrimson"},
        "elements": [
            _sticker("heart", "heart", 390, 180, 300, "#FFF5F7", opacity=0.95),
            _text("title", "Happy Anniversary", 560, 104, fill="#FFF5F7", weight=700),
            _text("message", "Here's to every chapter of your story.", 760, 44, font="inter", fill="#FFE0EA", h=120),
            _text("sign", "With love", 1100, 52, italic=True, fill="#FFF5F7"),
        ]}),
    ("card-festival-gold", "Festival lights", "festival", {
        "version": 1, "width": W, "height": H, "background": {"kind": "solid", "color": "#2B0A14"},
        "elements": [
            _sticker("sparkle1", "sparkle", 140, 140, 120, "gradient:metallicRoseGold"),
            _sticker("sparkle2", "sparkle", 820, 220, 90, "gradient:metallicPearl"),
            _sticker("sparkle3", "sparkle", 200, 980, 80, "gradient:metallicRosePink"),
            _sticker("sun", "sun", 400, 300, 280, "gradient:metallicRoseGold", opacity=0.9),
            _text("title", "Festive Wishes", 660, 110, fill="gradient:metallicPearl", weight=700),
            _text("message", "May your home be full of light, laughter and good food.", 860, 44, font="inter",
                  fill="#FFE0EA", h=150),
        ]}),
    ("card-thank-you-minimal", "Simple thank you", "appreciation", {
        "version": 1, "width": W, "height": H, "background": {"kind": "solid", "color": "#FFFFFF"},
        "elements": [
            _shape("bar", "rect", 90, 560, 900, 4, fill="#C9184A"),
            _text("title", "Thank you", 380, 140, italic=True, fill="#590D22"),
            _text("message", "For everything — big and small.", 640, 46, font="inter", fill="#79515E"),
            _sticker("leaf", "leaf", 480, 900, 120, "#A4133C", rotation=20, opacity=0.8),
        ]}),
    ("card-congrats-confetti", "Confetti congratulations", "congratulations", {
        "version": 1, "width": W, "height": H, "background": {"kind": "gradient", "gradient": "metallicRosePink"},
        "elements": [
            _sticker("confetti1", "confetti", 80, 80, 260, "#FFFFFF", opacity=0.85),
            _sticker("confetti2", "confetti", 740, 960, 260, "#FFFFFF", rotation=180, opacity=0.85),
            _text("title", "Congratulations!", 520, 112, fill="#590D22", weight=700),
            _text("message", "So proud of you. This is only the beginning.", 720, 46, font="inter", fill="#590D22",
                  h=140),
        ]}),
    ("card-get-well-blush", "Gentle get well", "get_well", {
        "version": 1, "width": W, "height": H, "background": {"kind": "solid", "color": "#FFE5EC"},
        "elements": [
            _sticker("flower", "flower", 390, 170, 300, "gradient:metallicRosePink"),
            _text("title", "Get well soon", 600, 100, fill="#590D22"),
            _text("message", "Thinking of you and sending all my warmth.", 780, 44, font="inter", fill="#79515E",
                  h=140),
        ]}),
    ("card-condolence-pearl", "Quiet sympathy", "condolence", {
        "version": 1, "width": W, "height": H, "background": {"kind": "gradient", "gradient": "metallicPearl"},
        "elements": [
            _sticker("leaf", "leaf", 480, 260, 120, "#79515E", opacity=0.7),
            _text("title", "With deepest sympathy", 520, 84, fill="#3F3036"),
            _text("message", "Holding you in my thoughts.", 700, 44, font="inter", fill="#5A4A50"),
        ]}),
    ("card-good-night-moon", "Good night moon", "good_night", {
        "version": 1, "width": 1080, "height": 1080, "background": {"kind": "solid", "color": "#1F0A12"},
        "elements": [
            _sticker("moon", "moon", 390, 160, 300, "gradient:metallicPearl"),
            _sticker("star1", "star", 200, 220, 60, "#FFE0EA"),
            _sticker("star2", "star", 820, 320, 44, "#FFE0EA"),
            _text("title", "Good night", 560, 110, italic=True, fill="#FFF5F7"),
            _text("message", "Sleep well. Sweet dreams.", 740, 44, font="inter", fill="#FFE0EA"),
        ]}),
]

_PREMIUM_CARDS = [
    ("card-plus-birthday-gold-frame", "Gilded birthday", "birthday", {
        "version": 1, "width": W, "height": H, "background": {"kind": "gradient", "gradient": "metallicPearl"},
        "elements": [
            _shape("outer", "rect", 40, 40, W - 80, H - 80, fill=None, stroke="#B88A3E", stroke_width=10, radius=28),
            _shape("inner", "rect", 80, 80, W - 160, H - 160, fill=None, stroke="#C58A82", stroke_width=3, radius=20),
            _sticker("star1", "star", 150, 160, 90, "gradient:metallicRoseGold", rotation=-12),
            _sticker("star2", "star", 840, 170, 70, "gradient:metallicRoseGold", rotation=14),
            _text("title", "Happy\nBirthday", 380, 160, fill="gradient:metallicRoseGold", weight=700, lh=1.0),
            _text("message", "Here's to the year that's waiting for you.", 820, 46, font="inter", fill="#79515E",
                  h=140),
            _sticker("cake", "cake", 460, 1010, 160, "gradient:metallicRoseGold"),
        ]}),
    ("card-plus-love-letter", "Love letter", "anniversary", {
        "version": 1, "width": W, "height": H, "background": {"kind": "solid", "color": "#FFF8F3"},
        "elements": [
            _shape("paper", "rect", 110, 120, W - 220, H - 240, fill="#FFFFFF", stroke="#E8C9C9", stroke_width=2,
                   radius=12),
            _sticker("heart1", "heart", 450, 170, 180, "gradient:metallicRuby"),
            _text("title", "To my favourite person", 420, 80, italic=True, fill="#590D22", w=820, x=130),
            _text("message", "Every ordinary day with you\nfeels like a celebration.", 640, 48, font="inter",
                  fill="#79515E", h=180, w=820, x=130),
            _sticker("ribbon", "ribbon", 470, 1000, 140, "gradient:metallicCrimson"),
        ]}),
    ("card-plus-diya-night", "Diya night", "festival", {
        "version": 1, "width": W, "height": H, "background": {"kind": "gradient", "gradient": "metallicRuby"},
        "elements": [
            _sticker("sun", "sun", 360, 180, 360, "gradient:metallicRoseGold", opacity=0.85),
            _sticker("s1", "sparkle", 120, 140, 90, "#FFE0EA"),
            _sticker("s2", "sparkle", 870, 260, 70, "#FFE0EA"),
            _sticker("s3", "sparkle", 160, 1040, 70, "#FFE0EA"),
            _sticker("s4", "sparkle", 860, 1000, 100, "#FFE0EA"),
            _text("title", "Shubh Deepavali", 640, 104, fill="gradient:metallicPearl", weight=700),
            _text("message", "Light, love and sweetness to you and yours.", 830, 44, font="inter", fill="#FFE0EA",
                  h=130),
        ]}),
    ("card-plus-graduation-cap", "Gold graduation", "graduation", {
        "version": 1, "width": W, "height": H, "background": {"kind": "solid", "color": "#1F0A12"},
        "elements": [
            _shape("band", "rect", 0, 520, W, 260, fill="#2E0F1B"),
            _sticker("star", "star", 440, 200, 200, "gradient:metallicRoseGold"),
            _text("title", "You did it!", 560, 120, fill="gradient:metallicRoseGold", weight=700),
            _text("message", "So proud of everything you've worked for.", 860, 44, font="inter", fill="#FFE0EA",
                  h=130),
            _sticker("c1", "confetti", 140, 1020, 140, "gradient:metallicPearl"),
            _sticker("c2", "confetti", 800, 1000, 140, "gradient:metallicRosePink"),
        ]}),
]

for _ref, _title, _occ, _doc in _CARDS + _PREMIUM_CARDS:  # templates must always be valid documents
    CardDoc.model_validate(_doc)

CARD_TEMPLATES = [{"id": ref, "kind": "card", "title": title, "occasion": occ, "language": None, "tone": None,
                   "body": None, "card_doc": doc, "is_own": False, "premium": False} for ref, title, occ, doc in _CARDS]
CARD_TEMPLATES += [{"id": ref, "kind": "card", "title": title, "occasion": occ, "language": None, "tone": None,
                    "body": None, "card_doc": doc, "is_own": False, "premium": True}
                   for ref, title, occ, doc in _PREMIUM_CARDS]

# (id, title, occasion, tone, body) — English. {name} is replaced with the recipient's name, if known.
_GREETINGS = [
    ("g-bday-warm", "Warm birthday", "birthday", "heartfelt",
     "Happy birthday, {name}! I hope this year brings you as much happiness as you bring everyone around you. "
     "Enjoy every moment today."),
    ("g-bday-funny", "Cheeky birthday", "birthday", "humorous",
     "Happy birthday, {name}! Another year older, and somehow still cooler than me. Eat the cake, make the wish, "
     "and don't count the candles."),
    ("g-bday-formal", "Professional birthday", "birthday", "professional",
     "Dear {name}, wishing you a very happy birthday and a successful year ahead. Warm regards."),
    ("g-anniv-love", "Anniversary", "anniversary", "heartfelt",
     "Happy anniversary, {name}! Watching your story grow is one of my favourite things. Here's to many more "
     "years of laughter and love."),
    ("g-wedding", "Wedding wishes", "wedding", "heartfelt",
     "Congratulations, {name}! Wishing you both a lifetime of love, patience and adventures. I'm so happy for you."),
    ("g-festival", "Festival greetings", "festival", "casual",
     "Warm festive wishes to you and your family, {name}! May the days ahead be bright, sweet and full of "
     "good company."),
    ("g-graduation", "Graduation", "graduation", "heartfelt",
     "Congratulations on graduating, {name}! All those late nights paid off. I can't wait to see what you do next."),
    ("g-promotion", "Promotion", "promotion", "professional",
     "Congratulations on your promotion, {name}. It's very well deserved, and I look forward to seeing you thrive "
     "in the new role."),
    ("g-achievement", "Achievement", "achievement", "casual",
     "{name}, you did it! What an achievement. Take a moment to celebrate — you've earned it."),
    ("g-farewell", "Farewell", "farewell", "heartfelt",
     "It won't be the same without you, {name}. Thank you for everything, and good luck with what comes next — "
     "stay in touch."),
    ("g-thanks", "Thank you", "appreciation", "heartfelt",
     "Thank you, {name}. What you did meant more to me than I can easily say. I'm grateful to have you in my life."),
    ("g-apology", "Apology", "apology", "heartfelt",
     "{name}, I'm sorry. I've been thinking about what happened and I know I got it wrong. You matter to me, and "
     "I'd like to make it right whenever you're ready."),
    ("g-get-well", "Get well", "get_well", "heartfelt",
     "Thinking of you, {name}. Rest up, take it slow, and let people look after you. Get well soon."),
    ("g-condolence", "Condolence", "condolence", "formal",
     "Dear {name}, I'm so sorry for your loss. Please know I'm thinking of you, and I'm here if you need anything "
     "at all."),
    ("g-morning", "Good morning", "good_morning", "casual",
     "Good morning, {name}! Hope today is gentle with you and full of small good things. ☀️"),
    ("g-night", "Good night", "good_night", "casual", "Good night, {name}. Sleep well and sweet dreams. 🌙"),
    ("g-congrats", "Congratulations", "congratulations", "heartfelt",
     "Congratulations, {name}! This is wonderful news and I'm so happy for you."),
]

_PREMIUM_GREETINGS = [
    ("g-plus-bday-poem", "Birthday verse", "birthday", "poetic",
     "{name}, another year of you —\nof laughter shared and kindness true.\nMay this one bring you all you seek,\n"
     "and every day feel like a peak. Happy birthday."),
    ("g-plus-anniv-years", "Through the years", "anniversary", "emotional",
     "Happy anniversary, {name}. Some days were easy and some weren't, and you chose each other every time. "
     "That's the most beautiful thing I know."),
    ("g-plus-mentor-thanks", "Thank you, mentor", "appreciation", "formal",
     "Dear {name}, thank you for your patience, your honesty and the time you gave me. Much of what I do well "
     "today, I learned from you."),
    ("g-plus-festival-family", "Festival for the family", "festival", "heartfelt",
     "Warmest wishes to you and the whole family, {name}. May your home be full of light, your table full of "
     "sweets and your days full of the people you love."),
]

GREETING_TEMPLATES = [{"id": tid, "kind": "greeting", "title": title, "occasion": occ, "language": "en",
                       "tone": tone, "body": body, "card_doc": None, "is_own": False, "premium": False}
                      for tid, title, occ, tone, body in _GREETINGS]
GREETING_TEMPLATES += [{"id": tid, "kind": "greeting", "title": title, "occasion": occ, "language": "en",
                        "tone": tone, "body": body, "card_doc": None, "is_own": False, "premium": True}
                       for tid, title, occ, tone, body in _PREMIUM_GREETINGS]
PREMIUM_IDS = {t["id"] for t in CARD_TEMPLATES + GREETING_TEMPLATES if t["premium"]}

BY_ID = {t["id"]: t for t in CARD_TEMPLATES + GREETING_TEMPLATES}


def fill_name(body: str, name: str | None) -> str:
    if name:
        return body.replace("{name}", name)
    # Without a name, drop the placeholder and tidy the punctuation around it.
    return (body.replace(", {name}", "").replace("Dear {name}, ", "").replace("{name}, ", "")
            .replace(" {name}", "").replace("{name}", "").strip())
