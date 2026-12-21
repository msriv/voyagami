import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { SponsoredCard } from "@/sponsored/SponsoredCard";
import { useTheme } from "@/theme";
import { Button, Card, ListGroup, ListRow, ScreenHeader, Text } from "@/ui";

interface Link {
  partnerId: string;
  name: string;
  url: string;
}

type State =
  | { kind: "loading" }
  | { kind: "ready"; links: Link[] }
  | { kind: "noDestination" }
  | { kind: "error" };

/**
 * Where to stay: one button per booking partner. Tapping leaves the app for the partner's site;
 * nothing is booked or paid here. After booking, add the stay to Bookings.
 */
export default function StaysScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const { links } = await api.unwrap(
        api.GET("/v1/trips/{tripId}/stays/links", { params: { path: { tripId: id } } }),
      );
      setState({ kind: "ready", links });
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "bad_request"
          ? { kind: "noDestination" }
          : { kind: "error" },
      );
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (link: Link) => {
    // Counting the tap is best effort: it must never stop the person leaving for the partner.
    void api
      .POST("/v1/trips/{tripId}/stays/clicks", {
        params: { path: { tripId: id } },
        body: { partnerId: link.partnerId },
      })
      .catch(() => undefined);
    void Linking.openURL(link.url);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("stays.title")}
          backLabel={t("stays.back")}
          onBack={() => router.back()}
          scene="inn"
        />

        <Text>{t("stays.note")}</Text>
        <SponsoredCard tripId={id} group="stay" />

        {state.kind === "loading" ? <Text color="muted">{t("stays.loading")}</Text> : null}
        {state.kind === "noDestination" ? (
          <Text accessibilityLiveRegion="polite">{t("stays.noDestination")}</Text>
        ) : null}
        {state.kind === "error" ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("stays.loadError")}</Text>
            <Button label={t("stays.retry")} variant="secondary" onPress={() => void load()} />
          </Card>
        ) : null}
        {state.kind === "ready" && state.links.length === 0 ? (
          <Text accessibilityLiveRegion="polite">{t("stays.none")}</Text>
        ) : null}
        {state.kind === "ready" ? (
          <ListGroup>
            {state.links.map((link) => (
              <ListRow
                key={link.partnerId}
                label={t("stays.openPartner", { name: link.name })}
                icon="open"
                tint={colors.gold}
                onPress={() => open(link)}
              />
            ))}
          </ListGroup>
        ) : null}

        <ListGroup title={t("stays.afterTitle")}>
          <ListRow
            label={t("stays.addBooking")}
            accessibilityLabel={t("stays.addBooking")}
            detail={t("stays.afterBody")}
            icon="bed"
            onPress={() => router.push(`/trips/${id}/add-booking`)}
          />
        </ListGroup>
      </ScrollView>
    </SafeAreaView>
  );
}
