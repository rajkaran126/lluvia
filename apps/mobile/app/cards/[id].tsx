import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";
import { isVersionConflict } from "@lluvia/api-client";
import type { Card, CardDoc, CardElement, CardShapeElement, CardTextElement } from "@lluvia/contracts";
import { CARD_GRADIENTS, CARD_LIMITS, CARD_STICKERS } from "@lluvia/contracts";
import { CardCanvas } from "@/components/cards/CardCanvas";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import {
  GRADIENT_LABELS, SWATCHES, elementLabel, isGradientPaint, newElementId, shapeElement, stickerElement, textElement, tidy,
} from "@/lib/cardDoc";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, keys, useCard } from "@/lib/queries";
import { theme } from "@/lib/theme";

type Save = "saved" | "pending" | "saving" | "error";
type Panel = "add" | "background" | "layers";

function Tool({ icon, label, onPress, disabled }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.tool, (pressed || disabled) && { opacity: disabled ? 0.4 : 0.7 }]}>
      <Ionicons name={icon} size={20} color={theme.colors.deepBurgundy} />
      <Text style={styles.toolText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Swatches({ value, onPick, gradients = true, label }: { value: string | null | undefined; onPick: (p: string) => void; gradients?: boolean; label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {SWATCHES.map((c) => (
          <Pressable key={c} onPress={() => onPick(c)} accessibilityRole="button" accessibilityLabel={`Colour ${c}`} accessibilityState={{ selected: value === c }}
            style={[styles.swatch, { backgroundColor: c }, value === c && styles.swatchOn]} />
        ))}
        {gradients && CARD_GRADIENTS.map((g) => (
          <Chip key={g} label={GRADIENT_LABELS[g]} selected={value === `gradient:${g}`} onPress={() => onPick(`gradient:${g}`)} />
        ))}
      </ScrollView>
    </View>
  );
}

export default function CardEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const card = useCard(id);
  const { width: screenW, height: screenH } = useWindowDimensions();
  const latest = useRef<Card | null>(null);
  const pendingDoc = useRef<CardDoc | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canvasRef = useRef<React.ComponentRef<typeof View>>(null);
  const [doc, setDoc] = useState<CardDoc | null>(null);
  const [assets, setAssets] = useState<Record<string, string>>({});
  const [past, setPast] = useState<CardDoc[]>([]);
  const [future, setFuture] = useState<CardDoc[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("add");
  const [save, setSave] = useState<Save>("saved");
  const [title, setTitle] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (card.data && !latest.current) {
      latest.current = card.data;
      setDoc(card.data.doc);
      setAssets(card.data.assets);
      setTitle(card.data.title);
    }
  }, [card.data]);

  const persist = useCallback(async () => {
    const cur = latest.current, next = pendingDoc.current;
    if (!cur || !next) return;
    pendingDoc.current = null;
    setSave("saving");
    try {
      const out = await api.cards.update(cur.id, { version: cur.version, doc: tidy(next) });
      latest.current = { ...out, assets: { ...cur.assets, ...out.assets } };
      qc.setQueryData(keys.card(cur.id), latest.current);
      setSave(pendingDoc.current ? "pending" : "saved");
    } catch (err) {
      if (isVersionConflict(err)) {
        const fresh = err.details.current as Card;
        latest.current = fresh;
        qc.setQueryData(keys.card(cur.id), fresh);
        setDoc(fresh.doc); setAssets((a) => ({ ...a, ...fresh.assets })); setPast([]); setFuture([]); setSelected(null);
        setNotice("This card was changed on another device, so we loaded the latest version.");
        setSave("saved");
      } else {
        pendingDoc.current = pendingDoc.current ?? next;
        setSave("error");
      }
    }
  }, [qc]);

  const schedule = useCallback((next: CardDoc) => {
    pendingDoc.current = next;
    setSave("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 1200);
  }, [persist]);
  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await persist();
  }, [persist]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); void persist(); }, [persist]);

  const commit = (next: CardDoc) => {
    if (!doc) return;
    setPast((p) => [...p.slice(-99), doc]);
    setFuture([]);
    setDoc(next);
    schedule(next);
  };
  const undo = () => {
    if (!doc || past.length === 0) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1)); setFuture([doc, ...future]); setDoc(prev); schedule(prev);
  };
  const redo = () => {
    if (!doc || future.length === 0) return;
    const [next, ...rest] = future;
    setPast([...past, doc]); setFuture(rest); setDoc(next); schedule(next);
  };

  const el = doc?.elements.find((e) => e.id === selected) ?? null;
  const update = (patch: Partial<CardElement>) => {
    if (!doc || !el) return;
    commit({ ...doc, elements: doc.elements.map((e) => (e.id === el.id ? ({ ...e, ...patch } as CardElement) : e)) });
  };
  const add = (e: CardElement) => {
    if (!doc) return;
    if (doc.elements.length >= CARD_LIMITS.maxElements) { setNotice(`A card can hold up to ${CARD_LIMITS.maxElements} items.`); return; }
    commit({ ...doc, elements: [...doc.elements, e] });
    setSelected(e.id);
  };
  const move = (elId: string, dx: number, dy: number) => {
    if (!doc) return;
    commit({ ...doc, elements: doc.elements.map((e) => (e.id === elId && !e.locked ? { ...e, x: e.x + dx, y: e.y + dy } : e)) });
  };
  const resize = (f: number) => {
    if (!el || el.locked) return;
    const w = Math.max(20, el.width * f), h = Math.max(el.type === "shape" && el.shape === "line" ? el.height : 20, el.type === "shape" && el.shape === "line" ? el.height : el.height * f);
    const patch: Partial<CardElement> = { width: w, height: h, x: el.x - (w - el.width) / 2, y: el.y - (h - el.height) / 2 };
    if (el.type === "text") (patch as Partial<CardTextElement>).size = Math.max(8, Math.min(400, Math.round((el.size ?? 48) * f)));
    update(patch);
  };
  const reorder = (dir: 1 | -1) => {
    if (!doc || !el) return;
    const i = doc.elements.findIndex((e) => e.id === el.id), j = i + dir;
    if (j < 0 || j >= doc.elements.length) return;
    const list = [...doc.elements];
    [list[i], list[j]] = [list[j], list[i]];
    commit({ ...doc, elements: list });
  };
  const remove = () => {
    if (!doc || !el) return;
    commit({ ...doc, elements: doc.elements.filter((e) => e.id !== el.id) });
    setSelected(null);
  };
  const duplicate = () => {
    if (!el) return;
    add({ ...el, id: newElementId(el.type), x: el.x + 30, y: el.y + 30, locked: false });
  };

  const pickPhoto = async (asBackground: boolean) => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (res.canceled || !res.assets[0] || !doc) return;
    const a = res.assets[0];
    const form = new FormData();
    const type = a.mimeType ?? "image/jpeg";
    form.append("file", { uri: a.uri, name: a.fileName ?? `photo.${type.split("/")[1] ?? "jpg"}`, type } as unknown as Blob);
    setNotice("Uploading photo…");
    try {
      const asset = await api.cards.uploadImage(form);
      setAssets((m) => ({ ...m, [asset.id]: asset.url }));
      if (latest.current) latest.current = { ...latest.current, assets: { ...latest.current.assets, [asset.id]: asset.url } };
      setNotice(null);
      if (asBackground) commit({ ...doc, background: { ...doc.background, kind: "image", asset_id: asset.id } });
      else {
        const ratio = asset.width && asset.height ? asset.height / asset.width : 1;
        const w = doc.width * 0.6, h = w * ratio;
        add({ id: newElementId("photo"), type: "image", asset_id: asset.id, x: (doc.width - w) / 2, y: (doc.height - h) / 2, width: w, height: h, fit: "cover", radius: 0 });
      }
    } catch (e) {
      setNotice(errorMessage(e) ?? "Couldn't upload that photo.");
    }
  };

  const exportImage = async (format: "png" | "jpg") => {
    setExporting(true);
    setSelected(null);
    await new Promise((r) => setTimeout(r, 80)); // let the selection outline disappear before capturing
    try {
      const uri = await captureRef(canvasRef, { format, quality: 0.95, result: "tmpfile" });
      if (!(await Sharing.isAvailableAsync())) { setNotice("Sharing isn't available on this device."); return; }
      await Sharing.shareAsync(uri, { mimeType: format === "png" ? "image/png" : "image/jpeg", dialogTitle: title || "Card" });
    } catch {
      setNotice("This card couldn't be exported. Try again.");
    } finally {
      setExporting(false);
    }
  };

  const rename = useMutation({
    mutationFn: async (t: string) => { await flush(); return api.cards.update(id, { version: latest.current!.version, title: t }); },
    onSuccess: (c) => { latest.current = { ...c, assets: { ...latest.current?.assets, ...c.assets } }; void invalidateWishes(qc); },
  });
  const saveTemplate = useMutation({
    mutationFn: async () => { await flush(); return api.templates.save({ kind: "card", title: title || "My card", card_id: id }); },
    onSuccess: () => { setNotice("Saved to your templates."); void invalidateWishes(qc); },
  });
  const del = useMutation({
    mutationFn: () => api.cards.remove(id),
    onSuccess: () => { pendingDoc.current = null; void invalidateWishes(qc); router.back(); },
  });

  if (card.isError) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <ScreenHeader title="Card" />
        <View style={{ padding: 20 }}><Banner tone="error" text="This card isn't here. It may have been deleted on another device." /></View>
      </SafeAreaView>
    );
  }
  if (!doc) return <SafeAreaView style={styles.screen} edges={["top"]}><ScreenHeader title="Card" /></SafeAreaView>;

  const scale = Math.min((screenW - 32) / doc.width, (screenH * 0.48) / doc.height);
  const step = 10;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Card studio" right={
        <Text style={[formStyles.muted, save === "error" && { color: "#A30E19" }]} accessibilityLiveRegion="polite">
          {save === "saving" ? "Saving…" : save === "pending" ? "Editing…" : save === "error" ? "Not saved" : "Saved"}
        </Text>
      } />
      <View style={{ alignItems: "center", paddingVertical: 8 }}>
        <View style={styles.canvasShadow}>
          <CardCanvas ref={canvasRef} doc={doc} scale={scale} assets={assets} selectedId={selected} onSelect={setSelected} onMove={move} />
        </View>
      </View>
      <View style={styles.history}>
        <Tool icon="arrow-undo" label="Undo" onPress={undo} disabled={past.length === 0} />
        <Tool icon="arrow-redo" label="Redo" onPress={redo} disabled={future.length === 0} />
        <Tool icon="share-outline" label={exporting ? "Exporting…" : "PNG"} onPress={() => void exportImage("png")} disabled={exporting} />
        <Tool icon="image-outline" label="JPEG" onPress={() => void exportImage("jpg")} disabled={exporting} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <Banner text={notice} />
        {save === "error" && <SecondaryButton label="Try saving again" onPress={() => void flush()} />}

        {el ? (
          <View style={{ gap: 14 }}>
            <View style={formStyles.rowBetween}>
              <Text style={styles.heading}>{elementLabel(el)}</Text>
              <Pressable onPress={() => setSelected(null)} accessibilityRole="button"><Text style={formStyles.link}>Done</Text></Pressable>
            </View>
            {el.type === "text" && (
              <>
                <TextInput value={el.text} onChangeText={(t) => update({ text: t.slice(0, CARD_LIMITS.maxText) } as Partial<CardTextElement>)}
                  multiline accessibilityLabel="Text" style={styles.input} maxLength={CARD_LIMITS.maxText} />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Chip label="Playfair" selected={(el.font ?? "playfair") === "playfair"} onPress={() => update({ font: "playfair" } as Partial<CardTextElement>)} />
                  <Chip label="Inter" selected={el.font === "inter"} onPress={() => update({ font: "inter" } as Partial<CardTextElement>)} />
                  <Chip label="Bold" selected={(el.weight ?? 400) >= 600} onPress={() => update({ weight: (el.weight ?? 400) >= 600 ? 400 : 600 } as Partial<CardTextElement>)} />
                  <Chip label="Italic" selected={Boolean(el.italic)} onPress={() => update({ italic: !el.italic } as Partial<CardTextElement>)} />
                  {(["left", "center", "right"] as const).map((a) => (
                    <Chip key={a} label={a === "center" ? "Centre" : a[0].toUpperCase() + a.slice(1)} selected={(el.align ?? "center") === a}
                      onPress={() => update({ align: a } as Partial<CardTextElement>)} />
                  ))}
                </View>
                <Swatches label="Colour" value={el.fill} onPick={(p) => update({ fill: p } as Partial<CardTextElement>)} />
                {isGradientPaint(el.fill) && <Text style={formStyles.muted}>Metallic text shows as a solid colour in the phone editor and export. The web studio draws the full gradient.</Text>}
              </>
            )}
            {(el.type === "shape" || el.type === "sticker") && (
              <Swatches label="Fill" value={el.fill} onPick={(p) => update({ fill: p } as Partial<CardShapeElement>)} />
            )}
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Position{el.locked ? " (locked)" : ""}</Text>
              <View style={styles.toolRow}>
                <Tool icon="arrow-back" label="Left" onPress={() => move(el.id, -step / scale, 0)} disabled={el.locked} />
                <Tool icon="arrow-up" label="Up" onPress={() => move(el.id, 0, -step / scale)} disabled={el.locked} />
                <Tool icon="arrow-down" label="Down" onPress={() => move(el.id, 0, step / scale)} disabled={el.locked} />
                <Tool icon="arrow-forward" label="Right" onPress={() => move(el.id, step / scale, 0)} disabled={el.locked} />
                <Tool icon="contract" label="Centre" onPress={() => update({ x: (doc.width - el.width) / 2 })} disabled={el.locked} />
              </View>
              <View style={styles.toolRow}>
                <Tool icon="remove" label="Smaller" onPress={() => resize(0.9)} disabled={el.locked} />
                <Tool icon="add" label="Bigger" onPress={() => resize(1.1)} disabled={el.locked} />
                <Tool icon="refresh" label="Rotate" onPress={() => update({ rotation: ((el.rotation ?? 0) + 15) % 360 })} disabled={el.locked} />
                <Tool icon={el.locked ? "lock-closed" : "lock-open-outline"} label={el.locked ? "Unlock" : "Lock"} onPress={() => update({ locked: !el.locked })} />
              </View>
              <View style={styles.toolRow}>
                <Tool icon="chevron-up" label="Forward" onPress={() => reorder(1)} />
                <Tool icon="chevron-down" label="Back" onPress={() => reorder(-1)} />
                <Tool icon="copy-outline" label="Duplicate" onPress={duplicate} />
                <Tool icon="trash-outline" label="Delete" onPress={remove} />
              </View>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {[1, 0.75, 0.5, 0.25].map((o) => (
                  <Chip key={o} label={`Opacity ${o * 100}%`} selected={(el.opacity ?? 1) === o} onPress={() => update({ opacity: o })} />
                ))}
              </View>
            </View>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="tablist">
              <Chip label="Add" selected={panel === "add"} onPress={() => setPanel("add")} />
              <Chip label="Background" selected={panel === "background"} onPress={() => setPanel("background")} />
              <Chip label="Layers" selected={panel === "layers"} onPress={() => setPanel("layers")} />
            </View>
            {panel === "add" && (
              <View style={{ gap: 12 }}>
                <View style={styles.toolRow}>
                  <Tool icon="text" label="Text" onPress={() => add(textElement(doc))} />
                  <Tool icon="image-outline" label="Photo" onPress={() => void pickPhoto(false)} />
                  <Tool icon="square-outline" label="Rectangle" onPress={() => add(shapeElement(doc, "rect"))} />
                  <Tool icon="ellipse-outline" label="Ellipse" onPress={() => add(shapeElement(doc, "ellipse"))} />
                </View>
                <View style={styles.toolRow}>
                  <Tool icon="heart-outline" label="Heart" onPress={() => add(shapeElement(doc, "heart"))} />
                  <Tool icon="star-outline" label="Star" onPress={() => add(shapeElement(doc, "star"))} />
                  <Tool icon="remove-outline" label="Line" onPress={() => add(shapeElement(doc, "line"))} />
                </View>
                <Text style={styles.label}>Stickers</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {CARD_STICKERS.map((s) => <Chip key={s} label={s[0].toUpperCase() + s.slice(1)} onPress={() => add(stickerElement(doc, s))} />)}
                </View>
                <Text style={formStyles.muted}>Tap an item on the card to select it, then drag it or use the arrow buttons.</Text>
              </View>
            )}
            {panel === "background" && (
              <View style={{ gap: 12 }}>
                <Swatches label="Colour" gradients={false} value={doc.background.kind === "solid" ? doc.background.color : null}
                  onPick={(c) => commit({ ...doc, background: { kind: "solid", color: c } })} />
                <View style={{ gap: 6 }}>
                  <Text style={styles.label}>Metallic</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {CARD_GRADIENTS.map((g) => (
                      <Chip key={g} label={GRADIENT_LABELS[g]} selected={doc.background.kind === "gradient" && doc.background.gradient === g}
                        onPress={() => commit({ ...doc, background: { kind: "gradient", color: doc.background.color, gradient: g } })} />
                    ))}
                  </View>
                </View>
                <SecondaryButton label="Use a photo" onPress={() => void pickPhoto(true)} />
              </View>
            )}
            {panel === "layers" && (
              <View style={{ gap: 4 }}>
                {doc.elements.length === 0 && <Text style={formStyles.muted}>Nothing on the card yet.</Text>}
                {[...doc.elements].reverse().map((e) => (
                  <View key={e.id} style={[formStyles.rowBetween, formStyles.divider, { paddingVertical: 8 }]}>
                    <Pressable onPress={() => setSelected(e.id)} accessibilityRole="button" style={{ flex: 1 }}>
                      <Text style={[formStyles.body, e.hidden && { opacity: 0.5 }]}>{elementLabel(e)}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${e.hidden ? "Show" : "Hide"} ${elementLabel(e)}`} hitSlop={8}
                      onPress={() => commit({ ...doc, elements: doc.elements.map((x) => (x.id === e.id ? { ...x, hidden: !x.hidden } : x)) })}>
                      <Ionicons name={e.hidden ? "eye-off-outline" : "eye-outline"} size={20} color={theme.colors.mutedRose} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            <View style={{ gap: 6, marginTop: 8 }}>
              <Text style={styles.label}>Card name</Text>
              <TextInput value={title} onChangeText={setTitle} onEndEditing={() => title.trim() && title !== latest.current?.title && rename.mutate(title.trim())}
                maxLength={120} accessibilityLabel="Card name" style={[styles.input, { minHeight: 48 }]} />
            </View>
            <Text style={formStyles.muted}>Exports are shared at your screen's resolution. Scheduled sends carry the greeting text only; cards aren't attached yet.</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <SecondaryButton label="Save as template" onPress={() => !saveTemplate.isPending && saveTemplate.mutate()} />
              <SecondaryButton label="Delete card" onPress={() => Alert.alert("Delete this card?", "This can't be undone.", [
                { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => del.mutate() }])} />
            </View>
            <Banner tone="error" text={errorMessage(rename.error ?? saveTemplate.error ?? del.error)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  canvasShadow: { ...theme.shadow, backgroundColor: "#fff" },
  history: { flexDirection: "row", justifyContent: "center", gap: 6, paddingHorizontal: 12 },
  toolRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tool: {
    minWidth: 64, minHeight: 52, paddingHorizontal: 8, borderRadius: 12, alignItems: "center", justifyContent: "center", gap: 2,
    backgroundColor: "#fff", borderWidth: 1, borderColor: "rgba(121,81,94,0.18)",
  },
  toolText: { fontFamily: theme.fonts.medium, fontSize: 11, color: theme.colors.deepBurgundy },
  heading: { fontFamily: theme.fonts.display, fontSize: 20, color: theme.colors.deepBurgundy },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  input: {
    minHeight: 80, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    padding: 12, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal, textAlignVertical: "top",
  },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)" },
  swatchOn: { borderWidth: 3, borderColor: theme.colors.metallicCrimson },
});
