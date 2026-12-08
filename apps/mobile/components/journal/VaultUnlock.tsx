import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Banner } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { theme } from "@/lib/theme";
import { useVault } from "@/lib/vault";

/** Unlock the Private Vault with its passphrase, or with biometrics if turned on for this phone. */
export function VaultUnlock({ message }: { message?: string }) {
  const vault = useVault();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);

  if (vault.loading) return <Card><Text style={styles.muted}>Checking your Vault…</Text></Card>;
  if (!vault.status?.configured) {
    return (
      <Card style={{ gap: 8 }}>
        <Text style={styles.title}>No Private Vault yet</Text>
        <Text style={styles.muted}>Set up your Vault in the LLUVIA web app (My Journal → Private Vault). You can then unlock it here.</Text>
      </Card>
    );
  }

  const submit = async () => {
    if (!passphrase) return;
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      await vault.unlock(passphrase, setProgress);
      setPassphrase("");
    } catch {
      setError("That passphrase didn't unlock your Vault. Check it and try again.");
      setTimeout(() => input.current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons name="lock-closed" size={20} color={theme.colors.metallicCrimson} />
        <Text style={styles.title} accessibilityRole="header">Private Vault is locked</Text>
      </View>
      <Text style={styles.muted}>{message ?? "Vault entries are encrypted on your devices. Unlock to read and write them."}</Text>
      <Banner tone="error" text={error} />
      {vault.biometricEnabled && (
        <SecondaryButton label="Unlock with Face ID / fingerprint" onPress={() => {
          setError(null);
          void vault.unlockWithBiometric().then((ok) => {
            if (!ok) setError("Not unlocked. You can use your passphrase instead.");
          });
        }} />
      )}
      <TextInput ref={input} value={passphrase} onChangeText={setPassphrase} secureTextEntry autoCapitalize="none" autoCorrect={false}
        autoComplete="off" textContentType="password" placeholder="Vault passphrase" placeholderTextColor="rgba(121,81,94,0.6)"
        accessibilityLabel="Vault passphrase" onSubmitEditing={() => void submit()} returnKeyType="go" editable={!busy} style={styles.input} />
      <MetallicButton label="Unlock" busy={busy} disabled={!passphrase} onPress={() => void submit()} />
      {busy && (
        <Text style={styles.muted} accessibilityLiveRegion="polite">
          Unlocking… {Math.round(progress * 100)}% (this can take a little while on a phone)
        </Text>
      )}
      <Text style={styles.small}>Forgot it? Use your recovery code in the web app to set a new passphrase.</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.display, fontSize: 21, color: theme.colors.deepBurgundy },
  muted: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.mutedRose },
  small: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: theme.colors.mutedRose },
  input: {
    minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    paddingHorizontal: 14, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
});
