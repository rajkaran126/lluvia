/**
 * The phone's block editor model for journal documents (spec §13: structured, never HTML).
 *
 * A document is edited as a list of top-level blocks. Blocks the person doesn't touch are written back
 * exactly as they were, so formatting added on the web survives. Editing a block's words on the phone
 * rewrites that block as plain text: its bold/italic/underline is not kept (the editor says so first).
 * Blocks the phone can't edit faithfully (lists with nested content, mixed quotes) are shown read-only.
 */
import type { BlockNode, InlineNode, JournalDoc } from "@lluvia/contracts";

export type TextKind = "paragraph" | "heading1" | "heading2" | "heading3" | "quote";
export type ListKind = "bullet" | "numbered";

export type Block =
  | { key: string; kind: TextKind; text: string; formatted: boolean; original?: BlockNode }
  | { key: string; kind: ListKind; items: string[]; formatted: boolean; original?: BlockNode }
  | { key: string; kind: "tasks"; items: { text: string; checked: boolean }[]; formatted: boolean; original?: BlockNode }
  | { key: string; kind: "rule"; original?: BlockNode }
  | { key: string; kind: "attachment"; id: string; original?: BlockNode }
  | { key: string; kind: "readonly"; text: string; original: BlockNode };

let counter = 0;
export const blockKey = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`;

function inlineText(nodes?: InlineNode[]): { text: string; formatted: boolean } {
  let formatted = false;
  const text = (nodes ?? []).map((n) => {
    if (n.type === "hardBreak") return "\n";
    if (n.marks?.length) formatted = true;
    return n.text;
  }).join("");
  return { text, formatted };
}

function toInline(text: string): InlineNode[] | undefined {
  if (!text) return undefined;
  const out: InlineNode[] = [];
  text.split("\n").forEach((line, i) => {
    if (i > 0) out.push({ type: "hardBreak" });
    if (line) out.push({ type: "text", text: line });
  });
  return out.length ? out : undefined;
}

/** Plain text of any block (for read-only display and search). */
function anyText(node: BlockNode): string {
  if (node.type === "paragraph" || node.type === "heading") return inlineText(node.content).text;
  if (node.type === "horizontalRule" || node.type === "attachment") return "";
  return (node.content as { content?: BlockNode[] }[] | BlockNode[]).map((c) => {
    const child = c as { type: string; content?: BlockNode[] };
    if (child.type === "listItem" || child.type === "taskItem") return (child.content ?? []).map(anyText).join("\n");
    return anyText(child as BlockNode);
  }).join("\n");
}

/** A list item the phone can edit: exactly one paragraph. */
function simpleItem(item: { content: BlockNode[] }): { text: string; formatted: boolean } | null {
  if (item.content.length !== 1 || item.content[0].type !== "paragraph") return null;
  return inlineText(item.content[0].content);
}

export function docToBlocks(doc: JournalDoc | null | undefined): Block[] {
  const blocks: Block[] = [];
  for (const node of doc?.content ?? []) {
    const key = blockKey();
    switch (node.type) {
      case "paragraph": {
        const t = inlineText(node.content);
        blocks.push({ key, kind: "paragraph", ...t, original: node });
        break;
      }
      case "heading": {
        const t = inlineText(node.content);
        blocks.push({ key, kind: `heading${node.attrs.level}` as TextKind, ...t, original: node });
        break;
      }
      case "blockquote": {
        if (node.content.every((c) => c.type === "paragraph")) {
          const parts = node.content.map((c) => inlineText((c as { content?: InlineNode[] }).content));
          blocks.push({ key, kind: "quote", text: parts.map((p) => p.text).join("\n"), formatted: parts.some((p) => p.formatted), original: node });
        } else blocks.push({ key, kind: "readonly", text: anyText(node), original: node });
        break;
      }
      case "bulletList":
      case "orderedList": {
        const items = node.content.map(simpleItem);
        if (items.every(Boolean)) {
          blocks.push({ key, kind: node.type === "bulletList" ? "bullet" : "numbered", items: items.map((i) => i!.text),
            formatted: items.some((i) => i!.formatted), original: node });
        } else blocks.push({ key, kind: "readonly", text: anyText(node), original: node });
        break;
      }
      case "taskList": {
        const items = node.content.map((i) => ({ s: simpleItem(i), checked: i.attrs.checked }));
        if (items.every((i) => i.s)) {
          blocks.push({ key, kind: "tasks", items: items.map((i) => ({ text: i.s!.text, checked: i.checked })),
            formatted: items.some((i) => i.s!.formatted), original: node });
        } else blocks.push({ key, kind: "readonly", text: anyText(node), original: node });
        break;
      }
      case "horizontalRule":
        blocks.push({ key, kind: "rule", original: node });
        break;
      case "attachment":
        blocks.push({ key, kind: "attachment", id: node.attrs.id, original: node });
        break;
    }
  }
  if (!blocks.some((b) => b.kind !== "attachment" && b.kind !== "rule")) blocks.push(emptyBlock());
  return blocks;
}

export const emptyBlock = (kind: TextKind = "paragraph"): Block => ({ key: blockKey(), kind, text: "", formatted: false });

function blockToNode(b: Block): BlockNode | null {
  if (b.original) return b.original;  // untouched: exactly as stored
  switch (b.kind) {
    case "paragraph":
      return { type: "paragraph", content: toInline(b.text) };
    case "heading1": case "heading2": case "heading3":
      return { type: "heading", attrs: { level: Number(b.kind.slice(-1)) as 1 | 2 | 3 }, content: toInline(b.text) };
    case "quote":
      return { type: "blockquote", content: [{ type: "paragraph", content: toInline(b.text) }] };
    case "bullet": case "numbered": {
      const content = b.items.map((t) => ({ type: "listItem" as const, content: [{ type: "paragraph" as const, content: toInline(t) }] }));
      if (!content.length) return null;
      return b.kind === "bullet" ? { type: "bulletList", content } : { type: "orderedList", content };
    }
    case "tasks": {
      if (!b.items.length) return null;
      return { type: "taskList", content: b.items.map((i) => ({ type: "taskItem" as const, attrs: { checked: i.checked },
        content: [{ type: "paragraph" as const, content: toInline(i.text) }] })) };
    }
    case "rule":
      return { type: "horizontalRule" };
    case "attachment":
      return { type: "attachment", attrs: { id: b.id } };
    case "readonly":
      return b.original;
  }
}

export function blocksToDoc(blocks: Block[]): JournalDoc {
  const content = blocks.map(blockToNode).filter((n): n is BlockNode => n !== null);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** Apply an edit: the block loses its stored original (and with it any inline formatting). */
export function edited<B extends Block>(b: B, patch: Partial<B>): B {
  return { ...b, ...patch, original: undefined, formatted: false } as B;
}

export function blocksText(blocks: Block[]): string {
  return blocks.map((b) => {
    if ("text" in b) return b.text;
    if (b.kind === "bullet" || b.kind === "numbered") return b.items.join("\n");
    if (b.kind === "tasks") return b.items.map((i) => i.text).join("\n");
    return "";
  }).filter(Boolean).join("\n");
}

/** Convert a text block to another text kind or a list, keeping its words. */
export function convert(b: Block, to: TextKind | ListKind | "tasks"): Block {
  const text = "text" in b ? b.text : b.kind === "bullet" || b.kind === "numbered" ? b.items.join("\n")
    : b.kind === "tasks" ? b.items.map((i) => i.text).join("\n") : "";
  if (to === "bullet" || to === "numbered") return { key: b.key, kind: to, items: text ? text.split("\n") : [""], formatted: false };
  if (to === "tasks") return { key: b.key, kind: "tasks", items: (text ? text.split("\n") : [""]).map((t) => ({ text: t, checked: false })), formatted: false };
  return { key: b.key, kind: to, text, formatted: false };
}
