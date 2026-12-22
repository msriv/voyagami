import * as Linking from "expo-linking";
import { getLocales } from "expo-localization";
import { track } from "@/analytics/track";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Share, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTripPlan } from "@/plans/useTripPlan";
import { useTheme } from "@/theme";
import type { Trip } from "@/trips/summary";
import { useTripChanges } from "@/trips/useTripChanges";
import { type Activity, WhatChanged } from "@/trips/WhatChanged";
import {
  Avatar,
  Button,
  Chip,
  IconButton,
  ListGroup,
  ListRow,
  QrCode,
  ScreenHeader,
  Sheet,
  Text,
  useLargeText,
  WavePattern,
} from "@/ui";
import { Icon, type IconName } from "@/ui/icons";

type Member = components["schemas"]["Member"];
type Invite = components["schemas"]["Invite"];

/** What is going on with the crew. Each part is missing until it is known, or when it can't be read. */
interface Going {
  polls?: number;
  tasks?: number;
  sharing?: number;
  activity?: Activity[];
}

type State =
  | { kind: "loading" }
  | { kind: "ready"; trip: Trip; members: Member[]; invites: Invite[]; me: string }
  | { kind: "notFound" }
  | { kind: "error" };

/** Who is on the trip, and (for the owner) the invite links that bring more people in. */
export default function CrewScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const large = useLargeText();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { plan } = useTripPlan(id);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [open, setOpen] = useState<Member | undefined>();
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState<Going>({});
  const [qr, setQr] = useState<{ link: string; code: string } | undefined>();
  const locale = getLocales()[0]?.languageTag ?? "en";

  /** The cards and the list of changes. The crew shows without them. */
  const loadGoing = useCallback(() => {
    const path = { params: { path: { tripId: id } } };
    const put = (part: Going) => setGoing((g) => ({ ...g, ...part }));
    const quiet = () => undefined;
    api
      .unwrap(api.GET("/v1/trips/{tripId}/polls", path))
      .then((r) => put({ polls: r.polls.filter((p) => p.status === "open").length }), quiet);
    api
      .unwrap(api.GET("/v1/trips/{tripId}/tasks", path))
      .then((r) => put({ tasks: r.tasks.filter((x) => !x.done).length }), quiet);
    api
      .unwrap(api.GET("/v1/trips/{tripId}/locations", path))
      .then((r) => put({ sharing: r.locations.length }), quiet);
    api
      .unwrap(api.GET("/v1/trips/{tripId}/activity", path))
      .then((r) => put({ activity: r.activity }), quiet);
  }, [api, id]);
  useTripChanges(id, loadGoing);

  const load = useCallback(async () => {
    try {
      const trip = await api.unwrap(
        api.GET("/v1/trips/{tripId}", { params: { path: { tripId: id } } }),
      );
      const [{ members }, me, invites] = await Promise.all([
        api.unwrap(api.GET("/v1/trips/{tripId}/members", { params: { path: { tripId: id } } })),
        api.unwrap(api.GET("/v1/me")),
        trip.role === "owner"
          ? api
              .unwrap(api.GET("/v1/trips/{tripId}/invites", { params: { path: { tripId: id } } }))
              .then((r) => r.invites)
          : Promise.resolve([] as Invite[]),
      ]);
      setState({ kind: "ready", trip, members, invites, me: me.id });
    } catch (e) {
      setState(
        e instanceof ApiError && e.code === "not_found" ? { kind: "notFound" } : { kind: "error" },
      );
    }
  }, [api, id]);

  useFocusEffect(
    useCallback(() => {
      void load();
      loadGoing();
    }, [load, loadGoing]),
  );

  const fail = (e: unknown) =>
    setError(t(e instanceof NetworkError ? "crew.errors.offline" : "crew.errors.generic"));

  const back = (
    <IconButton
      accessibilityLabel={t("crew.back")}
      variant="secondary"
      onPress={() => router.back()}
    >
      <Icon name="back" color={colors.ink} />
    </IconButton>
  );

  if (state.kind !== "ready") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi, padding: 20, gap: 16 }}>
        <View style={{ flexDirection: "row" }}>{back}</View>
        {state.kind === "loading" ? null : (
          <View style={{ gap: 12 }}>
            <Text>{state.kind === "notFound" ? t("crew.notFound") : t("crew.loadError")}</Text>
            {state.kind === "error" ? (
              <Button label={t("crew.retry")} variant="secondary" onPress={() => void load()} />
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { trip, members, invites, me } = state;
  const isOwner = trip.role === "owner";
  const active = members.filter((m) => m.status === "active");
  const liveInvites = invites.filter((i) => !i.revoked);

  /** Makes a link. The token is shown only now, so it goes straight to the share sheet or a QR code. */
  async function invite(as: "share_sheet" | "qr") {
    setBusy(true);
    setError(undefined);
    try {
      const { token } = await api.unwrap(
        api.POST("/v1/trips/{tripId}/invites", {
          params: { path: { tripId: id } },
          body: { role },
        }),
      );
      const link = Linking.createURL("join", { queryParams: { token } });
      track("invite_sent", { tripId: id, channel: as, role });
      if (as === "qr") setQr({ link, code: token });
      else {
        await Share.share({
          message: t("crew.shareMessage", { trip: trip.title, link, code: token }),
        });
      }
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(inv: Invite) {
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/invites/{inviteId}", {
          params: { path: { tripId: id, inviteId: inv.id } },
        }),
      );
      setState({ ...state, invites: invites.filter((i) => i.id !== inv.id) } as State);
    } catch (e) {
      fail(e);
    }
  }

  async function setMemberRole(member: Member, next: "editor" | "viewer") {
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/members/{uid}", {
          params: { path: { tripId: id, uid: member.uid } },
          body: { role: next },
        }),
      );
      track("crew_role_changed", { tripId: id, role: next });
      setState({
        ...state,
        members: members.map((m) => (m.uid === saved.uid ? saved : m)),
      } as State);
      setOpen(saved);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(member: Member) {
    setBusy(true);
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/members/{uid}", {
          params: { path: { tripId: id, uid: member.uid } },
        }),
      );
      setOpen(undefined);
      if (member.uid === me) router.replace("/");
      else await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <ScreenHeader
          title={t("crew.title")}
          subtitle={trip.title}
          backLabel={t("crew.back")}
          onBack={() => router.back()}
          scene="camp"
        />
        {plan === "pass" ? <Text>{t("crew.passNote")}</Text> : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}
        >
          {active.map((m) => {
            const name = m.displayName || t("members.former");
            const manage = m.role !== "owner" && (isOwner || m.uid === me);
            return (
              <Pressable
                key={m.uid}
                accessibilityRole={manage ? "button" : "text"}
                accessibilityLabel={
                  manage
                    ? t("crew.manageName", { name })
                    : `${m.uid === me ? t("crew.you", { name }) : name}, ${t(`trip.roles.${m.role}`)}`
                }
                disabled={!manage}
                onPress={() => {
                  setError(undefined);
                  setOpen(m);
                }}
                style={{ width: large ? 120 : 76, alignItems: "center", gap: 4 }}
              >
                <Avatar seed={m.avatarSeed} size={58} />
                <Text variant="bodyStrong" style={{ fontSize: 14, textAlign: "center" }}>
                  {m.uid === me ? t("crew.you", { name }) : name}
                </Text>
                <Text variant="caption" color={manage ? "indigo" : "muted"}>
                  {t(`trip.roles.${m.role}`)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <GoingCard
            label={t("crew.polls")}
            value={
              going.polls ? t("crew.going.polls", { count: going.polls }) : t("crew.going.noPolls")
            }
            icon="poll"
            fill="indigo"
            onPress={() => router.push(`/trips/${id}/polls`)}
          />
          <GoingCard
            label={t("tasks.heading")}
            value={
              going.tasks ? t("crew.going.tasks", { count: going.tasks }) : t("crew.going.noTasks")
            }
            icon="todo"
            fill="gold"
            onPress={() => router.push(`/trips/${id}`)}
          />
          <GoingCard
            label={t("crew.live")}
            value={
              going.sharing
                ? t("crew.going.sharing", { count: going.sharing })
                : t("crew.going.nobody")
            }
            icon="pin"
            fill="white"
            onPress={() => router.push(`/trips/${id}/live`)}
          />
          <GoingCard
            label={t("crew.chat")}
            value={t("crew.going.chat")}
            icon="chat"
            fill="matcha"
            onPress={() => router.push(`/trips/${id}/comments`)}
          />
        </View>

        {isOwner ? (
          <View
            style={{
              gap: 14,
              padding: 18,
              borderRadius: radius.card + 4,
              backgroundColor: colors.indigo,
              overflow: "hidden",
            }}
          >
            <WavePattern opacity={0.09} />
            <Text variant="title" color="white" heading>
              {t("crew.inviteHeading")}
            </Text>
            <View
              accessibilityRole="radiogroup"
              style={{ flexDirection: large ? "column" : "row", gap: 8 }}
            >
              {(["editor", "viewer"] as const).map((r) => (
                <Pressable
                  key={r}
                  accessibilityRole="radio"
                  accessibilityLabel={t(`crew.inviteAs.${r}`)}
                  accessibilityHint={t(`crew.roleHint.${r}`)}
                  accessibilityState={{ checked: r === role }}
                  onPress={() => setRole(r)}
                  style={{
                    ...(large ? null : { flex: 1 }),
                    gap: 2,
                    padding: 12,
                    borderRadius: 16,
                    borderWidth: 2,
                    borderColor: r === role ? colors.gold : "rgba(255,255,255,0.3)",
                  }}
                >
                  <Text variant="bodyStrong" color="white">
                    {t(`crew.inviteAs.${r}`)}
                  </Text>
                  <Text variant="caption" color="white">
                    {t(`crew.roleHint.${r}`)}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <Button
                label={t("crew.invite")}
                icon="share"
                variant="secondary"
                loading={busy}
                onPress={() => void invite("share_sheet")}
                style={{ flexGrow: 1, maxWidth: "100%" }}
              />
              <Button
                label={t("crew.qr.button")}
                variant="secondary"
                disabled={busy}
                onPress={() => void invite("qr")}
              />
            </View>
            {liveInvites.map((inv) => (
              <View key={inv.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text variant="caption" color="white" style={{ flex: 1 }}>
                  {t("crew.inviteLine", {
                    role: t(`trip.roles.${inv.role}`),
                    count: inv.useCount,
                  })}
                </Text>
                <IconButton
                  accessibilityLabel={t("crew.revokeFor", { role: t(`trip.roles.${inv.role}`) })}
                  onPress={() => void revoke(inv)}
                >
                  <Icon name="close" size={18} color={colors.white} />
                </IconButton>
              </View>
            ))}
          </View>
        ) : null}

        {going.activity?.length ? (
          <View style={{ gap: 10 }}>
            <Text variant="title" heading>
              {t("activity.title")}
            </Text>
            <WhatChanged
              activity={going.activity.slice(0, 12).map((a) => ({ ...a, trip: { id } }))}
              crew={members}
              me={me}
              locale={locale}
            />
          </View>
        ) : null}

        {error && !open ? (
          <Text color="vermilion" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
      </ScrollView>

      <Sheet
        visible={open !== undefined}
        onClose={() => setOpen(undefined)}
        title={open?.displayName ?? t("crew.title")}
        closeLabel={t("crew.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        <View style={{ gap: 12, paddingBottom: 12 }}>
          {open && isOwner && open.uid !== me ? (
            <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {(["editor", "viewer"] as const).map((r) => (
                  <Chip
                    key={r}
                    label={t(`trip.roles.${r}`)}
                    selected={open.role === r}
                    onPress={() => void setMemberRole(open, r)}
                  />
                ))}
              </View>
              <ListGroup>
                <ListRow
                  label={t("crew.remove")}
                  icon="signOut"
                  tint={colors.gold}
                  loading={busy}
                  onPress={() => void removeMember(open)}
                />
              </ListGroup>
            </>
          ) : null}
          {open && open.uid === me ? (
            <ListGroup>
              <ListRow
                label={t("crew.leave")}
                icon="signOut"
                tint={colors.gold}
                loading={busy}
                onPress={() => void removeMember(open)}
              />
            </ListGroup>
          ) : null}
          {error ? (
            <Text color="vermilion" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={qr !== undefined}
        onClose={() => setQr(undefined)}
        title={t("crew.qr.title", { trip: trip.title })}
        closeLabel={t("crew.close")}
        closeIcon={<Icon name="close" color={colors.ink} />}
      >
        {qr ? (
          <View style={{ gap: 14, paddingBottom: 12 }}>
            <QrCode value={qr.link} label={t("crew.qr.label", { trip: trip.title })} />
            <Text style={{ textAlign: "center" }}>{t("crew.qr.hint")}</Text>
            <Text variant="caption" selectable style={{ textAlign: "center" }}>
              {t("crew.qr.code", { code: qr.code })}
            </Text>
          </View>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

/** One part of the crew page as a coloured card that says how it stands. */
function GoingCard({
  label,
  value,
  icon,
  fill,
  onPress,
}: {
  label: string;
  value: string;
  icon: IconName;
  fill: "indigo" | "gold" | "white" | "matcha";
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const large = useLargeText();
  const text = fill === "indigo" ? "white" : "ink";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        width: large ? "100%" : "45%",
        minHeight: 104,
        justifyContent: "space-between",
        gap: 10,
        padding: 14,
        borderRadius: 22,
        backgroundColor: colors[fill],
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name={icon} size={18} color={colors[text]} />
        <Text variant="caption" color={text} style={{ flex: 1, fontWeight: "800" }}>
          {label}
        </Text>
      </View>
      <Text variant="title" color={text} style={{ fontSize: 19, lineHeight: 24 }}>
        {value}
      </Text>
    </Pressable>
  );
}
