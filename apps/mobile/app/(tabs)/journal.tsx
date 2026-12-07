import { InDevelopment } from "@/components/InDevelopment";

export default function JournalScreen() {
  return (
    <InDevelopment
      icon="book-outline"
      module="My Journal"
      tagline="Some moments are meant just for you."
      summary="A calm, private diary that works offline, with photos, voice notes and mood tracking. AI stays off unless you turn it on."
      phase={3}
      plannedActions={[
        "Daily, gratitude, dream and travel entries",
        "Photo and voice diary",
        "Mood calendar — your words, never a diagnosis",
        "Private letters and letters to your future self",
        "Biometric lock and the client-side encrypted Private Vault",
      ]}
    />
  );
}
