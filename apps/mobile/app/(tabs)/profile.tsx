import { regionName } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { createElement, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth";
import { SavedOnPhone } from "@/local/SavedOnPhone";
import { useTranslation } from "@/i18n";
import { usePlanGate } from "@/plans/usePlanGate";
import { useProfile } from "@/profile";
import { LOOKS, useLook, useTheme } from "@/theme";
import { useTour } from "@/tour/Tour";
import { Avatar, IconButton, ListGroup, ListRow, Scene, Text } from "@/ui";
import { Icon } from "@/ui/icons";

export default function ProfileScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { signOut, resetDevice } = useAuth();
  const { region, currency, locale, units, displayName, avatarSeed } = useProfile();
  const router = useRouter();
  const tour = useTour();
  const { look, setLook } = useLook();
  const dark = usePlanGate("darkMode");
  const [choosing, setChoosing] = useState(false);
  // On a plan without dark mode the app is light, whatever was chosen before.
  const shown = dark.loaded && !dark.allowed ? "light" : look;
  const replayTour = () => {
    tour.restart();
    router.replace("/");
  };
  const home = region ? regionName(region, locale) : t("onboarding.region.notSet");
  const name = displayName || t("profile.traveller");
  const unitLine = [
    t(`profile.unit_${units.distance}`),
    t(`profile.unit_${units.temperature}`),
    t(`profile.unit_${units.clock}`),
  ].join(" · ");
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.washi }}
      accessibilityLabel={t("tabs.profile")}
    >
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Avatar seed={avatarSeed} size={72} />
          <Text variant="title" heading style={{ flex: 1 }}>
            {name}
          </Text>
          <IconButton
            accessibilityLabel={t("profile.editName")}
            variant="secondary"
            onPress={() => router.push("/onboarding/name")}
          >
            <Icon name="pencil" color={colors.ink} />
          </IconButton>
        </View>

        {/* For testing only. The bundler leaves it out of every other build, and CI checks that. */}
        {process.env.EXPO_PUBLIC_TEST_PEOPLE === "1"
          ? createElement(
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              (require("@/dev/ViewAs") as typeof import("@/dev/ViewAs")).ViewAs,
            )
          : null}

        <ListGroup title={t("profile.sectionHome")}>
          <ListRow
            label={home}
            detail={[t("profile.homeRegion"), currency].filter(Boolean).join(" · ")}
            accessibilityLabel={[t("onboarding.region.change"), home, currency]
              .filter(Boolean)
              .join(", ")}
            icon="home"
            onPress={() => router.push("/onboarding/region")}
          />
          <ListRow
            label={t("profile.style")}
            detail={t("profile.styleNote")}
            icon="heart"
            onPress={() => router.push("/onboarding/style?edit=1")}
          />
          <ListRow label={t("profile.units")} detail={unitLine} icon="compass" tint={colors.gold} />
        </ListGroup>

        <ListGroup title={t("profile.sectionApp")}>
          <ListRow
            label={t("profile.plan")}
            icon="crown"
            tint={colors.gold}
            onPress={() => router.push("/plans")}
          />
          <ListRow
            label={t("profile.look.title")}
            detail={t(`profile.look.${shown}`)}
            icon="sun"
            onPress={() => setChoosing((v) => !v)}
          />
          {choosing
            ? LOOKS.map((l) => (
                <ListRow
                  key={l}
                  label={t(`profile.look.${l}`)}
                  start={<View style={{ width: 40 }} />}
                  icon="sun"
                  selected={l === shown}
                  onPress={() => (l === "light" ? setLook(l) : dark.run(() => setLook(l)))}
                />
              ))
            : null}
          <ListRow
            label={t("profile.notifications")}
            icon="bell"
            onPress={() => router.push("/notifications")}
          />
          <ListRow
            label={t("profile.privacy")}
            icon="lock"
            tint={colors.gold}
            onPress={() => router.push("/privacy")}
          />
          <ListRow label={t("profile.help")} icon="help" onPress={() => router.push("/help")} />
          <ListRow label={t("tour.replay")} icon="play" tint={colors.gold} onPress={replayTour} />
        </ListGroup>

        <ListGroup title={t("profile.sectionData")}>
          <ListRow label={t("profile.dataRegion")} detail={t("profile.dataNote")} icon="globe" />
          <SavedOnPhone />
        </ListGroup>

        <ListGroup>
          <ListRow label={t("profile.signOut")} icon="signOut" onPress={() => void signOut()} />
          <ListRow
            label={t("profile.resetApp")}
            icon="refresh"
            tint={colors.gold}
            onPress={() => void resetDevice()}
          />
        </ListGroup>
        <View style={{ marginHorizontal: -20, marginBottom: -20 }}>
          <Scene name="balloon" height={130} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
