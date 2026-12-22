import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { localFirst } from "@/local/localFirst";
import { AskBanner } from "@/ask/AskBanner";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTrialEndedOnce } from "@/plans/trialEnded";
import { StampBoard } from "@/stamps/StampBoard";
import { useTheme } from "@/theme";
import { PhotoCredits } from "@/photos/PlacePhoto";
import { useCityPhotos } from "@/photos/useCityPhotos";
import { useProfile } from "@/profile";
import { Passport } from "@/trips/Passport";
import { partitionTrips, todayIso, type Trip } from "@/trips/summary";
import { TripCard } from "@/trips/TripCard";
import { useTripGlance } from "@/trips/useTripGlance";
import {
  Avatar,
  Button,
  Card,
  Float,
  IconButton,
  ListGroup,
  ListRow,
  RiseIn,
  Scene,
  Seal,
  Sheet,
  Text,
  Tiles,
  type SceneName,
} from "@/ui";
import { Icon } from "@/ui/icons";

export default function HomeScreen() {
  const { t } = useTranslation();
  const { colors, hitArea, radius } = useTheme();
  const { api } = useAuth();
  const router = useRouter();
  const { locale, displayName: name, avatarSeed } = useProfile();
  const [trips, setTrips] = useState<Trip[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [quickId, setQuickId] = useState<string | undefined>();
  const [choosing, setChoosing] = useState(false);
  useTrialEndedOnce();
  const cityPhoto = useCityPhotos();

  const load = useCallback(async () => {
    try {
      await localFirst(
        "trips",
        async () => (await api.unwrap(api.GET("/v1/trips"))).trips,
        (list) => {
          setTrips(list);
          setFailed(false);
        },
      );
    } catch {
      setFailed(true);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const today = todayIso();
  const { upcoming, past } = partitionTrips(trips ?? [], today);
  const empty = trips !== undefined && trips.length === 0;
  const [next, ...later] = upcoming;
  const glance = useTripGlance(next);
  const quickTrips = upcoming.filter((trip) => trip.role !== "viewer");
  const quick = quickTrips.find((trip) => trip.id === quickId) ?? quickTrips[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "goodMorning" : hour < 18 ? "goodAfternoon" : "goodEvening";

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.washi }}
      accessibilityLabel={t("tabs.home")}
    >
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 18 }}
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
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text variant="accent" style={{ fontSize: 30 }}>
              {t("home.brand")}
            </Text>
            <Float>
              <Seal size={24} />
            </Float>
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <IconButton
              accessibilityLabel={t("home.inboxButton")}
              variant="secondary"
              onPress={() => router.push("/inbox")}
              style={{ borderRadius: radius.pill }}
            >
              <Icon name="bell" color={colors.ink} />
            </IconButton>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("home.profileButton")}
              onPress={() => router.push("/profile")}
              style={{
                width: hitArea.min,
                height: hitArea.min,
                borderRadius: hitArea.min / 2,
              }}
            >
              <Avatar seed={avatarSeed} size={hitArea.min} />
            </Pressable>
          </View>
        </View>

        <RiseIn style={{ gap: 4 }}>
          <Text variant="accent" color="muted" style={{ fontSize: 22 }}>
            {name ? t(`home.${greeting}Named`, { name }) : t(`home.${greeting}`)}
          </Text>
          <Text variant="display" heading style={{ fontSize: 38, lineHeight: 40 }}>
            {empty
              ? t("home.emptyTitle")
              : upcoming.length > 1
                ? t("home.tripsOnTheGo", { count: upcoming.length })
                : t("home.whereNext")}
          </Text>
        </RiseIn>

        <RiseIn delay={80}>
          <StampBoard />
        </RiseIn>

        {trips === undefined && !failed ? <Text color="muted">{t("home.loading")}</Text> : null}
        {failed && trips === undefined ? (
          <Card>
            <Text accessibilityLiveRegion="polite">{t("home.loadError")}</Text>
            <Button label={t("home.retry")} variant="secondary" onPress={() => void load()} />
          </Card>
        ) : null}

        {empty ? (
          <RiseIn
            delay={140}
            style={{ backgroundColor: colors.surface, borderRadius: 28, overflow: "hidden" }}
          >
            <Scene name="bay" height={150} ground={colors.surface} />
            <View style={{ padding: 20, paddingTop: 8, gap: 6 }}>
              <Text variant="title" heading>
                {t("home.emptyPlanTitle")}
              </Text>
              <Text color="muted">{t("home.emptyPlanBody")}</Text>
              <Button
                label={t("home.newTrip")}
                icon="plus"
                fullWidth
                style={{ marginTop: 10 }}
                onPress={() => router.push("/trips/new")}
              />
            </View>
          </RiseIn>
        ) : null}
        {empty ? (
          <RiseIn delay={200}>
            <ListGroup>
              <ListRow
                label={t("demo.open")}
                detail={t("home.sampleBody")}
                icon="play"
                tint={colors.gold}
                onPress={() => router.push("/demo")}
              />
            </ListGroup>
          </RiseIn>
        ) : null}

        {next ? (
          <RiseIn delay={140}>
            <TripCard
              trip={next}
              locale={locale}
              today={today}
              photo={cityPhoto(next.destinations)}
              glance={glance}
              featured
            />
          </RiseIn>
        ) : null}
        {next && next.role !== "viewer" ? (
          <RiseIn delay={200}>
            <AskBanner tripId={next.id} tripTitle={next.title} />
          </RiseIn>
        ) : null}
        {quick ? (
          <View style={{ gap: 12 }}>
            {quickTrips.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("home.quickAdd", { trip: quick.title })}
                accessibilityHint={t("home.quickChoose")}
                onPress={() => setChoosing(true)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  alignSelf: "flex-start",
                  gap: 6,
                  minHeight: hitArea.min,
                }}
              >
                <Text variant="caption" style={{ flexShrink: 1 }}>
                  {t("home.quickAdd", { trip: quick.title })}
                </Text>
                <Icon name="down" size={14} color={colors.muted} />
              </Pressable>
            ) : (
              <Text variant="caption">{t("home.quickAdd", { trip: quick.title })}</Text>
            )}
            <Tiles
              tiles={(
                [
                  ["place", `/trips/${quick.id}/add-place`, "pin"],
                  ["booking", `/trips/${quick.id}/add-booking`, "ticket"],
                  ["todo", `/trips/${quick.id}`, "todo"],
                  ["expense", `/trips/${quick.id}/add-expense`, "wallet"],
                ] as const
              ).map(([key, href, icon]) => ({
                key,
                icon,
                label: t(`home.quick.${key}Short`),
                accessibilityLabel: t(`home.quick.${key}`, { trip: quick.title }),
                onPress: () => router.push(href as never),
              }))}
            />
          </View>
        ) : null}
        {later.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text variant="title" heading>
              {t("home.upcoming")}
            </Text>
            {later.map((trip, i) => (
              <RiseIn key={trip.id} delay={260 + i * 60}>
                <TripCard
                  trip={trip}
                  locale={locale}
                  today={today}
                  photo={cityPhoto(trip.destinations)}
                  tilt={i % 2 ? 4 : -4}
                />
              </RiseIn>
            ))}
          </View>
        ) : null}
        {past.length > 0 ? (
          <Passport trips={past} locale={locale} photo={(trip) => cityPhoto(trip.destinations)} />
        ) : null}

        {trips ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {empty ? null : (
              <DoorCard
                label={t("home.newTrip")}
                scene="road"
                onPress={() => router.push("/trips/new")}
              />
            )}
            <DoorCard
              label={t("home.joinTrip")}
              scene="camp"
              onPress={() => router.push("/join")}
            />
          </View>
        ) : null}
        <PhotoCredits
          photos={[...later, ...past].map((trip) => ({
            name: trip.title,
            photo: cityPhoto(trip.destinations),
          }))}
        />
      </ScrollView>
      <Sheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        title={t("home.quickChoose")}
        closeLabel={t("home.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <ListGroup>
          {quickTrips.map((trip) => (
            <ListRow
              key={trip.id}
              label={trip.title}
              icon="flag"
              selected={trip.id === quick?.id}
              onPress={() => {
                setQuickId(trip.id);
                setChoosing(false);
              }}
            />
          ))}
        </ListGroup>
      </Sheet>
    </SafeAreaView>
  );
}

/** A small drawn card that opens a way to start: a new trip, or one a friend planned. */
function DoorCard({
  label,
  scene,
  onPress,
}: {
  label: string;
  scene: SceneName;
  onPress: () => void;
}) {
  const { colors, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: 140,
        borderRadius: radius.card,
        overflow: "hidden",
        backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Scene name={scene} height={84} ground={colors.surface} />
      <Text variant="bodyStrong" style={{ textAlign: "center", padding: 12, paddingTop: 6 }}>
        {label}
      </Text>
    </Pressable>
  );
}
