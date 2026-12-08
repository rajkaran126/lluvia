import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { Tabs } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";
import { Platform, type ColorValue } from "react-native";
import { api } from "@/lib/api";
import { usePushTaps } from "@/lib/push";
import { theme } from "@/lib/theme";
import { useJournalSyncBridge } from "@/lib/useJournalSync";

const DEVICE_KEY = "lluvia.device.id";

function useRegisterDevice() {
  useEffect(() => {
    (async () => {
      if (Platform.OS !== "ios" && Platform.OS !== "android") return;
      if (await SecureStore.getItemAsync(DEVICE_KEY)) return;
      try {
        const device = await api.devices.register({
          platform: Platform.OS,
          device_name: Device.deviceName || Device.modelName || (Platform.OS === "ios" ? "iPhone" : "Android phone"),
          app_version: Constants.expoConfig?.version ?? "0.0.0",
        });
        await SecureStore.setItemAsync(DEVICE_KEY, device.id);
      } catch {
        // Retried on next launch; registration is not required to use the app.
      }
    })();
  }, []);
}

type IconName = React.ComponentProps<typeof Ionicons>["name"];
const tabIcon = (outline: IconName, filled: IconName) =>
  ({ color, focused }: { color: ColorValue | null; focused: boolean }) => (
    <Ionicons name={focused ? filled : outline} size={24} color={(color ?? theme.colors.mutedRose) as string} />
  );

export default function TabsLayout() {
  useRegisterDevice();
  usePushTaps();
  useJournalSyncBridge();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.metallicCrimson,
        tabBarInactiveTintColor: theme.colors.mutedRose,
        tabBarLabelStyle: { fontFamily: theme.fonts.medium, fontSize: 12 },
        tabBarStyle: { backgroundColor: "rgba(255,255,255,0.97)", borderTopColor: "rgba(121,81,94,0.12)" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: tabIcon("home-outline", "home") }} />
      <Tabs.Screen name="circle" options={{ title: "Circle", tabBarIcon: tabIcon("people-outline", "people") }} />
      <Tabs.Screen name="create" options={{ title: "Create", tabBarIcon: tabIcon("add-circle-outline", "add-circle") }} />
      <Tabs.Screen name="journal" options={{ title: "Journal", tabBarIcon: tabIcon("book-outline", "book") }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: tabIcon("person-outline", "person") }} />
    </Tabs>
  );
}
