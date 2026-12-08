"""
The diary's storage format (spec §13.4): a small, structured document tree — never HTML.

It is the ProseMirror/TipTap JSON shape restricted to a whitelist, so the web editor (TipTap)
and the mobile block editor can both read and write it, and exports can render it to Markdown.

    doc        -> block*
    block      -> paragraph | heading(level 1-3) | bulletList | orderedList | taskList
                  | blockquote | horizontalRule | attachment(id)
    paragraph  -> inline*           heading -> inline*
    bulletList / orderedList -> listItem+        taskList -> taskItem(checked)+
    listItem / taskItem / blockquote -> block+   (any of the blocks above, nested)
    inline     -> text(marks: bold | italic | underline) | hardBreak

Anything else is rejected rather than silently dropped, so a client bug can't lose writing.
"""

from __future__ import annotations

import re
import uuid
from typing import Any

from app.core.errors import ApiError

MAX_TEXT_CHARS = 200_000      # roughly a 35,000-word entry
MAX_NODES = 20_000
MAX_DEPTH = 12
MARKS = {"bold", "italic", "underline"}
LIST_TYPES = {"bulletList", "orderedList", "taskList"}
BLOCK_TYPES = {"paragraph", "heading", "blockquote", "horizontalRule", "attachment"} | LIST_TYPES
ITEM_CHILDREN = BLOCK_TYPES
QUOTE_CHILDREN = BLOCK_TYPES

_WORD_RE = re.compile(r"[\w'’-]+", re.UNICODE)


def _fail(msg: str) -> ApiError:
    return ApiError(422, "invalid_document", f"The entry couldn't be saved: {msg}")


class _Walker:
    def __init__(self) -> None:
        self.nodes = 0
        self.chars = 0
        self.attachment_ids: list[str] = []

    def _count(self, depth: int) -> None:
        self.nodes += 1
        if self.nodes > MAX_NODES:
            raise _fail("it has too many blocks.")
        if depth > MAX_DEPTH:
            raise _fail("lists are nested too deeply.")

    def inline(self, node: Any, depth: int) -> dict:
        self._count(depth)
        if not isinstance(node, dict):
            raise _fail("unexpected content.")
        t = node.get("type")
        if t == "hardBreak":
            return {"type": "hardBreak"}
        if t != "text":
            raise _fail(f"'{t}' isn't supported inside a paragraph.")
        text = node.get("text")
        if not isinstance(text, str) or not text:
            raise _fail("empty text node.")
        self.chars += len(text)
        if self.chars > MAX_TEXT_CHARS:
            raise _fail("it is longer than the 200,000-character limit. Split it into two entries.")
        out: dict[str, Any] = {"type": "text", "text": text}
        marks = node.get("marks") or []
        if not isinstance(marks, list):
            raise _fail("bad formatting.")
        clean = []
        for m in marks:
            mt = m.get("type") if isinstance(m, dict) else None
            if mt not in MARKS:
                raise _fail(f"formatting '{mt}' isn't supported.")
            if mt not in clean:
                clean.append(mt)
        if clean:
            out["marks"] = [{"type": m} for m in sorted(clean)]
        return out

    def inlines(self, node: dict, depth: int) -> list[dict]:
        content = node.get("content") or []
        if not isinstance(content, list):
            raise _fail("unexpected content.")
        return [self.inline(c, depth + 1) for c in content]

    def block(self, node: Any, depth: int, allowed: set[str]) -> dict:
        self._count(depth)
        if not isinstance(node, dict):
            raise _fail("unexpected content.")
        t = node.get("type")
        if t not in allowed:
            raise _fail(f"'{t}' isn't allowed here.")
        if t == "paragraph":
            out: dict[str, Any] = {"type": t}
            kids = self.inlines(node, depth)
            if kids:
                out["content"] = kids
            return out
        if t == "heading":
            level = (node.get("attrs") or {}).get("level")
            if level not in (1, 2, 3):
                raise _fail("headings can be level 1, 2 or 3.")
            out = {"type": t, "attrs": {"level": level}}
            kids = self.inlines(node, depth)
            if kids:
                out["content"] = kids
            return out
        if t == "horizontalRule":
            return {"type": t}
        if t == "attachment":
            raw = (node.get("attrs") or {}).get("id")
            try:
                att_id = str(uuid.UUID(str(raw)))
            except ValueError:
                raise _fail("an attachment reference is malformed.") from None
            self.attachment_ids.append(att_id)
            return {"type": t, "attrs": {"id": att_id}}
        if t == "blockquote":
            return {"type": t, "content": self.children(node, depth, QUOTE_CHILDREN, min_items=1)}
        item = "taskItem" if t == "taskList" else "listItem"
        items = node.get("content") or []
        if not isinstance(items, list) or not items:
            raise _fail("a list has no items.")
        out_items = []
        for it in items:
            self._count(depth + 1)
            if not isinstance(it, dict) or it.get("type") != item:
                raise _fail("a list contains something other than list items.")
            o: dict[str, Any] = {"type": item, "content": self.children(it, depth + 1, ITEM_CHILDREN, min_items=1)}
            if item == "taskItem":
                o["attrs"] = {"checked": bool((it.get("attrs") or {}).get("checked"))}
            out_items.append(o)
        out = {"type": t, "content": out_items}
        if t == "orderedList":
            start = (node.get("attrs") or {}).get("start", 1)
            if isinstance(start, int) and 1 <= start <= 100_000 and start != 1:
                out["attrs"] = {"start": start}
        return out

    def children(self, node: dict, depth: int, allowed: set[str], min_items: int = 0) -> list[dict]:
        content = node.get("content") or []
        if not isinstance(content, list) or len(content) < min_items:
            raise _fail("a block is empty.")
        return [self.block(c, depth + 1, allowed) for c in content]


def normalise(doc: Any) -> tuple[dict, list[str]]:
    """Validate and canonicalise a document. Returns (doc, referenced attachment ids)."""
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        raise _fail("it isn't a diary document.")
    w = _Walker()
    content = w.children(doc, 0, BLOCK_TYPES)
    return {"type": "doc", "content": content}, w.attachment_ids


def _inline_text(nodes: list[dict]) -> str:
    return "".join(n["text"] if n["type"] == "text" else "\n" for n in nodes)


def _block_lines(node: dict) -> list[str]:
    t = node["type"]
    if t in ("paragraph", "heading"):
        return [_inline_text(node.get("content", []))]
    if t in LIST_TYPES:
        lines: list[str] = []
        for it in node["content"]:
            for child in it["content"]:
                lines.extend(_block_lines(child))
        return lines
    if t == "blockquote":
        return [line for child in node["content"] for line in _block_lines(child)]
    return []


def plain_text(doc: dict | None) -> str:
    if not doc:
        return ""
    lines = [line for block in doc.get("content", []) for line in _block_lines(block)]
    return "\n".join(lines).strip()


def word_count(text: str) -> int:
    return len(_WORD_RE.findall(text))


def from_plain_text(text: str) -> dict:
    """A document with one paragraph per line (used by the dev seed and imports)."""
    paras = []
    for line in text.split("\n"):
        paras.append({"type": "paragraph", "content": [{"type": "text", "text": line}]} if line else
                     {"type": "paragraph"})
    return {"type": "doc", "content": paras}


# ---------------------------------------------------------------------------
# Markdown, for exports
# ---------------------------------------------------------------------------
def _md_escape(text: str) -> str:
    return re.sub(r"([\\`*_\[\]#<>|])", r"\\\1", text)


def _md_inline(nodes: list[dict]) -> str:
    out = []
    for n in nodes:
        if n["type"] == "hardBreak":
            out.append("  \n")
            continue
        text = _md_escape(n["text"])
        marks = {m["type"] for m in n.get("marks", [])}
        if "bold" in marks:
            text = f"**{text}**"
        if "italic" in marks:
            text = f"*{text}*"
        if "underline" in marks:
            text = f"<u>{text}</u>"
        out.append(text)
    return "".join(out)


def _md_block(node: dict, indent: str, attachment_names: dict[str, str]) -> list[str]:
    t = node["type"]
    if t == "paragraph":
        return [indent + _md_inline(node.get("content", []))]
    if t == "heading":
        return [indent + "#" * node["attrs"]["level"] + " " + _md_inline(node.get("content", []))]
    if t == "horizontalRule":
        return [indent + "---"]
    if t == "attachment":
        name = attachment_names.get(node["attrs"]["id"])
        return [indent + (f"![attachment]({name})" if name else "[attachment not included]")]
    if t == "blockquote":
        inner: list[str] = []
        for child in node["content"]:
            inner.extend(_md_block(child, "", attachment_names))
        return [indent + "> " + line for line in inner]
    lines: list[str] = []
    start = (node.get("attrs") or {}).get("start", 1)
    for i, it in enumerate(node["content"]):
        if t == "bulletList":
            bullet = "- "
        elif t == "orderedList":
            bullet = f"{start + i}. "
        else:
            bullet = "- [x] " if it["attrs"]["checked"] else "- [ ] "
        for j, child in enumerate(it["content"]):
            child_lines = _md_block(child, "", attachment_names)
            for k, line in enumerate(child_lines):
                prefix = bullet if j == 0 and k == 0 else " " * len(bullet)
                lines.append(indent + prefix + line)
    return lines


def to_markdown(doc: dict | None, attachment_names: dict[str, str] | None = None) -> str:
    if not doc:
        return ""
    blocks = ["\n".join(_md_block(b, "", attachment_names or {})) for b in doc.get("content", [])]
    return "\n\n".join(blocks).strip() + "\n"
