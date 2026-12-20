import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { Card } from "@/components/ui";
import { errorMessage } from "@/lib/circle";
import { useBooks } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function BooksScreen() {
  const router = useRouter();
  const books = useBooks();
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Memory books" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 64 }}>
        <Text style={formStyles.body}>Read your memory books here. Making and editing books, and saving them as PDF, is on the web.</Text>
        {books.isError && <Banner tone="error" text={errorMessage(books.error)} />}
        {books.data?.length === 0 && <Text style={formStyles.muted}>No books yet.</Text>}
        {books.data?.map((b) => (
          <Pressable key={b.id} onPress={() => router.push({ pathname: "/books/[id]", params: { id: b.id } })} accessibilityRole="button">
            <Card style={{ gap: 4 }}>
              <Text style={styles.title}>{b.title}</Text>
              {b.subtitle ? <Text style={formStyles.muted}>{b.subtitle}</Text> : null}
              <Text style={formStyles.muted}>{b.chapters.length} chapters · {b.entry_count} entries</Text>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { fontFamily: theme.fonts.display, fontSize: 20, color: theme.colors.deepBurgundy },
});
