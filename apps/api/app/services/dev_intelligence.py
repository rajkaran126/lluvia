"""
DEVELOPMENT ONLY: rule-based stand-ins for the Phase 5 AI tasks, used when no AI provider key is configured
and the server runs in development. They don't understand language. They match keywords, copy sentences
and fill templates, and every response that uses them is labelled as development output in the apps.
"""

from __future__ import annotations

import re
from collections import Counter
from datetime import date, timedelta

_SENT = re.compile(r"(?<=[.!?])\s+|\n+")
_STOP = {"the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "at", "is", "was", "it", "my", "we",
         "i", "you", "our", "me", "that", "this", "be", "are", "were", "from", "by", "as", "so", "about", "had",
         "have", "has", "but", "not", "they", "she", "he", "her", "his", "them", "today", "really", "very", "just",
         "got", "did", "do", "after", "then", "when", "what", "which", "there", "their", "been", "will", "would",
         "could", "into", "out", "up", "all", "some", "more", "much", "felt", "feel", "day"}


def sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENT.split(text or "") if len(s.strip()) > 3]


def keywords(texts: list[str], n: int = 5) -> list[str]:
    words = Counter()
    for t in texts:
        for w in re.findall(r"[A-Za-z][A-Za-z'-]{3,}", t.lower()):
            if w not in _STOP:
                words[w] += 1
    return [w for w, c in words.most_common(n) if c >= 1]


# ---------------------------------------------------------------------------
# Journal tasks
# ---------------------------------------------------------------------------
_MATCH = {
    "gratitude": re.compile(r"\b(grateful|gratitude|thankful|thank|thanks|appreciat\w*|lucky|blessed)\b", re.I),
    "achievements": re.compile(r"\b(finished|completed|won|achiev\w*|promot\w*|passed|launched|managed to|"
                               r"proud|milestone|first time|learned|learnt|ran|built)\b", re.I),
}


def journal(ctx: dict) -> dict:
    task = ctx["task"]
    if task in ("organise", "grammar"):
        from app.services.dev_generator import _grammar
        text = ctx.get("text") or ""
        if task == "grammar":
            return {"text": _grammar(text)}
        lines = sentences(text)
        return {"text": "Notes\n" + "\n".join(f"• {s}" for s in lines)}
    entries = ctx.get("entries") or []
    recorded: list[dict] = []
    for e in entries:
        ss = sentences(e.get("text") or "") or ([e["title"]] if e.get("title") else [])
        if task in _MATCH:
            ss = [s for s in ss if _MATCH[task].search(s)]
        elif task in ("summary", "reflection"):
            ss = ss[:1]
        else:
            ss = []
        recorded.extend({"text": s[:240], "entry_ids": [e["id"]]} for s in ss[:2])
    if task == "themes":
        kw = keywords([e.get("text") or "" for e in entries], 6)
        for w in kw:
            ids = [e["id"] for e in entries if w in (e.get("text") or "").lower()][:6]
            recorded.append({"text": w, "entry_ids": ids})
    n = len(entries)
    span = f"{entries[0]['date']} to {entries[-1]['date']}" if n else ""
    top = ", ".join(keywords([e.get("text") or "" for e in entries], 3))
    generated = {
        "summary": f"Development sample (not AI): {n} entr{'y' if n == 1 else 'ies'} from {span}. "
                   f"Words that come up most: {top or '—'}.",
        "reflection": f"Development sample (not AI): across {n} entr{'y' if n == 1 else 'ies'} from {span}, you wrote "
                      f"most about {top or 'many things'}. What would you like to carry into the next few weeks?",
        "gratitude": f"Development sample (not AI): {len(recorded)} line(s) mention thanks or appreciation.",
        "achievements": f"Development sample (not AI): {len(recorded)} line(s) mention progress or accomplishments.",
        "themes": "Development sample (not AI): themes are the most frequent words, not real topics.",
    }[task]
    return {"recorded": recorded[:20], "generated": generated}


# ---------------------------------------------------------------------------
# Memory proposal & conversation starters
# ---------------------------------------------------------------------------
_CATS = [("celebration", r"birthday|party|celebrat|anniversar|wedding"), ("gift", r"\bgift|present|bought\b"),
         ("achievement", r"won|promot|graduat|passed|award"), ("favourite_activity", r"love[sd]? to|favourite|enjoy"),
         ("conversation", r"talked|said|told|call(ed)?|chat"), ("shared_experience", r"trip|went|visit|together|we ")]


def guess_category(text: str) -> str:
    for cat, pattern in _CATS:
        if re.search(pattern, text, re.I):
            return cat
    return "other"


def memory_proposal(ctx: dict) -> dict:
    text = ctx.get("excerpt") or ""
    first = (sentences(text) or [text])[0]
    title = first if len(first) <= 80 else first[:77].rsplit(" ", 1)[0] + "…"
    return {"title": title, "body": text.strip(), "category": guess_category(text)}


def starters(ctx: dict) -> dict:
    name = ctx.get("name") or "them"
    out = []
    for m in (ctx.get("memories") or [])[:3]:
        out.append({"text": f"Remember {m['title'].rstrip('.')}? I was thinking about that the other day.",
                    "memory_ids": [m["id"]]})
    for interest in (ctx.get("interests") or [])[:2]:
        out.append({"text": f"Have you been doing much {interest} lately, {name}?", "memory_ids": []})
    out.append({"text": f"How has your week been, {name}? Anything good happen?", "memory_ids": []})
    return {"starters": out[:5]}


# ---------------------------------------------------------------------------
# Muse
# ---------------------------------------------------------------------------
_OCCASIONS = ["birthday", "anniversary", "wedding", "graduation", "promotion", "farewell", "congratulations",
              "get_well", "condolence", "apology", "festival"]


def _parse_date(text: str, today: date) -> tuple[date, str]:
    t = text.lower()
    if m := re.search(r"\b(\d{4}-\d{2}-\d{2})\b", t):
        return date.fromisoformat(m.group(1)), m.group(0)
    if m := re.search(r"\bin (\d{1,3}) days?\b", t):
        return today + timedelta(days=int(m.group(1))), m.group(0)
    if "day after tomorrow" in t:
        return today + timedelta(days=2), "day after tomorrow"
    if "tomorrow" in t:
        return today + timedelta(days=1), "tomorrow"
    if "next week" in t:
        return today + timedelta(days=7), "next week"
    if "today" in t:
        return today, "today"
    return today + timedelta(days=1), ""


def _time(text: str) -> tuple[str, str]:
    if m := re.search(r"\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b", text, re.I):
        h, mi = int(m.group(1)), int(m.group(2) or 0)
        if (m.group(3) or "").lower() == "pm" and h < 12:
            h += 12
        if h < 24 and mi < 60:
            return f"{h:02d}:{mi:02d}", m.group(0)
    return "09:00", ""


def _person(text: str) -> str | None:
    m = re.search(r"\b(?:for|to|about|with|of)\s+([A-Z][\w'-]+(?:\s+[A-Z][\w'-]+)?)", text)
    if m:
        return m.group(1)
    m = re.search(r"\b(?:for|to|about|with|of)\s+([a-z][\w'-]+)\s*[?.!]?$", text.strip())
    return m.group(1) if m else None


def _results(ctx: dict, tool: str) -> list[dict]:
    return [r for r in ctx.get("tool_results") or [] if r["tool"] == tool]


def _first_contact(ctx: dict) -> dict | None:
    for r in _results(ctx, "search_contacts"):
        if r["result"].get("contacts"):
            return r["result"]["contacts"][0]
    return None


def _done(ctx: dict, tool: str) -> bool:
    return bool(_results(ctx, tool))


def _proposal_reply(ctx: dict) -> dict:
    lines = []
    for r in ctx.get("tool_results") or []:
        res = r["result"]
        if "proposal_id" in res:
            lines.append(f"• {res['summary']}")
        elif "error" in res:
            lines.append(f"• I couldn't set that up: {res['error']}")
    return {"reply": "I've set this up for your approval — nothing happens until you approve it below:\n"
                     + "\n".join(lines) if lines and any("proposal_id" in r["result"] for r in ctx["tool_results"])
                     else "\n".join(lines) or "Done."}


HELP = ("Development assistant (not AI). I understand a few patterns: “What birthdays are coming up?”, “Draft a "
        "birthday greeting for Asha”, “Remind me to call Mum tomorrow at 6pm”, “What do I know about Rohan?”, "
        "“Remember that Meera loves jasmine tea”, “What's scheduled?”, “Search my diary for beach”, “Gift ideas for Kabir”, “Make a birthday surprise for Meera”. With a real AI "
        "provider configured, Muse understands free-form requests.")


def muse(ctx: dict) -> dict:  # noqa: C901 — a flat list of patterns is clearest here
    text = ctx["message"].strip()
    low = text.lower()
    today = date.fromisoformat(ctx["today"])

    if low.startswith("remind me"):
        if ctx.get("tool_results"):
            return _proposal_reply(ctx)
        d, dphrase = _parse_date(text, today)
        t, tphrase = _time(text)
        title = re.sub(r"^remind me\s+(to\s+|about\s+)?", "", text, flags=re.I)
        for phrase in (dphrase, tphrase):
            if phrase:
                title = re.sub(re.escape(phrase), "", title, flags=re.I)
        title = re.sub(r"\s+(on|at)\s*$", "", title.strip(" .,")).strip() or "Reminder"
        return {"reply": "", "tool_calls": [{"name": "create_reminder",
                                             "args": {"title": title[:1].upper() + title[1:], "date": d.isoformat(),
                                                      "time": t}}]}

    if m := re.match(r"^remember (?:that )?(.+)$", text, re.I):
        fact = m.group(1).strip(" .")
        who = re.match(r"([A-Z][\w'-]+)", fact)
        if who and not _done(ctx, "search_contacts"):
            return {"reply": "", "tool_calls": [{"name": "search_contacts", "args": {"query": who.group(1)}}]}
        if not _done(ctx, "save_memory"):
            c = _first_contact(ctx)
            title = fact if len(fact) <= 80 else fact[:77] + "…"
            return {"reply": "", "tool_calls": [{"name": "save_memory", "args": {
                "contact_id": c["contact_id"] if c else None, "category": guess_category(fact),
                "title": title[:1].upper() + title[1:], "body": fact}}]}
        return _proposal_reply(ctx)

    if re.search(r"\b(surprise|website|surprise page)\b", low) and re.search(r"\b(make|create|build|start)\b", low):
        who = _person(text)
        if who and not _done(ctx, "search_contacts"):
            return {"reply": "", "tool_calls": [{"name": "search_contacts", "args": {"query": who}}]}
        if not _done(ctx, "create_surprise_page"):
            c = _first_contact(ctx)
            key = next((k for word, k in (("anniversary", "anniversary-classic"), ("invitation", "invitation"),
                                          ("invite", "invitation"), ("thank", "appreciation-classic"),
                                          ("graduat", "graduation-classic"), ("wedding", "wedding-classic"))
                        if word in low), "birthday-classic")
            args = {"template_key": key}
            if c:
                args["contact_id"] = c["contact_id"]
            elif who:
                args["recipient_name"] = who
            return {"reply": "", "tool_calls": [{"name": "create_surprise_page", "args": args}]}
        return _proposal_reply(ctx)

    if re.search(r"\bgifts?\b", low):
        who = _person(text)
        if who and not _done(ctx, "search_contacts"):
            return {"reply": "", "tool_calls": [{"name": "search_contacts", "args": {"query": who}}]}
        if not _done(ctx, "suggest_gifts"):
            c = _first_contact(ctx)
            occ = next((o for o in ("birthday", "anniversary", "wedding", "festival", "graduation") if o in low), None)
            args = {"occasion": occ} if occ else {}
            if c:
                args["contact_id"] = c["contact_id"]
            return {"reply": "", "tool_calls": [{"name": "suggest_gifts", "args": args}]}
        ideas = _results(ctx, "suggest_gifts")[0]["result"].get("ideas") or []
        if not ideas:
            return {"reply": "I couldn't find ideas for that."}
        return {"reply": "Some ideas from LLUVIA's list:\n" + "\n".join(f"• {i['title']} — {i['why']}" for i in ideas)
                         + "\nLLUVIA can't buy gifts; you can make a virtual gift in Gifts."}

    if re.search(r"\b(draft|write|compose)\b.*\b(greeting|message|wish|wishes|note)\b", low):
        who = _person(text)
        if who and not _done(ctx, "search_contacts"):
            return {"reply": "", "tool_calls": [{"name": "search_contacts", "args": {"query": who}}]}
        if not _done(ctx, "draft_greeting"):
            c = _first_contact(ctx)
            occ = next((o for o in _OCCASIONS if o.replace("_", " ") in low), "custom")
            args = {"occasion": occ, "tone": "heartfelt"}
            if c:
                args["contact_id"] = c["contact_id"]
            elif who:
                args["recipient_name"] = who
            return {"reply": "", "tool_calls": [{"name": "draft_greeting", "args": args}]}
        res = _results(ctx, "draft_greeting")[0]["result"]
        if "error" in res:
            return {"reply": f"I couldn't draft it: {res['error']}"}
        return {"reply": f"Here's a draft — it's saved in Wishes, nothing has been sent:\n\n{res['text']}"}

    if re.search(r"\b(birthdays?|anniversar\w*|upcoming|coming up|occasions?)\b", low):
        if not _done(ctx, "search_occasions"):
            days = 7 if "week" in low else 30
            return {"reply": "", "tool_calls": [{"name": "search_occasions", "args": {"days": days}}]}
        occ = _results(ctx, "search_occasions")[0]["result"].get("occasions") or []
        if not occ:
            return {"reply": "Nothing in the next few weeks."}
        lines = [f"• {o['title']} — {o['date']} ({'today' if o['days_until'] == 0 else str(o['days_until']) + ' days'})"
                 for o in occ[:8]]
        return {"reply": "Coming up:\n" + "\n".join(lines)}

    if re.search(r"\b(scheduled|reminders|deliveries|queue)\b", low) and not low.startswith("cancel"):
        if not _done(ctx, "list_scheduled"):
            return {"reply": "", "tool_calls": [{"name": "list_scheduled", "args": {}}]}
        jobs = _results(ctx, "list_scheduled")[0]["result"].get("scheduled") or []
        if not jobs:
            return {"reply": "Nothing is scheduled."}
        return {"reply": "Scheduled:\n" + "\n".join(f"• {j['title']} — {(j['next'] or '')[:16].replace('T', ' ')}"
                                                   for j in jobs[:10])}

    if low.startswith("cancel"):
        if not _done(ctx, "list_scheduled"):
            return {"reply": "", "tool_calls": [{"name": "list_scheduled", "args": {}}]}
        if not _done(ctx, "cancel_scheduled"):
            words = set(re.findall(r"\w{3,}", low)) - {"cancel", "the", "reminder", "schedule", "my"}
            jobs = [j for j in _results(ctx, "list_scheduled")[0]["result"].get("scheduled") or []
                    if not j["managed_by_occasion"] and words & set(re.findall(r"\w{3,}", j["title"].lower()))]
            if not jobs:
                return {"reply": "I couldn't find a matching schedule. You can cancel any schedule in Flow."}
            return {"reply": "", "tool_calls": [{"name": "cancel_scheduled", "args": {"job_id": jobs[0]["job_id"]}}]}
        return _proposal_reply(ctx)

    if re.search(r"\b(diary|journal)\b", low):
        q = re.sub(r".*\b(?:for|about)\s+", "", text) if re.search(r"\b(for|about)\b", low) else text
        if not _done(ctx, "search_journal"):
            return {"reply": "", "tool_calls": [{"name": "search_journal", "args": {"query": q[:200]}}]}
        res = _results(ctx, "search_journal")[0]["result"]
        if res.get("note") and not res.get("entries"):
            return {"reply": res["note"]}
        ents = res.get("entries") or []
        if not ents:
            return {"reply": "No authorised diary entries matched."}
        return {"reply": "From your diary:\n" + "\n".join(f"• {e['date']}: {e['excerpt']}" for e in ents)}

    if re.search(r"\b(know about|memories|remember about|tell me about)\b", low):
        who = _person(text)
        if who and not _done(ctx, "search_contacts"):
            return {"reply": "", "tool_calls": [{"name": "search_contacts", "args": {"query": who}}]}
        c = _first_contact(ctx)
        if not _done(ctx, "search_memories"):
            args = {"contact_id": c["contact_id"]} if c else {"query": text}
            return {"reply": "", "tool_calls": [{"name": "search_memories", "args": args}]}
        res = _results(ctx, "search_memories")[0]["result"]
        ms = res.get("memories") or []
        if not ms:
            return {"reply": res.get("note") or "I don't have any memories I'm allowed to use for that."}
        return {"reply": "Here's what you've saved:\n" + "\n".join(f"• {m['title']}" for m in ms)}

    if re.search(r"\b(time capsule|together|life replay)\b", low):
        return {"reply": "That part of LLUVIA isn't available yet. I can help with greetings, reminders, memories, "
                         "gift ideas, surprise pages and occasions."}
    return {"reply": HELP}


def gift_ideas(ctx: dict) -> dict:
    """Development stand-in for gift recommendations: LLUVIA's fixed catalogue matched to the allowed interests."""
    from app.services import gift_catalog
    ideas = gift_catalog.suggest(ctx.get("occasion"), ctx.get("budget"), list(ctx.get("interests") or []),
                                 {g.lower() for g in ctx.get("given") or []}, limit=5)
    return {"ideas": [{"title": i.title, "why": i.why, "price_band": i.band} for i in ideas]}


def replay(ctx: dict) -> dict:
    """Development stand-in for a Life Replay story: a fixed summary built from what was chosen (not AI)."""
    entries, mems = ctx.get("entries") or [], ctx.get("memories") or []
    titles = [e["title"] for e in entries if e.get("title")][:4]
    parts = [f"In {ctx.get('year')}, you chose {len(entries)} diary entr{'y' if len(entries) == 1 else 'ies'} and "
             f"{len(mems)} memor{'y' if len(mems) == 1 else 'ies'} to remember the year by."]
    if titles:
        parts.append("Among them: " + "; ".join(titles) + ".")
    if mems:
        parts.append("Memories you kept: " + "; ".join(m["title"] for m in mems[:4]) + ".")
    return {"narrative": "\n\n".join(parts)}


def recap(ctx: dict) -> dict:
    """Development stand-in for a relationship recap story (not AI)."""
    name, year = ctx.get("name") or "them", ctx.get("year")
    bits = [f"Your {year} with {name}:"]
    if ctx.get("greetings_written"):
        bits.append(f"you wrote {ctx['greetings_written']} greeting{'s' if ctx['greetings_written'] != 1 else ''}")
    if ctx.get("gifts_given"):
        bits.append(f"gave {ctx['gifts_given']} gift{'s' if ctx['gifts_given'] != 1 else ''}")
    if ctx.get("rituals_done"):
        bits.append(f"kept your ritual {ctx['rituals_done']} time{'s' if ctx['rituals_done'] != 1 else ''}")
    story = bits[0] + " " + (", ".join(bits[1:]) + "." if len(bits) > 1 else "nothing recorded yet.")
    mems = ctx.get("shared_memories") or []
    if mems:
        story += "\n\nMoments you saved: " + "; ".join(m["title"] for m in mems[:4]) + "."
    return {"story": story}
