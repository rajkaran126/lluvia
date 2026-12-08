import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { AttachmentCard, type AttachmentView } from "@/components/journal/Attachment";
import { type Block, type ListKind, type TextKind, blockKey, convert, edited, emptyBlock } from "@/lib/blocks";
import { theme } from "@/lib/theme";

type Kind = TextKind | ListKind | "tasks";
const KINDS: { kind: Kind; label: string; a11y: string }[] = [
  { kind: "paragraph", label: "¶", a11y: "Paragraph" },
  { kind: "heading1", label: "H1", a11y: "Large heading" },
  { kind: "heading2", label: "H2", a11y: "Heading" },
  { kind: "heading3", label: "H3", a11y: "Small heading" },
  { kind: "bullet", label: "•", a11y: "Bulleted list" },
  { kind: "numbered", label: "1.", a11y: "Numbered list" },
  { kind: "tasks", label: "☑", a11y: "Checklist" },
  { kind: "quote", label: "❝", a11y: "Quote" },
];

const textStyle = (k: TextKind) =>
  k === "heading1" ? styles.h1 : k === "heading2" ? styles.h2 : k === "heading3" ? styles.h3 : k === "quote" ? styles.quote : styles.p;

/**
 * Block editor for journal entries on the phone. Each block is edited on its own; blocks that aren't
 * touched keep their stored formatting exactly.
 */
export function BlockEditor({ blocks, onChange, placeholder, attachments, onRemoveAttachment, onAddPhoto, onTakePhoto, onRecord }: {
  blocks: Block[];
  onChange: (next: Block[]) => void;
  placeholder: string;
  attachments: Record<string, AttachmentView>;
  onRemoveAttachment: (id: string) => void;
  onAddPhoto: () => void;
  onTakePhoto: () => void;
  onRecord: () => void;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  const current = blocks.find((b) => b.key === focused);
  const replace = (key: string, next: Block | Block[]) =>
    onChange(blocks.flatMap((b) => (b.key === key ? (Array.isArray(next) ? next : [next]) : [b])));
  const removeBlock = (key: string) => {
    const next = blocks.filter((b) => b.key !== key);
    onChange(next.some((b) => b.kind !== "attachment" && b.kind !== "rule") ? next : [...next, emptyBlock()]);
  };
  const canConvert = current && ("text" in current ? current.kind !== "readonly" : ["bullet", "numbered", "tasks"].includes(current.kind));

  return (
    <View style={{ gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.toolbar} accessibilityLabel="Formatting">
        {KINDS.map((k) => (
          <Pressable key={k.kind} disabled={!canConvert} onPress={() => current && replace(current.key, convert(current, k.kind))}
            accessibilityRole="button" accessibilityLabel={`Make this a ${k.a11y.toLowerCase()}`}
            accessibilityState={{ disabled: !canConvert, selected: current?.kind === k.kind }}
            style={[styles.tool, current?.kind === k.kind && styles.toolOn, !canConvert && { opacity: 0.4 }]}>
            <Text style={styles.toolText}>{k.label}</Text>
          </Pressable>
        ))}
        <View style={styles.sep} />
        <Pressable onPress={() => {
          const i = current ? blocks.indexOf(current) + 1 : blocks.length;
          onChange([...blocks.slice(0, i), { key: blockKey(), kind: "rule" }, emptyBlock(), ...blocks.slice(i)]);
        }} accessibilityRole="button" accessibilityLabel="Add a divider" style={styles.tool}><Text style={styles.toolText}>—</Text></Pressable>
        <Pressable onPress={onAddPhoto} accessibilityRole="button" accessibilityLabel="Add photos from your library" style={styles.tool}>
          <Ionicons name="images-outline" size={20} color={theme.colors.deepBurgundy} />
        </Pressable>
        <Pressable onPress={onTakePhoto} accessibilityRole="button" accessibilityLabel="Take a photo" style={styles.tool}>
          <Ionicons name="camera-outline" size={20} color={theme.colors.deepBurgundy} />
        </Pressable>
        <Pressable onPress={onRecord} accessibilityRole="button" accessibilityLabel="Record a voice note" style={styles.tool}>
          <Ionicons name="mic-outline" size={20} color={theme.colors.deepBurgundy} />
        </Pressable>
      </ScrollView>
      {current && "formatted" in current && current.formatted && (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          This part has bold, italic or underline from the web. Editing its words here keeps the words but removes that formatting.
        </Text>
      )}

      {blocks.map((b, index) => {
        const first = index === 0 || blocks.slice(0, index).every((x) => x.kind === "attachment" || x.kind === "rule");
        switch (b.kind) {
          case "paragraph": case "heading1": case "heading2": case "heading3": case "quote":
            return (
              <View key={b.key} style={b.kind === "quote" ? styles.quoteBar : undefined}>
                <TextInput value={b.text} multiline scrollEnabled={false} onFocus={() => setFocused(b.key)}
                  onChangeText={(text) => replace(b.key, edited(b, { text }))}
                  onKeyPress={({ nativeEvent }) => {
                    if (nativeEvent.key === "Backspace" && !b.text && blocks.length > 1) removeBlock(b.key);
                  }}
                  placeholder={first ? placeholder : ""} placeholderTextColor="rgba(121,81,94,0.5)"
                  accessibilityLabel={b.kind === "paragraph" ? "Entry text" : KINDS.find((k) => k.kind === b.kind)!.a11y}
                  style={[styles.input, textStyle(b.kind)]} />
              </View>
            );
          case "bullet": case "numbered": case "tasks": {
            const items = b.kind === "tasks" ? b.items : b.items.map((text) => ({ text, checked: false }));
            const setItems = (next: { text: string; checked: boolean }[]) =>
              replace(b.key, b.kind === "tasks" ? edited(b, { items: next }) : edited(b, { items: next.map((i) => i.text) }));
            return (
              <View key={b.key} style={{ gap: 4 }}>
                {items.map((it, i) => (
                  <View key={i} style={styles.itemRow}>
                    {b.kind === "tasks" ? (
                      <Pressable onPress={() => setItems(items.map((x, j) => (j === i ? { ...x, checked: !x.checked } : x)))}
                        accessibilityRole="checkbox" accessibilityState={{ checked: it.checked }} accessibilityLabel={it.text || "Checklist item"}
                        hitSlop={8}>
                        <Ionicons name={it.checked ? "checkbox" : "square-outline"} size={22} color={theme.colors.metallicCrimson} />
                      </Pressable>
                    ) : (
                      <Text style={styles.bullet} importantForAccessibility="no">{b.kind === "bullet" ? "•" : `${i + 1}.`}</Text>
                    )}
                    <TextInput value={it.text} onFocus={() => setFocused(b.key)} blurOnSubmit={false} returnKeyType="next"
                      onChangeText={(text) => setItems(items.map((x, j) => (j === i ? { ...x, text } : x)))}
                      onSubmitEditing={() => setItems([...items.slice(0, i + 1), { text: "", checked: false }, ...items.slice(i + 1)])}
                      onKeyPress={({ nativeEvent }) => {
                        if (nativeEvent.key === "Backspace" && !it.text) {
                          const next = items.filter((_, j) => j !== i);
                          if (next.length) setItems(next); else replace(b.key, emptyBlock());
                        }
                      }}
                      accessibilityLabel={`${KINDS.find((k) => k.kind === b.kind)!.a11y} item ${i + 1}`}
                      style={[styles.input, styles.p, { flex: 1 }, b.kind === "tasks" && it.checked && styles.done]} />
                  </View>
                ))}
              </View>
            );
          }
          case "rule":
            return (
              <Pressable key={b.key} onLongPress={() => removeBlock(b.key)} accessibilityRole="button"
                accessibilityLabel="Divider. Long press to remove." style={{ paddingVertical: 10 }}>
                <View style={styles.rule} />
              </Pressable>
            );
          case "attachment":
            return <AttachmentCard key={b.key} view={attachments[b.id]} onRemove={() => { onRemoveAttachment(b.id); removeBlock(b.key); }} />;
          case "readonly":
            return (
              <View key={b.key} style={styles.readonly}>
                <Text style={styles.p}>{b.text}</Text>
                <Text style={styles.note}>This part has nested lists or quotes — edit it in the web app.</Text>
              </View>
            );
        }
      })}

      <Pressable onPress={() => onChange([...blocks, emptyBlock()])} accessibilityRole="button" accessibilityLabel="Add a paragraph"
        style={{ paddingVertical: 10 }}>
        <Text style={styles.add}>＋ Paragraph</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: { gap: 6, paddingVertical: 4, alignItems: "center" },
  tool: { minWidth: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "#fff",
    borderWidth: 1, borderColor: "rgba(121,81,94,0.15)", paddingHorizontal: 8 },
  toolOn: { backgroundColor: theme.colors.softBlush, borderColor: theme.colors.metallicCrimson },
  toolText: { fontFamily: theme.fonts.semibold, fontSize: 15, color: theme.colors.deepBurgundy },
  sep: { width: 1, height: 24, backgroundColor: "rgba(121,81,94,0.2)", marginHorizontal: 4 },
  input: { paddingVertical: 4, color: theme.colors.charcoal },
  p: { fontFamily: theme.fonts.body, fontSize: 17, lineHeight: 26, color: theme.colors.charcoal },
  h1: { fontFamily: theme.fonts.display, fontSize: 28, lineHeight: 34, color: theme.colors.deepBurgundy },
  h2: { fontFamily: theme.fonts.display, fontSize: 23, lineHeight: 30, color: theme.colors.deepBurgundy },
  h3: { fontFamily: theme.fonts.semibold, fontSize: 18, lineHeight: 26, color: theme.colors.deepBurgundy },
  quote: { fontFamily: theme.fonts.displayItalic, fontSize: 18, lineHeight: 27, color: theme.colors.deepBurgundy },
  quoteBar: { borderLeftWidth: 3, borderLeftColor: theme.colors.metallicRoseGold, paddingLeft: 12 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  bullet: { fontFamily: theme.fonts.medium, fontSize: 17, color: theme.colors.metallicCrimson, minWidth: 22 },
  done: { textDecorationLine: "line-through", color: theme.colors.mutedRose },
  rule: { height: 1, backgroundColor: "rgba(121,81,94,0.3)" },
  readonly: { borderRadius: 10, backgroundColor: "rgba(255,229,236,0.4)", padding: 10, gap: 4 },
  note: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: theme.colors.mutedRose },
  add: { fontFamily: theme.fonts.medium, fontSize: 15, color: theme.colors.metallicCrimson },
});
