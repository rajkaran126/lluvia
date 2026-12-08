/**
 * Optional app lock for My Journal on this phone (spec §17.4): Face ID / Touch ID / fingerprint, with the
 * device passcode as fallback. It hides the journal screens until the person authenticates — when the
 * journal is first opened, and again after the app has been in the background for over a minute.
 *
 * This is an access lock on this phone, not encryption: it doesn't change how entries are stored. The
 * Private Vault is the encrypted option.
 */
import { Ionicons } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MetallicButton } from "@/components/ui";
import { theme } from "@/lib/theme";

const FLAG = "lluvia.journal.biometric-lock";
const RELOCK_AFTER_MS = 60_000;

interface LockValue {
  /** null while loading the setting. */
  enabled: boolean | null;
  locked: boolean;
  available: boolean;
  unlock: () => Promise<boolean>;
  setEnabled: (on: boolean) => Promise<boolean>;
}

const LockContext = createContext<LockValue | null>(null);

async function authenticate(promptMessage: string): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: "Cancel" });
  return r.success;
}

export function JournalLockProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabledState] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(true);
  const [available, setAvailable] = useState(false);
  const backgroundAt = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      setAvailable((await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync()));
      const on = (await SecureStore.getItemAsync(FLAG)) === "1";
      setEnabledState(on);
      setLocked(on);
    })().catch(() => setEnabledState(false));
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") backgroundAt.current = Date.now();
      if (s === "active" && backgroundAt.current && Date.now() - backgroundAt.current > RELOCK_AFTER_MS) setLocked(true);
    });
    return () => sub.remove();
  }, []);

  const unlock = useCallback(async () => {
    const ok = await authenticate("Unlock My Journal");
    if (ok) setLocked(false);
    return ok;
  }, []);

  const setEnabled = useCallback(async (on: boolean) => {
    // Confirm it's the phone's owner both when turning it on and off.
    if (!(await authenticate(on ? "Turn on the journal lock" : "Turn off the journal lock"))) return false;
    if (on) await SecureStore.setItemAsync(FLAG, "1");
    else await SecureStore.deleteItemAsync(FLAG);
    setEnabledState(on);
    setLocked(false);
    return true;
  }, []);

  const value = useMemo(() => ({ enabled, locked: Boolean(enabled) && locked, available, unlock, setEnabled }),
    [enabled, locked, available, unlock, setEnabled]);
  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useJournalLock(): LockValue {
  const v = useContext(LockContext);
  if (!v) throw new Error("useJournalLock must be used inside <JournalLockProvider>");
  return v;
}

/** Wrap journal screens: shows the lock screen instead while locked. */
export function JournalGate({ children }: { children: React.ReactNode }) {
  const lock = useJournalLock();
  const [failed, setFailed] = useState(false);
  const tried = useRef(false);
  useEffect(() => {
    if (lock.locked && !tried.current) {
      tried.current = true;
      void lock.unlock().then((ok) => setFailed(!ok));
    }
    if (!lock.locked) tried.current = false;
  }, [lock]);

  if (lock.enabled === null) return <SafeAreaView style={styles.screen} />;
  if (!lock.locked) return <>{children}</>;
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.center}>
        <Ionicons name="lock-closed-outline" size={44} color={theme.colors.metallicCrimson} />
        <Text style={styles.title} accessibilityRole="header">My Journal is locked</Text>
        <Text style={styles.body}>Unlock with Face ID, fingerprint or your phone&apos;s passcode.</Text>
        {failed && <Text style={styles.body} accessibilityLiveRegion="polite">Not unlocked. Try again when you&apos;re ready.</Text>}
        <MetallicButton label="Unlock" onPress={() => void lock.unlock().then((ok) => setFailed(!ok))} style={{ alignSelf: "center" }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 32 },
  title: { fontFamily: theme.fonts.display, fontSize: 26, color: theme.colors.deepBurgundy, textAlign: "center" },
  body: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.mutedRose, textAlign: "center", lineHeight: 22 },
});
