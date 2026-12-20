import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { BillingInterval, BillingStatus, UsageLine } from "@lluvia/contracts";
import { formatRupees } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { useProfile } from "@/lib/queries";
import { theme } from "@/lib/theme";

// Native store billing (Google Play Billing / StoreKit) needs a development or store build; in Expo Go the
// native module isn't there, and the screen says so instead of offering a button that can't work.
type Iap = typeof import("expo-iap");
let iap: Iap | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  iap = require("expo-iap") as Iap;
} catch {
  iap = null;
}

const STORE = Platform.OS === "ios" ? "app_store" : "google_play";
const KEY = ["billing", "status"];
const fmtBytes = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`);
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" }) : "");

function Meter({ u }: { u: UsageLine }) {
  const pct = u.limit ? Math.min(1, u.used / u.limit) : 0;
  const over = u.used > u.limit;
  const val = u.unit === "bytes" ? `${fmtBytes(u.used)} of ${fmtBytes(u.limit)}` : `${u.used} of ${u.limit}`;
  return (
    <View style={{ gap: 4 }} accessible accessibilityLabel={`${u.label}: ${val}${over ? ", over the limit" : ""}`}>
      <View style={formStyles.rowBetween}>
        <Text style={[formStyles.body, { flex: 1, fontSize: 14 }]}>{u.label}{u.period === "month" ? " (month)" : ""}</Text>
        <Text style={[formStyles.muted, over && { color: "#A30E19" }]}>{val}</Text>
      </View>
      <View style={styles.track}><View style={[styles.fill, { width: `${pct * 100}%` }, over && { backgroundColor: "#C1121F" }]} /></View>
    </View>
  );
}

export default function BillingScreen() {
  const qc = useQueryClient();
  const profile = useProfile();
  const status = useQuery({ queryKey: KEY, queryFn: api.billing.status });
  const payments = useQuery({ queryKey: ["billing", "payments"], queryFn: api.billing.payments });
  const [interval, setInterval] = useState<BillingInterval>("year");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [offers, setOffers] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error" | "success"; text: string } | null>(null);
  const st = status.data;
  const storeOn = Boolean(st?.checkout[STORE] && iap);
  const sku = (i: BillingInterval) => st?.store_products[`${STORE}_${i}`] ?? "";
  const statusRef = useRef<BillingStatus | undefined>(undefined);
  statusRef.current = st;

  const apply = useCallback((s: BillingStatus) => {
    qc.setQueryData(KEY, s);
    void qc.invalidateQueries({ queryKey: ["billing", "payments"] });
    void qc.invalidateQueries({ queryKey: ["me"] });
  }, [qc]);

  // Every store purchase is checked by LLUVIA's server before Plus is granted; only then is it finished.
  const verify = useCallback(async (p: import("expo-iap").Purchase) => {
    if (!iap || !p.purchaseToken) return;
    const s = await (Platform.OS === "ios" ? api.billing.verifyAppStore(p.purchaseToken)
      : api.billing.verifyGooglePlay(p.productId, p.purchaseToken));
    await iap.finishTransaction({ purchase: p, isConsumable: false });
    apply(s);
  }, [apply]);

  useEffect(() => {
    if (!storeOn || !iap || !st) return;
    const lib = iap;
    let alive = true;
    const subs: { remove: () => void }[] = [];
    (async () => {
      try {
        await lib.initConnection();
        const products = await lib.fetchProducts({ skus: [sku("month"), sku("year")], type: "subs" });
        if (!alive) return;
        const p: Record<string, string> = {};
        const o: Record<string, string> = {};
        for (const prod of (products ?? []) as import("expo-iap").ProductSubscription[]) {
          p[prod.id] = prod.displayPrice;
          if (prod.platform === "android") {
            const token = prod.subscriptionOffers?.find((x) => x.offerTokenAndroid)?.offerTokenAndroid;
            if (token) o[prod.id] = token;
          }
        }
        setPrices(p); setOffers(o); setReady(true);
      } catch (e) {
        setMessage({ tone: "error", text: `The store isn't reachable right now. ${(e as Error).message ?? ""}`.trim() });
      }
    })();
    subs.push(lib.purchaseUpdatedListener((purchase) => {
      setBusy(true);
      verify(purchase).then(
        () => setMessage({ tone: "success", text: "You're on LLUVIA Plus. It works on the web too." }),
        (e) => setMessage({ tone: "error", text: errorMessage(e) ?? "We couldn't confirm the purchase. Try Restore purchases." }),
      ).finally(() => setBusy(false));
    }));
    subs.push(lib.purchaseErrorListener((err) => {
      setBusy(false);
      if (!lib.isUserCancelledError(err)) setMessage({ tone: "error", text: lib.getUserFriendlyErrorMessage(err) });
    }));
    return () => { alive = false; subs.forEach((x) => x.remove()); void lib.endConnection(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeOn, st?.checkout[STORE]]);

  const buy = async () => {
    if (!iap || !st || !profile.data) return;
    setMessage(null); setBusy(true);
    const id = sku(interval);
    try {
      await iap.requestPurchase({
        type: "subs",
        request: {
          apple: { sku: id, appAccountToken: profile.data.id },
          google: { skus: [id], obfuscatedAccountId: st.account_token,
            subscriptionOffers: offers[id] ? [{ sku: id, offerToken: offers[id] }] : undefined },
        },
      });
    } catch (e) {
      setBusy(false);
      setMessage({ tone: "error", text: (e as Error).message || "The purchase couldn't start." });
    }
  };

  const restore = async () => {
    if (!iap || !st) return;
    setMessage(null); setBusy(true);
    try {
      const owned = (await iap.getAvailablePurchases()).filter((p) => [sku("month"), sku("year")].includes(p.productId));
      if (owned.length === 0) setMessage({ tone: "info", text: "No LLUVIA Plus purchase was found for this store account." });
      for (const p of owned) await verify(p);
      if (owned.length) setMessage({ tone: "success", text: "Purchases restored." });
    } catch (e) {
      setMessage({ tone: "error", text: errorMessage(e) ?? "Couldn't restore purchases." });
    } finally { setBusy(false); }
  };

  const sub = st?.subscription;
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Plan & billing" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 64 }}>
        {status.isError && <Banner tone="error" text={errorMessage(status.error)} />}
        {message && <Banner tone={message.tone} text={message.text} />}
        {st && (
          <Card style={{ gap: 8 }}>
            <Text style={formStyles.section}>{st.plan === "plus" ? "LLUVIA Plus" : "LLUVIA Free"}</Text>
            {sub ? (
              <>
                <Text style={formStyles.body}>
                  {sub.interval === "year" ? "Yearly" : "Monthly"} through {sub.provider_label}.{" "}
                  {sub.cancel_at_period_end ? `Ends ${fmtDate(sub.current_period_end)}.` : sub.current_period_end ? `Renews ${fmtDate(sub.current_period_end)}.` : ""}
                </Text>
                {sub.simulated && <Text style={formStyles.muted}>Simulated subscription — no money moved.</Text>}
                {(sub.status === "past_due" || sub.status === "grace") && (
                  <Banner tone="error" text={`The last payment didn't go through. Plus stays on until ${fmtDate(sub.grace_until)} while you fix it.`} />
                )}
                {sub.managed_in === STORE && (
                  <SecondaryButton label={`Manage in ${Platform.OS === "ios" ? "the App Store" : "Google Play"}`} onPress={() => {
                    const fallback = () => Linking.openURL(Platform.OS === "ios" ? "https://apps.apple.com/account/subscriptions"
                      : "https://play.google.com/store/account/subscriptions");
                    if (iap) void iap.deepLinkToSubscriptions({ skuAndroid: sub.provider === "google_play" ? sku(sub.interval === "year" ? "year" : "month") : null }).catch(fallback);
                    else void fallback();
                  }} />
                )}
                {sub.managed_in !== STORE && sub.managed_in !== "none" && (
                  <Text style={formStyles.muted}>This subscription is managed where you bought it ({sub.provider_label}). Plus works here too.</Text>
                )}
              </>
            ) : st.plan === "plus" ? (
              <Text style={formStyles.body}>Plus is on your account without a paid subscription.</Text>
            ) : storeOn ? (
              <View style={{ gap: 10 }}>
                <Text style={formStyles.body}>100 people, 50 AI greetings a month, Muse, Journal AI, voice greetings, virtual gifts, premium templates and more.</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Chip label={`Yearly ${prices[sku("year")] ?? formatRupees(st.prices.year)}`} selected={interval === "year"} onPress={() => setInterval("year")} />
                  <Chip label={`Monthly ${prices[sku("month")] ?? formatRupees(st.prices.month)}`} selected={interval === "month"} onPress={() => setInterval("month")} />
                </View>
                <MetallicButton label="Subscribe" busy={busy} disabled={!ready || !profile.data} onPress={() => void buy()} />
                <Pressable onPress={() => void restore()} accessibilityRole="button" disabled={busy}><Text style={formStyles.link}>Restore purchases</Text></Pressable>
                <Text style={formStyles.muted}>
                  Billed by {Platform.OS === "ios" ? "Apple" : "Google Play"}; it renews automatically until you cancel in the store. One subscription covers your account everywhere.
                </Text>
              </View>
            ) : (
              <Text style={formStyles.body}>
                {iap ? "Subscriptions through the store aren't set up on this server yet." : "Buying Plus in the app needs a store build of LLUVIA; this build can't use the store."}
                {" "}You can keep using everything in Free.
              </Text>
            )}
          </Card>
        )}
        {st && (
          <Card style={{ gap: 10 }}>
            <Text style={formStyles.section}>Usage</Text>
            {st.over_limit.length > 0 && (
              <Banner text={`Over Free's limit for: ${st.over_limit.join(", ")}. Nothing is removed — you just can't add more until you make room.`} />
            )}
            {st.usage.map((u) => <Meter key={u.key} u={u} />)}
          </Card>
        )}
        {(payments.data?.length ?? 0) > 0 && (
          <Card style={{ gap: 8 }}>
            <Text style={formStyles.section}>Billing history</Text>
            {payments.data!.map((p) => (
              <View key={p.id} style={formStyles.rowBetween}>
                <Text style={[formStyles.body, { flex: 1, fontSize: 14 }]}>{fmtDate(p.paid_at)} · {p.description}{p.simulated ? " (simulated)" : ""}</Text>
                <Text style={formStyles.muted}>{formatRupees(p.amount_paise, p.currency)} {p.status === "captured" ? "" : `· ${p.status}`}</Text>
              </View>
            ))}
            <Text style={formStyles.muted}>Receipts can be printed from Plan &amp; billing on the web.</Text>
          </Card>
        )}
        <Text style={formStyles.muted}>If Plus ends, nothing you made is deleted. Things over Free&apos;s limits stay readable and exportable.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.colors.softBlush, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4, backgroundColor: theme.colors.metallicCrimson },
});
