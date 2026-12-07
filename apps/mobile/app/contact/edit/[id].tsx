import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { isVersionConflict } from "@lluvia/api-client";
import type { ContactDetail, ContactUpdate } from "@lluvia/contracts";
import { MobileContactForm, buildMobilePayload, draftFromDetail } from "@/components/ContactForm";
import { Banner, ScreenHeader } from "@/components/form";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCircle, keys, useContact } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function EditContactScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const contact = useContact(id);
  // Pinned when the form opens: background refreshes must not move it (spec §10).
  const [base, setBase] = useState<{ version: number; fields: Record<string, unknown> } | null>(null);
  const [conflict, setConflict] = useState(false);
  if (contact.data && !base) {
    setBase({ version: contact.data.version, fields: (buildMobilePayload(draftFromDetail(contact.data), false).payload ?? {}) as Record<string, unknown> });
  }

  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api.contacts.update(id, { ...(patch as Omit<ContactUpdate, "version">), version: base!.version }),
    onSuccess: (c) => {
      qc.setQueryData(keys.contact(id), c);
      void invalidateCircle(qc);
      router.back();
    },
    onError: (err) => {
      if (isVersionConflict(err)) {
        const current = err.details.current as ContactDetail;
        qc.setQueryData(keys.contact(id), current);
        setBase((b) => (b ? { ...b, version: current.version } : b));
        setConflict(true);
      }
    },
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScreenHeader title="Edit contact" />
      {conflict && (
        <Banner tone="info" text="This person was changed on another device while you were editing. Your edits are still here — save again to apply just what you changed on top of the latest version." />
      )}
      {!contact.data || !base ? (
        <ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 40 }} />
      ) : (
        <MobileContactForm initial={draftFromDetail(contact.data)} withDates={false} submitLabel="Save changes"
          submitting={save.isPending} serverError={conflict ? null : errorMessage(save.error)}
          onSubmit={(p) => {
            // Send only what changed, so edits made elsewhere to other details are kept.
            const patch = Object.fromEntries(Object.entries(p).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base.fields[k])));
            if (Object.keys(patch).length === 0) router.back();
            else save.mutate(patch);
          }} />
      )}
    </SafeAreaView>
  );
}
