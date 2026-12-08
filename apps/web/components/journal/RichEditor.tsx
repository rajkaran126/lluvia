"use client";

/**
 * The diary editor (spec §13.3). TipTap is configured to produce only the whitelisted document format the
 * API accepts: headings 1–3, bold, italic, underline, bullet/numbered/check lists, quotes, dividers and
 * attachment blocks. Links, code, inline images and pasted HTML formatting are not part of the schema, so
 * pasting from a web page keeps the words and drops everything else (pasted images are never uploaded).
 */
import { Node, mergeAttributes } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import {
  EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor, type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { createContext, useContext, useEffect, useState } from "react";
import type { JournalDoc } from "@lluvia/contracts";
import { formatDuration } from "@/lib/journal";

export interface AttachmentView {
  id: string;
  kind: "photo" | "audio";
  /** Displayable URL (signed URL, or a local object URL for files not yet uploaded / decrypted). */
  src: string | null;
  thumb?: string | null;
  state: "uploaded" | "pending" | "failed" | "locked" | "missing";
  error?: string;
  durationMs?: number | null;
  transcript?: string | null;
  width?: number | null;
  height?: number | null;
}

interface AttachmentsApi {
  get: (id: string) => AttachmentView | undefined;
  remove: (id: string) => void;
  setTranscript?: (id: string, text: string) => void;
  editable: boolean;
}

export const AttachmentsContext = createContext<AttachmentsApi>({ get: () => undefined, remove: () => {}, editable: false });

export function AttachmentCard({ view, onRemove, onTranscript, editable }: {
  view: AttachmentView | undefined;
  onRemove?: () => void;
  onTranscript?: (text: string) => void;
  editable: boolean;
}) {
  const [draft, setDraft] = useState(view?.transcript ?? "");
  useEffect(() => setDraft(view?.transcript ?? ""), [view?.transcript]);
  if (!view) {
    return <p className="rounded-lg bg-soft-blush/50 px-4 py-3 text-sm text-muted-rose">Attachment loading…</p>;
  }
  const status = view.state === "pending" ? "Saved on this device · uploads when online"
    : view.state === "failed" ? `Upload failed: ${view.error ?? "try again"}`
    : view.state === "locked" ? "Unlock your Vault to view" : view.state === "missing" ? "File unavailable" : null;
  return (
    <figure className="group relative my-3 overflow-hidden rounded-xl border border-muted-rose/15 bg-white">
      {view.kind === "photo" ? (
        view.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={view.src} alt="Photo in this entry" loading="lazy"
            className="max-h-[480px] w-full bg-soft-blush/40 object-contain" />
        ) : (
          <div className="flex h-40 items-center justify-center bg-soft-blush/40 text-sm text-muted-rose">{status}</div>
        )
      ) : (
        <div className="space-y-2 p-4">
          <p className="text-sm font-medium text-deep-burgundy">
            Voice note{view.durationMs ? ` · ${formatDuration(view.durationMs)}` : ""}
          </p>
          {view.src ? <audio controls preload="metadata" src={view.src} className="w-full" aria-label="Voice note" /> : null}
          {editable && onTranscript ? (
            <div>
              <label className="text-xs font-medium text-muted-rose" htmlFor={`t-${view.id}`}>
                Transcript (typed by you — optional)
              </label>
              <textarea id={`t-${view.id}`} rows={2} maxLength={20000} value={draft}
                onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== (view.transcript ?? "") && onTranscript(draft)}
                className="input-sm mt-1 w-full" placeholder="Write down what you said, if you like." />
            </div>
          ) : view.transcript ? <p className="text-sm italic text-charcoal/80">{view.transcript}</p> : null}
        </div>
      )}
      {(status && view.src) || (status && view.kind === "audio") ? (
        <figcaption className={`px-4 py-2 text-xs ${view.state === "failed" ? "text-[#A30E19]" : "text-muted-rose"}`}>{status}</figcaption>
      ) : null}
      {editable && onRemove && (
        <button type="button" onClick={onRemove}
          className="absolute right-2 top-2 rounded-full bg-white/90 px-3 py-1 text-xs font-medium text-[#A30E19] shadow-soft focus:opacity-100 group-hover:opacity-100 sm:opacity-0">
          Remove
        </button>
      )}
    </figure>
  );
}

function AttachmentNodeView({ node, deleteNode }: NodeViewProps) {
  const ctx = useContext(AttachmentsContext);
  const id = node.attrs.id as string;
  return (
    <NodeViewWrapper data-attachment={id} contentEditable={false}>
      <AttachmentCard view={ctx.get(id)} editable={ctx.editable}
        onRemove={() => { deleteNode(); ctx.remove(id); }}
        onTranscript={ctx.setTranscript ? (t) => ctx.setTranscript!(id, t) : undefined} />
    </NodeViewWrapper>
  );
}

const AttachmentBlock = Node.create({
  name: "attachment",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { id: { default: null } };
  },
  // Only LLUVIA's own copy/paste produces this tag; arbitrary HTML can't create attachments.
  parseHTML() {
    return [{ tag: "lluvia-attachment[data-id]", getAttrs: (el) => ({ id: (el as HTMLElement).dataset.id }) }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["lluvia-attachment", mergeAttributes({ "data-id": HTMLAttributes.id })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(AttachmentNodeView);
  },
});

function ToolButton({ label, shortcut, active, disabled, onClick, children }: {
  label: string; shortcut?: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onClick} disabled={disabled}
      aria-label={label} aria-pressed={active} title={shortcut ? `${label} (${shortcut})` : label}
      className={`flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm transition disabled:opacity-40 ${
        active ? "bg-soft-blush text-metallic-crimson" : "text-deep-burgundy hover:bg-soft-blush/60"}`}>
      {children}
    </button>
  );
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function Toolbar({ editor, onAddPhoto, onRecord, extra }: {
  editor: Editor; onAddPhoto?: () => void; onRecord?: () => void; extra?: React.ReactNode;
}) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      h1: e.isActive("heading", { level: 1 }), h2: e.isActive("heading", { level: 2 }), h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), task: e.isActive("taskList"),
      quote: e.isActive("blockquote"), canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  });
  const mod = isMac() ? "⌘" : "Ctrl";
  const chain = () => editor.chain().focus();
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      <ToolButton label="Heading 1" shortcut={`${mod}+Alt+1`} active={s.h1} onClick={() => chain().toggleHeading({ level: 1 }).run()}>H1</ToolButton>
      <ToolButton label="Heading 2" shortcut={`${mod}+Alt+2`} active={s.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>H2</ToolButton>
      <ToolButton label="Heading 3" shortcut={`${mod}+Alt+3`} active={s.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>H3</ToolButton>
      <span className="mx-1 h-5 w-px bg-muted-rose/20" aria-hidden />
      <ToolButton label="Bold" shortcut={`${mod}+B`} active={s.bold} onClick={() => chain().toggleBold().run()}><b>B</b></ToolButton>
      <ToolButton label="Italic" shortcut={`${mod}+I`} active={s.italic} onClick={() => chain().toggleItalic().run()}><i>I</i></ToolButton>
      <ToolButton label="Underline" shortcut={`${mod}+U`} active={s.underline} onClick={() => chain().toggleUnderline().run()}><u>U</u></ToolButton>
      <span className="mx-1 h-5 w-px bg-muted-rose/20" aria-hidden />
      <ToolButton label="Bulleted list" shortcut={`${mod}+Shift+8`} active={s.bullet} onClick={() => chain().toggleBulletList().run()}>•≡</ToolButton>
      <ToolButton label="Numbered list" shortcut={`${mod}+Shift+7`} active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>1≡</ToolButton>
      <ToolButton label="Checklist" shortcut={`${mod}+Shift+9`} active={s.task} onClick={() => chain().toggleTaskList().run()}>☑</ToolButton>
      <ToolButton label="Quote" shortcut={`${mod}+Shift+B`} active={s.quote} onClick={() => chain().toggleBlockquote().run()}>❝</ToolButton>
      <ToolButton label="Divider" onClick={() => chain().setHorizontalRule().run()}>―</ToolButton>
      {(onAddPhoto || onRecord) && <span className="mx-1 h-5 w-px bg-muted-rose/20" aria-hidden />}
      {onAddPhoto && <ToolButton label="Add photo" onClick={onAddPhoto}>📷</ToolButton>}
      {onRecord && <ToolButton label="Record a voice note" onClick={onRecord}>🎙</ToolButton>}
      <span className="mx-1 h-5 w-px bg-muted-rose/20" aria-hidden />
      <ToolButton label="Undo" shortcut={`${mod}+Z`} disabled={!s.canUndo} onClick={() => chain().undo().run()}>↶</ToolButton>
      <ToolButton label="Redo" shortcut={`${mod}+Shift+Z`} disabled={!s.canRedo} onClick={() => chain().redo().run()}>↷</ToolButton>
      {extra}
    </div>
  );
}

export function RichEditor({ initial, onChange, editable = true, placeholder, attachments, onAddPhoto, onRecord,
  onReady, toolbarExtra, label }: {
  initial: JournalDoc | null;
  onChange: (doc: JournalDoc) => void;
  editable?: boolean;
  placeholder?: string;
  attachments: AttachmentsApi;
  onAddPhoto?: () => void;
  onRecord?: () => void;
  onReady?: (editor: Editor) => void;
  toolbarExtra?: React.ReactNode;
  label: string;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        code: false, codeBlock: false, strike: false, link: false,
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: placeholder ?? "Start writing…" }),
      AttachmentBlock,
    ],
    content: initial ?? undefined,
    editorProps: {
      attributes: { class: "lluvia-prose min-h-[40vh] focus:outline-none", "aria-label": label, role: "textbox",
        "aria-multiline": "true" },
    },
    onUpdate: ({ editor: e }) => onChange(e.getJSON() as JournalDoc),
    onFocus: ({ editor: e }) => { focusedOnce.add(e); },
  });

  useEffect(() => { if (editor) onReady?.(editor); }, [editor, onReady]);
  // `false`: changing editability isn't an edit (TipTap would otherwise emit an update and trigger a save).
  useEffect(() => { if (editor && editor.isEditable !== editable) editor.setEditable(editable, false); }, [editor, editable]);

  if (!editor) return <div className="min-h-[40vh] animate-pulse rounded-lg bg-soft-blush/30" />;
  return (
    <AttachmentsContext.Provider value={attachments}>
      {editable && (
        <div className="sticky top-16 z-10 -mx-2 mb-4 border-b border-muted-rose/10 bg-white px-2 py-1.5">
          <Toolbar editor={editor} onAddPhoto={onAddPhoto} onRecord={onRecord} extra={toolbarExtra} />
        </div>
      )}
      <EditorContent editor={editor} />
    </AttachmentsContext.Provider>
  );
}

/** Editors the person has written in: their last cursor position is where new files go. */
const focusedOnce = new WeakSet<Editor>();

export function insertAttachment(editor: Editor, id: string) {
  // At the cursor if the person has been writing; otherwise after everything already written.
  editor.chain().focus(focusedOnce.has(editor) ? undefined : "end").insertContent([{ type: "attachment", attrs: { id } }, { type: "paragraph" }]).run();
}
