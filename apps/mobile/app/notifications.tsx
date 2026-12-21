import { formatTime } from "@voyagami/locale";
import { getCalendars } from "expo-localization";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Card, Chip, ListGroup, ListRow, ScreenHeader, Text } from "@/ui";
import { track } from "@/analytics/track";

const KINDS = [
  "memberJoined",
  "stopAdded",
  "pollCreated",
  "expenseAdded",
  "meetPoint",
  "trialEnding",
] as const;
const KIND_ICONS: Record<(typeof KINDS)[number], IconName> = {
  memberJoined: "people",
  stopAdded: "pin",
  pollCreated: "poll",
  expenseAdded: "wallet",
  meetPoint: "flag",
  trialEnding: "crown",
};
const STARTS = ["21:00", "22:00", "23:00"] as const;
const ENDS = ["06:00", "07:00", "08:00"] as const;
const DEFAULT_QUIET = { enabled: false, start: "22:00", end: "07:00" };
import { type IconName } from "@/ui/icons";

type Settings = Record<string, boolean>;
type Quiet = components["schemas"]["QuietHours"];
type Update = components["schemas"]["MeUpdate"];
type TripRow = { id: string; title: string };

/** The phone's IANA time zone, so the server can read quiet hours in it. */
function phoneTimeZone(): string | undefined {
  return getCalendars()[0]?.timeZone ?? undefined;
}

/**
 * Push settings: one master switch, one per kind, quiet hours and per-trip mute. A missing
 * kind means on.
 */
export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const { locale, units } = useProfile();
  const router = useRouter();
  const [settings, setSettings] = useState<Settings>({});
  const [quiet, setQuiet] = useState<Quiet>(DEFAULT_QUIET);
  const [muted, setMuted] = useState<string[]>([]);
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    void api
      .unwrap(api.GET("/v1/me"))
      .then((me) => {
        setSettings(me.notifications ?? {});
        setQuiet(me.quietHours ?? DEFAULT_QUIET);
        setMuted(me.mutedTrips ?? []);
      })
      .catch(() => undefined);
    void api
      .unwrap(api.GET("/v1/trips"))
      .then((r) => setTrips(r.trips.map((trip) => ({ id: trip.id, title: trip.title }))))
      .catch(() => undefined);
  }, [api]);

  const isOn = (key: string) => settings[key] !== false;

  /** Applies a change at once, saves it, and puts the old state back if saving fails. */
  const save = useCallback(
    async (body: Update, apply: () => void, undo: () => void) => {
      apply();
      setError(undefined);
      try {
        await api.unwrap(api.PATCH("/v1/me", { body }));
        return true;
      } catch (e) {
        undo();
        setError(
          t(
            e instanceof NetworkError
              ? "notificationSettings.offline"
              : "notificationSettings.saveFailed",
          ),
        );
        return false;
      }
    },
    [api, t],
  );

  const toggle = (key: string) => {
    const before = settings;
    const next = { ...settings, [key]: !isOn(key) };
    void save(
      { notifications: next },
      () => setSettings(next),
      () => setSettings(before),
    ).then((ok) => {
      if (ok) track("notification_setting_changed", { kind: key, enabled: next[key] !== false });
    });
  };

  const changeQuiet = (next: Quiet) => {
    const before = quiet;
    const timeZone = phoneTimeZone();
    void save(
      { quietHours: next, ...(timeZone ? { timeZone } : null) },
      () => setQuiet(next),
      () => setQuiet(before),
    );
  };

  const toggleTrip = (id: string) => {
    const before = muted;
    const next = muted.includes(id) ? muted.filter((m) => m !== id) : [...muted, id];
    void save(
      { mutedTrips: next },
      () => setMuted(next),
      () => setMuted(before),
    );
  };

  const clock = (hhmm: string) =>
    formatTime(new Date(`1970-01-01T${hhmm}:00Z`), locale, { timeZone: "UTC", clock: units.clock });

  const row = (key: string, icon: IconName, label: string, disabled = false) => (
    <ListRow
      key={key}
      label={label}
      icon={icon}
      {...(icon === "bell" ? { tint: colors.gold } : null)}
      on={isOn(key)}
      disabled={disabled}
      onPress={() => toggle(key)}
    />
  );

  const timeChoices = (
    caption: string,
    options: readonly string[],
    value: string,
    pick: (v: string) => Quiet,
  ) => (
    <View style={{ gap: 6 }}>
      <Text variant="caption">{caption}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((o) => (
          <Chip
            key={o}
            label={clock(o)}
            accessibilityLabel={`${caption}: ${clock(o)}`}
            selected={value === o}
            onPress={() => changeQuiet(pick(o))}
          />
        ))}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("notificationSettings.title")}
          backLabel={t("notificationSettings.back")}
          onBack={() => router.back()}
          scene="mailbox"
        />
        <Text color="muted">{t("notificationSettings.intro")}</Text>
        <ListGroup>
          {row("all", "bell", t("notificationSettings.all"))}
          {KINDS.map((k) =>
            row(k, KIND_ICONS[k], t(`notificationSettings.kinds.${k}`), !isOn("all")),
          )}
        </ListGroup>

        <Card style={{ gap: 12, padding: 0, paddingBottom: quiet.enabled ? 16 : 0 }}>
          <ListRow
            label={t("notificationSettings.quietTitle")}
            accessibilityLabel={t("notificationSettings.quietTitle")}
            detail={t("notificationSettings.quietBody")}
            icon="clock"
            on={quiet.enabled}
            onPress={() => changeQuiet({ ...quiet, enabled: !quiet.enabled })}
          />
          {quiet.enabled ? (
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
              {timeChoices(t("notificationSettings.quietStart"), STARTS, quiet.start, (start) => ({
                ...quiet,
                start,
              }))}
              {timeChoices(t("notificationSettings.quietEnd"), ENDS, quiet.end, (end) => ({
                ...quiet,
                end,
              }))}
            </View>
          ) : null}
        </Card>

        {trips.length > 0 ? (
          <View style={{ gap: 8 }}>
            <ListGroup title={t("notificationSettings.tripsTitle")}>
              {trips.map((trip) => (
                <ListRow
                  key={trip.id}
                  label={trip.title}
                  accessibilityLabel={trip.title}
                  icon="flag"
                  on={!muted.includes(trip.id)}
                  onPress={() => toggleTrip(trip.id)}
                />
              ))}
            </ListGroup>
            <Text variant="caption" style={{ paddingHorizontal: 4 }}>
              {t("notificationSettings.tripsBody")}
            </Text>
          </View>
        ) : null}

        {error ? (
          <Text color="vermilion" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
