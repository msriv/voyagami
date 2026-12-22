import { formatDate, formatMoney } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { isoToDate, todayIso } from "@/trips/summary";
import { type Need, useInbox } from "@/trips/useInbox";
import { WhatChanged } from "@/trips/WhatChanged";
import { Button, Card, IconButton, ScreenHeader, Text } from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

const LOOK = {
  vote: { icon: "poll", ground: "indigo", ink: "white", page: "/polls" },
  owe: { icon: "wallet", ground: "gold", ink: "ink", page: "/settle" },
  task: { icon: "todo", ground: "matcha", ink: "ink", page: "" },
} as const satisfies Record<Need["kind"], { icon: IconName } & Record<string, string>>;

/** What needs me and what the crew changed, over all my trips. The bell on Home opens it. */
export default function InboxScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { locale, userId } = useProfile();
  const router = useRouter();
  const { state, load } = useInbox(userId);
  const [refreshing, setRefreshing] = useState(false);
  const inbox = state.kind === "ready" ? state.inbox : undefined;
  const day = (at: Date) => formatDate(at, locale, { timeZone: "UTC" });

  function words(n: Need): { title: string; detail: string } {
    if (n.kind === "vote") {
      return {
        title: t("inbox.vote", { question: n.poll.question }),
        detail: [
          n.trip.title,
          n.poll.closesAt
            ? t("inbox.closes", { date: formatDate(new Date(n.poll.closesAt), locale) })
            : t("inbox.voted", { count: n.poll.voters }),
        ].join(" · "),
      };
    }
    if (n.kind === "owe") {
      const to = inbox?.crew.find((m) => m.uid === n.toUid)?.displayName || t("members.former");
      return {
        title: t("inbox.owe", {
          name: to,
          amount: formatMoney(n.amountMinor, n.currency, locale),
        }),
        detail: n.trip.title,
      };
    }
    const due = n.task.dueOn;
    return {
      title: n.task.title,
      detail: [
        n.trip.title,
        due
          ? t(due < todayIso() ? "tasks.wasDue" : "tasks.due", { date: day(isoToDate(due)) })
          : t("tasks.heading"),
      ].join(" · "),
    };
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <ScreenHeader
          title={t("inbox.title")}
          backLabel={t("inbox.back")}
          onBack={() => router.back()}
          scene="mailbox"
          actions={
            <IconButton
              accessibilityLabel={t("inbox.settings")}
              variant="secondary"
              onPress={() => router.push("/notifications")}
              style={{ borderRadius: radius.pill }}
            >
              <Icon name="sliders" color={colors.ink} />
            </IconButton>
          }
        />

        {state.kind === "loading" ? <Text color="muted">{t("inbox.loading")}</Text> : null}
        {state.kind === "error" ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("inbox.loadError")}</Text>
            <Button label={t("inbox.retry")} variant="secondary" onPress={() => void load()} />
          </Card>
        ) : null}

        {inbox && inbox.needs.length > 0 ? (
          <>
            <Text variant="title" heading>
              {t("inbox.needsYou", { count: inbox.needs.length })}
            </Text>
            {inbox.needs.map((n) => {
              const look = LOOK[n.kind];
              const { title, detail } = words(n);
              return (
                <Pressable
                  key={n.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${title}, ${detail}`}
                  onPress={() => router.push(`/trips/${n.trip.id}${look.page}` as never)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    padding: 14,
                    borderRadius: radius.card,
                    borderWidth: 2,
                    borderColor: colors.vermilion,
                    backgroundColor: colors.surface,
                  }}
                >
                  <View
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 13,
                      backgroundColor: colors[look.ground],
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon name={look.icon} size={20} color={colors[look.ink]} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong">{title}</Text>
                    <Text variant="caption">{detail}</Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        ) : null}

        {inbox && inbox.updates.length > 0 ? (
          <>
            <Text variant="title" heading style={{ marginTop: 6 }}>
              {t("inbox.updates")}
            </Text>
            <WhatChanged
              activity={inbox.updates}
              crew={inbox.crew}
              me={userId ?? ""}
              locale={locale}
            />
          </>
        ) : null}

        {inbox && inbox.needs.length === 0 ? (
          <Text color="muted">
            {t(inbox.updates.length > 0 ? "inbox.nothingNeeded" : "inbox.empty")}
          </Text>
        ) : null}
        {inbox ? <Text variant="caption">{t("inbox.note")}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
