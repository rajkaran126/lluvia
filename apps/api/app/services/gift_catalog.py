"""A small, hand-written catalogue of gift ideas (spec §27): budget-, occasion- and interest-based suggestions
that work on every plan without AI. Ideas are generic ("a cookbook from their favourite cuisine"), with no
merchants, links or prices beyond a rough band. LLUVIA never places orders.
"""

from __future__ import annotations

from dataclasses import dataclass

BANDS = ("under_500", "500_2000", "2000_5000", "over_5000")
BAND_LABELS = {"under_500": "Under ₹500", "500_2000": "₹500–2,000", "2000_5000": "₹2,000–5,000",
               "over_5000": "Over ₹5,000"}


@dataclass(frozen=True)
class Idea:
    title: str
    why: str
    band: str
    tags: tuple[str, ...]             # interest keywords
    occasions: tuple[str, ...] = ()   # empty = any occasion


IDEAS: tuple[Idea, ...] = (
    Idea("A handwritten letter", "Costs nothing and is kept for years.", "under_500", ("writing", "family", "love")),
    Idea("A framed photo of a shared moment", "Brings back a memory you both treasure.", "500_2000",
         ("photography", "family", "travel", "friends")),
    Idea("A plant for their desk or window", "Something living that grows with them.", "under_500",
         ("gardening", "plants", "nature", "home")),
    Idea("A cookbook from a cuisine they love", "For someone who enjoys cooking or trying new food.", "500_2000",
         ("cooking", "food", "baking")),
    Idea("A set of good-quality spices or teas", "Small luxury for everyday cooking or chai time.", "500_2000",
         ("cooking", "tea", "coffee", "food")),
    Idea("Fresh flowers", "Simple and always welcome.", "500_2000", ("flowers", "home", "love"),
         ("birthday", "anniversary", "appreciation")),
    Idea("A novel by an author they like", "Thoughtful when you know their taste.", "under_500",
         ("reading", "books", "literature")),
    Idea("A journal and a nice pen", "For notes, plans or a diary.", "500_2000", ("writing", "journaling", "art")),
    Idea("A sketchbook and pencils", "For someone who draws or wants to start.", "500_2000",
         ("art", "drawing", "painting", "sketching")),
    Idea("Tickets to a concert or show", "A shared experience they'll remember.", "2000_5000",
         ("music", "concerts", "theatre", "movies")),
    Idea("A cooking or pottery class together", "Time together, and a new skill.", "2000_5000",
         ("cooking", "pottery", "art", "crafts")),
    Idea("A day trip to somewhere they've wanted to visit", "An experience rather than a thing.", "2000_5000",
         ("travel", "nature", "hiking", "adventure")),
    Idea("Comfortable running or walking gear", "Useful if they're active.", "2000_5000",
         ("running", "fitness", "walking", "sports", "yoga")),
    Idea("A yoga mat or meditation cushion", "Supports a calm routine.", "500_2000", ("yoga", "meditation", "fitness")),
    Idea("A board game for family evenings", "Brings people around the table.", "500_2000",
         ("games", "board games", "family", "friends")),
    Idea("A jigsaw puzzle of a place they love", "A slow, satisfying evening activity.", "500_2000",
         ("puzzles", "games", "travel")),
    Idea("A personalised mug or cushion with a photo", "Everyday reminder of you.", "under_500",
         ("home", "family", "friends", "coffee", "tea")),
    Idea("A music subscription or a playlist you made", "Their favourite songs, anywhere.", "under_500",
         ("music", "songs")),
    Idea("Wireless earphones", "Practical for music, calls and travel.", "2000_5000", ("music", "travel", "tech")),
    Idea("A smart speaker or a good Bluetooth speaker", "Music at home or outdoors.", "over_5000",
         ("music", "tech", "home")),
    Idea("A watch", "A lasting gift for a milestone.", "over_5000", ("fashion", "style"),
         ("graduation", "anniversary", "wedding", "birthday")),
    Idea("A piece of jewellery", "Classic for anniversaries and milestones.", "over_5000",
         ("jewellery", "fashion", "style"), ("anniversary", "wedding", "birthday")),
    Idea("A handwoven saree, stole or scarf", "Traditional and personal.", "2000_5000",
         ("fashion", "textiles", "traditional", "style"), ("festival", "wedding", "anniversary", "birthday")),
    Idea("A box of mithai or homemade sweets", "Perfect for festivals and celebrations.", "under_500",
         ("sweets", "food", "baking"), ("festival", "birthday", "appreciation", "wedding")),
    Idea("Diyas, candles or lights for the home", "Brightens a festive season.", "under_500",
         ("home", "decor", "traditional"), ("festival",)),
    Idea("A photo album or scrapbook of your years together", "Collects memories in one place.", "500_2000",
         ("photography", "family", "love", "crafts"), ("anniversary", "birthday", "wedding")),
    Idea("A dinner at their favourite restaurant", "Time together over food they love.", "2000_5000",
         ("food", "dining", "restaurants"), ("anniversary", "birthday", "graduation")),
    Idea("A spa or massage voucher", "Time to rest.", "2000_5000", ("wellness", "relaxation", "self-care")),
    Idea("A professional book or course in their field", "Supports the next step in their career.", "500_2000",
         ("career", "learning", "books"), ("graduation",)),
    Idea("A good backpack or laptop bag", "Useful for a new chapter.", "2000_5000", ("travel", "work", "college"),
         ("graduation",)),
    Idea("A home cooking kit for their favourite dish", "Make it together.", "500_2000", ("cooking", "food")),
    Idea("A coffee brewer (French press, pour-over or moka pot)", "For coffee lovers.", "500_2000",
         ("coffee",)),
    Idea("A telescope or binoculars", "For stargazers and birdwatchers.", "over_5000",
         ("astronomy", "birdwatching", "nature", "science")),
    Idea("A camera accessory (tripod, lens or strap)", "For someone into photography.", "2000_5000",
         ("photography", "travel")),
    Idea("Cricket or badminton gear", "For weekend games.", "500_2000", ("cricket", "badminton", "sports")),
    Idea("A football or a club jersey", "For a football fan.", "500_2000", ("football", "sports")),
    Idea("A sewing, knitting or embroidery kit", "For crafty hands.", "500_2000",
         ("sewing", "knitting", "embroidery", "crafts")),
    Idea("A Lego or model-building set", "Hours of focused fun.", "2000_5000", ("lego", "models", "building", "games")),
    Idea("A thank-you card with a small treat", "Simple appreciation that lands.", "under_500",
         ("appreciation",), ("appreciation",)),
    Idea("A couple's photoshoot", "A memory captured professionally.", "over_5000",
         ("photography", "love"), ("anniversary", "wedding", "proposal")),
    Idea("Something for their new home", "Useful and welcome for newlyweds.", "2000_5000", ("home", "cooking"),
         ("wedding",)),
    Idea("A charity donation in their name", "Meaningful for someone who cares about a cause.", "500_2000",
         ("charity", "volunteering", "environment", "animals")),
    Idea("A pet accessory for their dog or cat", "For proud pet parents.", "500_2000", ("pets", "dogs", "cats", "animals")),
    Idea("A hand-made gift from you", "Your time and care make it special.", "under_500",
         ("crafts", "art", "love", "friends")),
    Idea("A gaming accessory or a game they've wanted", "For gamers.", "2000_5000", ("gaming", "video games", "tech")),
    Idea("A perfume or attar", "A personal, lasting gift.", "2000_5000", ("fragrance", "fashion", "style")),
    Idea("A plan for a surprise day together", "An experience you organise for them.", "500_2000",
         ("adventure", "love", "friends", "family")),
)


def suggest(occasion: str | None, budget: str | None, interests: list[str], given: set[str],
            limit: int = 8) -> list[Idea]:
    """Rank ideas: matching interests count most, then occasion fit. Already-given titles are skipped."""
    want = {i.strip().lower() for i in interests if i.strip()}
    scored = []
    for idea in IDEAS:
        if idea.title.lower() in given or (budget and idea.band != budget):
            continue
        if idea.occasions and occasion and occasion not in idea.occasions:
            continue
        hits = sum(1 for t in idea.tags if any(t in w or w in t for w in want))
        score = hits * 3 + (1 if occasion and occasion in idea.occasions else 0)
        scored.append((score, idea))
    scored.sort(key=lambda p: -p[0])
    return [i for _, i in scored[:limit]]


def matched_interests(idea: Idea, interests: list[str]) -> list[str]:
    want = [i.strip() for i in interests if i.strip()]
    return [w for w in want if any(t in w.lower() or w.lower() in t for t in idea.tags)]
