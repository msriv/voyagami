import { formatDate } from "@voyagami/locale";
import { useRouter } from "expo-router";
import { Fragment } from "react";
import { Pressable, View } from "react-native";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, Text } from "@/ui";

import { ago } from "./ago";
import { isoToDate } from "./dates";

export type Activity = components["schemas"]["Activity"];

/** The page that shows the thing someone changed. */
export function activityHref(tripId: string, a: Activity): string {
  const trip = `/trips/${tripId}`;
  switch (a.kind) {
    case "stopAdded":
    case "stopMoved":
      return `${trip}/itinerary${a.date ? `?date=${a.date}` : ""}`;
    case "commentAdded":
      return a.targetId && a.targetId !== tripId
        ? `${trip}/comments?stopId=${encodeURIComponent(a.targetId)}&title=${encodeURIComponent(a.subject ?? "")}`
        : `${trip}/comments`;
    case "pollCreated":
      return `${trip}/polls`;
    case "expenseAdded":
      return `${trip}/money`;
    case "bookingAdded":
      return `${trip}/bookings`;
    case "meetPoint":
      return `${trip}/live`;
    case "memberJoined":
      return `${trip}/crew`;
    default:
      return trip;
  }
}

/** What the crew did, newest first, one line each. Pressing a line opens the thing. */
export function WhatChanged({
  activity,
  crew,
  me,
  locale,
}: {
  /** With the trip each change is in. A trip without a title is the one on screen. */
  activity: (Activity & { trip: { id: string; title?: string } })[];
  crew: components["schemas"]["Member"][];
  me: string;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors, radius, hitArea } = useTheme();
  const router = useRouter();
  if (activity.length === 0) return null;
  return (
    <View
      style={{ borderRadius: radius.card, paddingHorizontal: 14, backgroundColor: colors.surface }}
    >
      {activity.map((a, i) => {
        const actor = crew.find((m) => m.uid === a.actorUid);
        const name =
          a.actorUid === me ? t("activity.you") : actor?.displayName || t("members.former");
        const what = t(
          a.kind === "commentAdded" && !a.subject ? "activity.tripComment" : `activity.${a.kind}`,
          {
            subject: a.subject ?? "",
            date: a.date ? formatDate(isoToDate(a.date), locale, { timeZone: "UTC" }) : "",
          },
        );
        const when = [a.trip.title, ago(a.at, t, locale)].filter(Boolean).join(" · ");
        return (
          <Fragment key={a.id}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: colors.line }} /> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${name} ${what}, ${when}`}
              onPress={() => router.push(activityHref(a.trip.id, a) as never)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: hitArea.min + 12,
                paddingVertical: 10,
              }}
            >
              <Avatar seed={actor?.avatarSeed} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, lineHeight: 20 }}>
                  <Text variant="bodyStrong" style={{ fontSize: 14, lineHeight: 20 }}>
                    {name}
                  </Text>{" "}
                  {what}
                </Text>
                <Text variant="caption">{when}</Text>
              </View>
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
}
