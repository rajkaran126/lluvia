import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useRef } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { ContactCreate } from "@lluvia/contracts";
import { MobileContactForm, emptyMobileDraft } from "@/components/ContactForm";
import { ScreenHeader } from "@/components/form";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCircle, keys } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function NewContactScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  // Same key for retries of the same details, so a dropped connection can't create two copies.
  const key = useRef(newIdempotencyKey());
  const last = useRef("");
  const create = useMutation({
    mutationFn: (p: ContactCreate) => {
      const body = JSON.stringify(p);
      if (body !== last.current) { key.current = newIdempotencyKey(); last.current = body; }
      return api.contacts.create(p, key.current);
    },
    onSuccess: (c) => {
      qc.setQueryData(keys.contact(c.id), c);
      void invalidateCircle(qc);
      router.replace({ pathname: "/contact/[id]", params: { id: c.id, created: "1" } });
    },
  });
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScreenHeader title="Create Contact" />
      <MobileContactForm initial={emptyMobileDraft()} withDates submitLabel="Save contact" submitting={create.isPending}
        serverError={errorMessage(create.error)} onSubmit={(p) => create.mutate(p)} />
    </SafeAreaView>
  );
}
