/** Journal privacy on this phone (spec §17): app lock, Private Vault, what's stored where. */
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { VaultUnlock } from "@/components/journal/VaultUnlock";
import { Card, SecondaryButton } from "@/components/ui";
import { JournalGate, useJournalLock } from "@/lib/journalLock";
import { journalSync } from "@/lib/journalSync";
import { theme } from "@/lib/theme";
import { useJournalPending } from "@/lib/useJournalSync";
import { useVault } from "@/lib/vault";

function Privacy() {
  const lock = useJournalLock();
  const vault = useVault();
  const { pending } = useJournalPending();
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" | "success" } | null>(null);

  const toggleLock = async (on: boolean) => {
    setMessage(null);
    const ok = await lock.setEnabled(on);
    if (!ok) setMessage({ text: "Not changed: your phone didn't confirm it's you.", tone: "info" });
  };

  const toggleBiometric = async (on: boolean) => {
    setMessage(null);
    try {
      if (on) await vault.enableBiometric(); else await vault.disableBiometric();
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "That didn't work. Try again.", tone: "error" });
    }
  };

  const clearLocal = () => Alert.alert("Remove journal data from this phone?",
    pending > 0
      ? `${pending} ${pending === 1 ? "change hasn't" : "changes haven't"} synced yet and will be lost. Everything already synced stays in your account.`
      : "Drafts and queued files on this phone are removed. Everything already synced stays in your account.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        await journalSync().clearAll();
        setMessage({ text: "Journal data removed from this phone.", tone: "success" });
      } },
    ]);

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 16 }} keyboardShouldPersistTaps="handled">
      {message && <Banner tone={message.tone} text={message.text} />}

      <Card style={{ gap: 10 }}>
        <Text style={styles.h} accessibilityRole="header">Journal lock</Text>
        <View style={formStyles.rowBetween}>
          <Text style={[formStyles.body, { flex: 1 }]}>Require Face ID, fingerprint or passcode to open My Journal</Text>
          <Switch value={Boolean(lock.enabled)} disabled={!lock.available || lock.enabled === null} onValueChange={(v) => void toggleLock(v)}
            accessibilityLabel="Journal lock" trackColor={{ true: theme.colors.metallicCrimson }} />
        </View>
        <Text style={styles.small}>
          {lock.available
            ? "Locks again after the app has been in the background for a minute. This hides your journal on this phone; it doesn't change how entries are stored."
            : "Set up Face ID, a fingerprint or a passcode on this phone to use the journal lock."}
        </Text>
      </Card>

      <Card style={{ gap: 10 }}>
        <Text style={styles.h} accessibilityRole="header">Private Vault</Text>
        <Text style={styles.small}>
          Vault entries are encrypted on your devices with a key only your passphrase or recovery code can open. LLUVIA&apos;s
          servers store only ciphertext and basic details (date, type, favourite/pin flags, a letter&apos;s opening date, file sizes) and can&apos;t read or
          recover them. Set-up, recovery and passphrase changes are in the web app.
        </Text>
        {vault.status?.configured && !vault.unlocked && <VaultUnlock />}
        {!vault.status?.configured && !vault.loading && (
          <Text style={formStyles.muted}>You haven&apos;t set up a Vault. Set it up in the web app under My Journal → Private Vault.</Text>
        )}
        {vault.unlocked && (
          <View style={{ gap: 12 }}>
            <Text style={formStyles.body}>Unlocked on this phone. It locks when you leave the app, or after a few minutes without use (the time is set in the web app&apos;s Settings).</Text>
            {vault.biometricAvailable && (
              <View style={{ gap: 4 }}>
                <View style={formStyles.rowBetween}>
                  <Text style={[formStyles.body, { flex: 1 }]}>Unlock with Face ID / fingerprint on this phone</Text>
                  <Switch value={vault.biometricEnabled} onValueChange={(v) => void toggleBiometric(v)}
                    accessibilityLabel="Unlock the Vault with biometrics on this phone" trackColor={{ true: theme.colors.metallicCrimson }} />
                </View>
                <Text style={styles.small}>
                  Keeps a copy of your Vault key in this phone&apos;s secure hardware, released only after Face ID or fingerprint.
                  Biometrics protect that copy; they aren&apos;t part of the encryption. Your passphrase still works everywhere.
                </Text>
              </View>
            )}
            <SecondaryButton label="Lock Vault now" onPress={vault.lock} />
          </View>
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={styles.h} accessibilityRole="header">How your journal is protected</Text>
        <Text style={styles.small}>
          • Standard entries are protected by your account, with encryption in transit and at rest. They aren&apos;t end-to-end
          encrypted — use the Private Vault for that.
        </Text>
        <Text style={styles.small}>
          • Writing that hasn&apos;t synced is kept on this phone in an encrypted file whose key is in the phone&apos;s secure
          storage. Queued photos and voice notes for standard entries are kept in LLUVIA&apos;s private app folder until they
          upload; Vault ones are only ever stored encrypted.
        </Text>
        <Text style={styles.small}>
          • Letters to your future self are kept closed by LLUVIA&apos;s servers until their date — not by separate encryption.
          Unsent letters are never sent to anyone.
        </Text>
        <Text style={styles.small}>• To download a copy of your journal, use Export in the web app&apos;s My Journal.</Text>
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={styles.h} accessibilityRole="header">This phone</Text>
        <Text style={styles.small}>
          {pending > 0 ? `${pending} ${pending === 1 ? "change is" : "changes are"} waiting to sync.` : "Everything on this phone has synced."}
        </Text>
        <SecondaryButton label="Remove journal data from this phone" onPress={clearLocal} />
      </Card>
    </ScrollView>
  );
}

export default function PrivacyScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }}>
      <ScreenHeader title="Vault, lock & privacy" />
      <JournalGate><Privacy /></JournalGate>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  h: { fontFamily: theme.fonts.display, fontSize: 21, color: theme.colors.deepBurgundy },
  small: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.mutedRose },
});
