import { Redirect, Tabs } from "expo-router";
import { useEffect } from "react";

import { useAuth } from "@/auth";
import { useEntitlement } from "@/entitlements";
import { FloatingTabBar } from "@/ui/FloatingTabBar";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useLook, useTheme } from "@/theme";

export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { onboarded } = useAuth();
  const { needsName } = useProfile();
  const { allowDark } = useLook();
  const dark = useEntitlement("darkMode");

  // When Plus ends the app goes back to light. No answer yet changes nothing.
  useEffect(() => {
    if (dark.loaded) allowDark(dark.allowed);
  }, [dark.loaded, dark.allowed, allowDark]);

  // First launch goes through onboarding once; after that, straight to Home.
  if (!onboarded) return <Redirect href="/onboarding/region" />;
  if (needsName) return <Redirect href="/onboarding/name" />;

  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.washi } }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t("tabs.home"), tabBarAccessibilityLabel: t("tabs.home") }}
      />
      <Tabs.Screen
        name="explore"
        options={{ title: t("tabs.explore"), tabBarAccessibilityLabel: t("tabs.explore") }}
      />
      <Tabs.Screen
        name="feed"
        options={{ title: t("tabs.feed"), tabBarAccessibilityLabel: t("tabs.feed") }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: t("tabs.profile"), tabBarAccessibilityLabel: t("tabs.profile") }}
      />
    </Tabs>
  );
}
