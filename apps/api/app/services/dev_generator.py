"""
DEVELOPMENT ONLY — sample greeting text without an AI provider.

Composes greetings from fixed English phrases so the Wishes studio can be built and tested without
API keys. It does not understand language: it cannot translate or change the tone of existing text,
and it says so. Responses from it are labelled "sample text" in the API and the apps; it is never
selected outside development and test (see services.ai.configured_providers).
"""

from __future__ import annotations

import hashlib
import re

from app.services.ai import AIRequest, ProviderError

_WISH = {
    "birthday": ["Happy birthday", "Wishing you the happiest of birthdays", "Here's to another year of you"],
    "anniversary": ["Happy anniversary", "Celebrating the two of you today", "Here's to your love story"],
    "wedding": ["Congratulations on your wedding", "Wishing you both a lifetime of happiness",
                "Here's to the beginning of your forever"],
    "festival": ["Wishing you a joyful festival", "Warm festive wishes to you and your family",
                 "May this festival bring light to your home"],
    "graduation": ["Congratulations, graduate", "You did it — congratulations on graduating",
                   "So proud of everything you've achieved"],
    "promotion": ["Congratulations on your promotion", "Well-deserved news — congratulations",
                  "Here's to your next chapter at work"],
    "achievement": ["Congratulations on this achievement", "What a milestone — well done",
                    "You earned every bit of this"],
    "farewell": ["Wishing you well on your next adventure", "It won't be the same without you",
                 "Goodbyes are hard, but here's to what's next"],
    "congratulations": ["Congratulations", "This is wonderful news", "So happy for you"],
    "appreciation": ["Thank you", "I'm grateful for you", "Thank you for everything you do"],
    "apology": ["I'm sorry", "I owe you an apology", "I've been thinking about what happened, and I'm sorry"],
    "get_well": ["Get well soon", "Sending you healing wishes", "Thinking of you and hoping you feel better soon"],
    "condolence": ["I'm so sorry for your loss", "Holding you in my thoughts", "With deepest sympathy"],
    "good_morning": ["Good morning", "Rise and shine", "Morning! Hope today is kind to you"],
    "good_night": ["Good night", "Sleep well", "Sweet dreams"],
    "custom": ["Thinking of you", "Sending you warm wishes", "A little note, just for you"],
}

_BODY = {
    "birthday": ["May this year bring you everything that makes you smile.",
                 "I hope today is full of laughter, good food and the people you love.",
                 "You make the people around you happier just by being you.",
                 "Here's to new adventures and the calm moments in between."],
    "anniversary": ["Watching the two of you together is a reminder of what love looks like.",
                    "May the years ahead be as full of warmth as the ones behind you.",
                    "Here's to every inside joke, every adventure and every quiet evening."],
    "condolence": ["There are no right words, but I want you to know I'm here.",
                   "Please take all the time you need. I'm only a call away.",
                   "May the memories you shared bring you some comfort in the days ahead."],
    "apology": ["I didn't handle things well, and I understand if you need time.",
                "You matter to me, and I want to make it right.",
                "I'm listening whenever you're ready to talk."],
    "get_well": ["Rest, take it slow, and let the people around you take care of you.",
                 "Everyone's rooting for you.", "I'm here if you need anything at all."],
}
_DEFAULT_BODY = ["You deserve every bit of happiness coming your way.",
                 "I'm grateful to have you in my life.",
                 "Wishing you a day as wonderful as you are.",
                 "Here's to more moments worth remembering."]

_CLOSE = {
    "heartfelt": ["With love", "Always cheering for you", "With all my heart"],
    "professional": ["Best regards", "Warm regards", "With best wishes"],
    "humorous": ["Don't let the cake win", "Try to act surprised", "No pressure, but this message is legendary"],
    "emotional": ["You mean more to me than words can say", "Holding you close in my thoughts",
                  "Always and always"],
    "poetic": ["May the light find you, always", "Like stars that keep their quiet watch",
               "In every season, warmly"],
    "casual": ["Catch you soon", "Have the best day", "Talk soon"],
    "formal": ["With sincere regards", "Respectfully yours", "With kind regards"],
    "minimal": ["", "", ""],
}
_EMOJI = {"birthday": "🎂", "anniversary": "💞", "wedding": "💍", "festival": "🪔", "graduation": "🎓",
          "promotion": "🎉", "achievement": "🏆", "farewell": "👋", "congratulations": "🎉", "appreciation": "🙏",
          "apology": "🤍", "get_well": "🌷", "condolence": "🕊️", "good_morning": "☀️", "good_night": "🌙",
          "custom": "✨"}
_SENTENCES = {"short": 1, "medium": 2, "long": 4}
_SOMBRE = {"condolence", "apology", "get_well"}


def _pick(items: list[str], seed: int, offset: int) -> str:
    return items[(seed + offset) % len(items)]


def compose(ctx: dict, variant: int) -> str:
    occasion = ctx.get("occasion", "custom")
    tone = ctx.get("tone", "heartfelt")
    length = ctx.get("length", "medium")
    name = (ctx.get("recipient_name") or "").strip()
    seed = int(hashlib.sha256(f"{occasion}|{tone}|{name}|{ctx.get('nonce', '')}".encode()).hexdigest()[:8], 16)

    wish = _pick(_WISH.get(occasion, _WISH["custom"]), seed, variant)
    if occasion == "custom" and ctx.get("custom_occasion"):
        wish = f"Thinking of you on {ctx['custom_occasion']}"
    greeting = f"{wish}, {name}!" if name and tone != "formal" else (f"Dear {name}, {wish.lower()}." if name else f"{wish}!")
    if occasion in _SOMBRE:
        greeting = greeting.replace("!", ".")

    body_bank = _BODY.get(occasion, _DEFAULT_BODY)
    count = _SENTENCES.get(length, 2)
    if tone == "minimal":
        count = min(count, 1)
    sentences = [_pick(body_bank, seed, variant + i) for i in range(count)]
    sentences = list(dict.fromkeys(sentences))
    if tone == "humorous" and occasion not in _SOMBRE:
        sentences.append("(Age is just a number. A big one, but still.)" if occasion == "birthday"
                         else "(I'd say more, but I'm saving it for the celebration.)")

    titles = ctx.get("memory_titles") or []
    if titles and occasion not in _SOMBRE:
        sentences.append(f"I still think about {_pick(titles, seed, variant).rstrip('.')}.")
    close = _pick(_CLOSE.get(tone, _CLOSE["heartfelt"]), seed, variant)
    if occasion in _SOMBRE and tone == "humorous":
        close = "Thinking of you"
    parts = [greeting, " ".join(sentences)]
    if close:
        parts.append(close + ("," if tone in ("professional", "formal") else "."))
    text = "\n\n".join(p for p in parts if p)
    if ctx.get("emoji", "some") != "none" and occasion not in ("condolence",):
        text += " " + _EMOJI.get(occasion, "✨") * (2 if ctx.get("emoji") == "lots" else 1)
    return text.strip()


def _grammar(text: str) -> str:
    text = re.sub(r"[ \t]+", " ", text).strip()
    text = re.sub(r"\s+([,.!?])", r"\1", text)
    text = re.sub(r"\bi\b", "I", text)
    out = re.sub(r"(^|[.!?]\s+|\n\s*)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)
    if out and out[-1].isalnum():
        out += "."
    return out


class DevGenerator:
    name = "dev"
    model = "sample-text"

    async def complete(self, req: AIRequest) -> dict:
        ctx = req.context
        if req.task == "generate":
            count = int(ctx.get("count", 3))
            return {"greetings": [compose(ctx, i) for i in range(count)]}
        if req.task == "grammar":
            return {"text": _grammar(ctx.get("text", ""))}
        if req.task in ("muse", "journal", "memory_proposal", "starters", "gift_ideas", "replay", "recap"):
            from app.services import dev_intelligence
            return getattr(dev_intelligence, req.task)(ctx)
        raise ProviderError(
            "dev_unsupported",
            "Translating and changing tone need a real AI provider (Gemini or Groq). The development "
            "sample-text generator can't do it.",
            retryable=False,
        )
