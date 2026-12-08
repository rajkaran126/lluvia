import { LinearGradient as ViewGradient } from "expo-linear-gradient";
import { forwardRef, useRef, useState } from "react";
import { Image, PanResponder, Text, View } from "react-native";
import Svg, { Defs, Ellipse, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import type { CardDoc, CardElement, CardShapeElement } from "@lluvia/contracts";
import { STICKER_PATHS } from "@lluvia/contracts";
import { elementLabel, isGradientPaint, paintStops, solidOf } from "@/lib/cardDoc";
import { theme } from "@/lib/theme";

/** SVG fill for a paint; gradients get a <LinearGradient> with the shared metallic stops. */
function Paint({ id, paint }: { id: string; paint: string }) {
  if (!isGradientPaint(paint)) return null;
  return (
    <Defs>
      <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        {paintStops(paint).map((s, i) => <Stop key={i} offset={s.offset} stopColor={s.color} />)}
      </LinearGradient>
    </Defs>
  );
}
const fillFor = (id: string, paint: string | null | undefined) => (!paint ? "none" : isGradientPaint(paint) ? `url(#${id})` : paint);

function ShapeArt({ el, w, h, s }: { el: CardShapeElement; w: number; h: number; s: number }) {
  const gid = `g-${el.id}`;
  const sw = (el.stroke_width ?? 0) * s;
  const stroke = el.stroke && sw > 0 ? el.stroke : undefined;
  if (el.shape === "heart" || el.shape === "star") {
    return (
      <Svg width={w} height={h} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Paint id={gid} paint={el.fill ?? ""} />
        <Path d={STICKER_PATHS[el.shape]} fill={fillFor(gid, el.fill)} stroke={stroke} strokeWidth={stroke ? (el.stroke_width ?? 0) * (100 / Math.max(1, el.width)) : 0} />
      </Svg>
    );
  }
  return (
    <Svg width={w} height={h}>
      <Paint id={gid} paint={el.fill ?? ""} />
      {el.shape === "ellipse" ? (
        <Ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - sw / 2)} ry={Math.max(0, h / 2 - sw / 2)} fill={fillFor(gid, el.fill)} stroke={stroke} strokeWidth={sw} />
      ) : (
        <Rect x={sw / 2} y={sw / 2} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} rx={(el.radius ?? 0) * s}
          fill={fillFor(gid, el.fill)} stroke={stroke} strokeWidth={sw} />
      )}
    </Svg>
  );
}

function ElementArt({ el, s, assets }: { el: CardElement; s: number; assets: Record<string, string> }) {
  const w = el.width * s, h = el.height * s;
  switch (el.type) {
    case "text": {
      const playfair = (el.font ?? "playfair") === "playfair";
      const bold = (el.weight ?? 400) >= 600;
      const family = playfair
        ? el.italic ? theme.fonts.displayItalic : bold ? theme.fonts.displaySemibold : theme.fonts.display
        : bold ? theme.fonts.semibold : (el.weight ?? 400) >= 500 ? theme.fonts.medium : theme.fonts.body;
      const size = (el.size ?? 48) * s;
      return (
        <Text style={{ width: w, fontFamily: family, fontSize: size, lineHeight: size * (el.line_height ?? 1.2),
          color: solidOf(el.fill), textAlign: el.align ?? "center", letterSpacing: (el.letter_spacing ?? 0) * s,
          fontStyle: el.italic && !playfair ? "italic" : "normal" }}>
          {el.text}
        </Text>
      );
    }
    case "image": {
      const uri = assets[el.asset_id];
      return uri ? (
        <Image source={{ uri }} style={{ width: w, height: h, borderRadius: (el.radius ?? 0) * s }} resizeMode={el.fit ?? "cover"} />
      ) : <View style={{ width: w, height: h, backgroundColor: "#F2E4E8", borderRadius: (el.radius ?? 0) * s }} />;
    }
    case "shape":
      return <ShapeArt el={el} w={w} h={h} s={s} />;
    case "sticker": {
      const gid = `g-${el.id}`;
      const paint = el.fill ?? "#C9184A";
      return (
        <Svg width={w} height={h} viewBox="0 0 100 100" preserveAspectRatio="none">
          <Paint id={gid} paint={paint} />
          <Path d={STICKER_PATHS[el.sticker]} fill={fillFor(gid, paint)} />
        </Svg>
      );
    }
  }
}

function ElementView({ el, s, assets, selected, onSelect, onMove }: {
  el: CardElement; s: number; assets: Record<string, string>; selected: boolean;
  onSelect: () => void; onMove: (dx: number, dy: number) => void;
}) {
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const live = useRef({ onSelect, onMove, s, locked: Boolean(el.locked) });
  live.current = { onSelect, onMove, s, locked: Boolean(el.locked) };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 3,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => live.current.onSelect(),
    onPanResponderMove: (_, g) => { if (!live.current.locked) setDrag({ dx: g.dx, dy: g.dy }); },
    onPanResponderRelease: (_, g) => {
      setDrag({ dx: 0, dy: 0 });
      if (!live.current.locked && Math.abs(g.dx) + Math.abs(g.dy) > 2) live.current.onMove(g.dx / live.current.s, g.dy / live.current.s);
    },
    onPanResponderTerminate: () => setDrag({ dx: 0, dy: 0 }),
  })).current;

  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${elementLabel(el)}${el.locked ? ", locked" : ""}`}
      accessibilityState={{ selected }}
      accessibilityHint="Selects this item. Move it with the arrow buttons below."
      onAccessibilityTap={onSelect}
      style={{
        position: "absolute", left: el.x * s + drag.dx, top: el.y * s + drag.dy, width: el.width * s,
        minHeight: el.height * s, opacity: el.opacity ?? 1, transform: [{ rotate: `${el.rotation ?? 0}deg` }],
        borderWidth: selected ? 1.5 : 0, borderColor: theme.colors.metallicCrimson, borderStyle: el.locked ? "dashed" : "solid",
        margin: selected ? -1.5 : 0,
      }}
    >
      <ElementArt el={el} s={s} assets={assets} />
    </View>
  );
}

/** Draws a card document scaled to `scale`, with tap-to-select and drag-to-move. */
export const CardCanvas = forwardRef<React.ComponentRef<typeof View>, {
  doc: CardDoc; scale: number; assets: Record<string, string>; selectedId: string | null;
  onSelect: (id: string | null) => void; onMove: (id: string, dx: number, dy: number) => void;
}>(function CardCanvas({ doc, scale: s, assets, selectedId, onSelect, onMove }, ref) {
  const bg = doc.background;
  const bgUri = bg.kind === "image" && bg.asset_id ? assets[bg.asset_id] : undefined;
  const bgStops = bg.kind === "gradient" && bg.gradient ? paintStops(`gradient:${bg.gradient}`) : null;
  return (
    <View ref={ref} collapsable={false} style={{ width: doc.width * s, height: doc.height * s, overflow: "hidden", backgroundColor: bg.color }}
      onStartShouldSetResponder={() => true} onResponderRelease={() => onSelect(null)}
      accessibilityLabel="Card" accessibilityHint="Tap empty space to clear the selection.">
      {bgStops && (
        <ViewGradient colors={bgStops.map((x) => x.color) as [string, string, ...string[]]} locations={bgStops.map((x) => x.offset) as [number, number, ...number[]]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />
      )}
      {bgUri && <Image source={{ uri: bgUri }} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} resizeMode="cover" />}
      {doc.elements.filter((e) => !e.hidden).map((el) => (
        <ElementView key={el.id} el={el} s={s} assets={assets} selected={el.id === selectedId}
          onSelect={() => onSelect(el.id)} onMove={(dx, dy) => onMove(el.id, dx, dy)} />
      ))}
    </View>
  );
});
