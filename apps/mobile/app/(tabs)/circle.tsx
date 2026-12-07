import { InDevelopment } from "@/components/InDevelopment";

export default function CircleScreen() {
  return (
    <InDevelopment
      icon="people-outline"
      module="My Circle"
      tagline="Remember the people who matter."
      summary="Keep birthdays, anniversaries and the little things about everyone you love — whether or not they use LLUVIA."
      phase={2}
      plannedActions={[
        "Create Contact",
        "Import from Phone Contacts — with a clear permission explanation, selection, duplicate check and preview",
        "Groups, favourites and relationship profiles",
        "Occasions with timezone-aware reminders",
      ]}
    />
  );
}
