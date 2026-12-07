import { useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { signInSchema, signUpSchema } from "@lluvia/validation";
import { LluviaMark } from "@/components/LluviaMark";
import { MetallicButton, SecondaryButton } from "@/components/ui";
import { isDemoMode, startDemoSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { theme } from "@/lib/theme";

function Field({ label, error, ...props }: { label: string; error?: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        placeholderTextColor="rgba(121,81,94,0.6)"
        style={[styles.input, error ? { borderColor: theme.colors.metallicRuby } : null]}
      />
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

export default function SignIn() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setFormError(null);
    const parsed = mode === "signin"
      ? signInSchema.safeParse({ email, password })
      : signUpSchema.safeParse({ display_name: name, email, password });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    if (mode === "signin") {
      const { error } = await supabase!.auth.signInWithPassword({ email: parsed.data.email, password });
      setBusy(false);
      if (error) return setFormError("That email and password don't match. Please try again.");
      router.replace("/(tabs)");
    } else {
      const { error } = await supabase!.auth.signUp({
        email: parsed.data.email,
        password,
        options: { data: { display_name: name.trim() }, emailRedirectTo: "lluvia://auth/callback" },
      });
      setBusy(false);
      if (error) return setFormError("We couldn't create your account right now. Please try again.");
      setNotice(`We sent a confirmation link to ${parsed.data.email}. Confirm it, then sign in here.`);
      setMode("signin");
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", marginBottom: 28 }}>
            <LluviaMark size={96} />
            <Text style={styles.wordmark}>LLUVIA</Text>
          </View>
          <Text style={styles.title}>{mode === "signin" ? "Welcome back" : "Start your journey"}</Text>
          <Text style={styles.subtitle}>
            {mode === "signin" ? "Sign in to your private space." : "Free forever. No ads. Your space, your people."}
          </Text>

          {isDemoMode ? (
            <View style={{ gap: 16, marginTop: 24 }}>
              <View style={styles.note}>
                <Text style={styles.noteTitle}>Local demo mode</Text>
                <Text style={styles.noteBody}>
                  No Supabase project is configured, so real sign-in is unavailable. Explore with a fictional demo
                  account from your local API. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to enable
                  accounts.
                </Text>
              </View>
              <MetallicButton
                label="Enter demo workspace"
                style={{ alignSelf: "stretch" }}
                onPress={async () => {
                  await startDemoSession();
                  router.replace("/(tabs)");
                }}
              />
            </View>
          ) : (
            <View style={{ gap: 16, marginTop: 24 }}>
              {notice ? <Text style={styles.noticeText} accessibilityLiveRegion="polite">{notice}</Text> : null}
              {formError ? <Text style={styles.error} accessibilityLiveRegion="assertive">{formError}</Text> : null}
              {mode === "signup" && (
                <Field label="What should we call you?" value={name} onChangeText={setName} autoComplete="name"
                  textContentType="givenName" error={errors.display_name} />
              )}
              <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
                autoComplete="email" textContentType="emailAddress" error={errors.email} />
              <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                textContentType={mode === "signin" ? "password" : "newPassword"} error={errors.password} />
              <MetallicButton label={mode === "signin" ? "Sign in" : "Create account"} busy={busy} onPress={submit}
                style={{ alignSelf: "stretch" }} />
              <SecondaryButton
                label={mode === "signin" ? "New to LLUVIA? Create an account" : "Already have an account? Sign in"}
                onPress={() => { setMode(mode === "signin" ? "signup" : "signin"); setErrors({}); setFormError(null); }}
              />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  scroll: { padding: 24, paddingTop: 40 },
  wordmark: { marginTop: 10, fontFamily: theme.fonts.display, fontSize: 30, letterSpacing: 4, color: "#A4133C" },
  title: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.deepBurgundy },
  subtitle: { marginTop: 4, fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.mutedRose },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  input: {
    minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    paddingHorizontal: 16, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
  error: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.metallicRuby },
  note: { borderRadius: 14, borderWidth: 1, borderColor: "rgba(197,138,130,0.5)", backgroundColor: theme.colors.softBlush, padding: 16, gap: 4 },
  noteTitle: { fontFamily: theme.fonts.semibold, color: theme.colors.deepBurgundy },
  noteBody: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.deepBurgundy },
  noticeText: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.deepBurgundy, backgroundColor: theme.colors.softBlush, padding: 12, borderRadius: 10 },
});
