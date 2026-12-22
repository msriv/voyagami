import { formatDate, formatMoney, formatTime } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { track } from "@/analytics/track";
import { useAuth } from "@/auth";
import { BookingFields, bookingOf, type BookingDraft, draftOf } from "@/bookings/BookingFields";
import { pickTicketPdf, pickTicketPhoto, type TicketFile } from "@/bookings/files";
import { ForwardAddress, WaitingMails } from "@/bookings/ForwardEmail";
import type { Mailbox, WaitingMail } from "@/bookings/mail";
import { sameBooking } from "@/bookings/same";
import { useTranslation } from "@/i18n";
import { useConsent } from "@/privacy/Consent";
import { useTheme } from "@/theme";
import { daysInRange } from "@/trips/dates";
import { kindIcon } from "@/trips/kindIcons";
import type { Trip } from "@/trips/summary";
import {
  Button,
  Card,
  Chip,
  IconButton,
  Input,
  ListGroup,
  ListRow,
  ScreenHeader,
  Text,
} from "@/ui";
import { Icon } from "@/ui/icons";

type Schemas = components["schemas"];

interface Found {
  booking: Schemas["BookingCreate"];
  /** The model was unsure about it. */
  unsure: boolean;
  /** One like it is on the trip already. */
  double: boolean;
  picked: boolean;
}

/** Below this the model was unsure, so the row asks the person to look twice. */
const SURE = 0.6;

type Source = "pdf" | "image" | "paste";

/** Add bookings from a PDF, a picture, pasted text or a forwarded email: read it, check what was found, then add. */
export default function ImportBookingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const { choices } = useConsent();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [trip, setTrip] = useState<Trip | undefined>();
  const [have, setHave] = useState<Schemas["Booking"][]>([]);
  const [text, setText] = useState("");
  const [pasting, setPasting] = useState(false);
  const [mailbox, setMailbox] = useState<Mailbox | undefined>();
  const [forwarding, setForwarding] = useState(false);
  /** The forwarded email that `found` came from. */
  const [mail, setMail] = useState<WaitingMail | undefined>();
  const [found, setFound] = useState<Found[] | undefined>();
  const [editing, setEditing] = useState<{ i: number; draft: BookingDraft } | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState<Source | "adding" | "removing" | undefined>();

  useEffect(() => {
    // For the days to pick from and to spot doubles. Reading a ticket works without them.
    const params = { path: { tripId: id } };
    api
      .unwrap(api.GET("/v1/trips/{tripId}", { params }))
      .then(setTrip)
      .catch(() => undefined);
    api
      .unwrap(api.GET("/v1/trips/{tripId}/bookings", { params }))
      .then((r) => setHave(r.bookings))
      .catch(() => undefined);
    api
      .unwrap(api.GET("/v1/me/booking-mail"))
      .then(setMailbox)
      .catch(() => undefined);
  }, [api, id]);

  const tripZone = trip?.timeZone ?? "UTC";
  const { start, end } = trip?.dates ?? {};
  const days = start && end ? daysInRange(start, end) : [];

  function fail(e: unknown) {
    setError(
      t(
        e instanceof NetworkError
          ? "importBooking.errors.offline"
          : e instanceof ApiError && e.status === 503
            ? "importBooking.errors.unavailable"
            : "importBooking.errors.generic",
      ),
    );
  }

  /** Sends one document to be read. `get` answers nothing when the person changed their mind. */
  async function read(
    source: Source,
    get: () => Promise<TicketFile | { text: string } | "tooBig" | undefined>,
  ) {
    setBusy(source);
    setError(undefined);
    try {
      const body = await get();
      if (body === "tooBig") return setError(t("importBooking.errors.tooBig"));
      if (!body) return;
      const { candidates } = await api.unwrap(
        api.POST("/v1/trips/{tripId}/bookings/import", { params: { path: { tripId: id } }, body }),
      );
      track("booking_imported", {
        tripId: id,
        success: candidates.length > 0,
        inputType: source,
      });
      if (candidates.length === 0) {
        return setError(
          t(source === "paste" ? "importBooking.nothing" : "importBooking.unreadable"),
        );
      }
      show(candidates);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(undefined);
    }
  }

  function show(candidates: Schemas["BookingCandidate"][]) {
    setFound(
      candidates.map((c) => {
        const double = have.some((b) => sameBooking(b, c.booking));
        return { booking: c.booking, unsure: c.confidence < SURE, double, picked: !double };
      }),
    );
  }

  function openMail(m: WaitingMail) {
    setError(undefined);
    setMail(m);
    show(m.candidates);
  }

  function startOver() {
    setFound(undefined);
    setMail(undefined);
    setEditing(undefined);
    setError(undefined);
  }

  /** Adds the picked ones and takes the email off the list, in one go on the server. */
  async function addFromMail(m: WaitingMail, list: Found[]) {
    setBusy("adding");
    setError(undefined);
    try {
      await api.unwrap(
        api.POST("/v1/trips/{tripId}/bookings/from-mail", {
          params: { path: { tripId: id } },
          body: { mailId: m.id, bookings: list.filter((f) => f.picked).map((f) => f.booking) },
        }),
      );
      track("booking_imported", { tripId: id, success: true, inputType: "email" });
      router.back();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(undefined);
    }
  }

  async function removeMail(m: WaitingMail) {
    setBusy("removing");
    setError(undefined);
    try {
      await api.unwrap(
        api.DELETE("/v1/me/booking-mail/{mailId}", { params: { path: { mailId: m.id } } }),
      );
      setMailbox((box) => box && { ...box, mails: box.mails.filter((x) => x.id !== m.id) });
      startOver();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(undefined);
    }
  }

  async function addPicked(list: Found[]) {
    setBusy("adding");
    setError(undefined);
    // Added ones drop out of the list, so a retry only sends what is left.
    const left: Found[] = [];
    let failed: unknown;
    for (const f of list) {
      if (!f.picked) continue;
      try {
        await api.unwrap(
          api.POST("/v1/trips/{tripId}/bookings", {
            params: { path: { tripId: id } },
            body: f.booking,
          }),
        );
      } catch (e) {
        failed = e;
        left.push(f);
      }
    }
    setBusy(undefined);
    if (!failed) return router.back();
    setFound(left);
    if (failed instanceof NetworkError) fail(failed);
    else setError(t("importBooking.errors.partial"));
  }

  function when(b: Found["booking"]): string {
    if (!b.startsAt) return t("importBooking.noTime");
    const at = new Date(b.startsAt);
    const timeZone = b.startTimeZone ?? tripZone;
    return `${formatDate(at, locale, { timeZone })}, ${formatTime(at, locale, { timeZone })}`;
  }

  const change = (i: number, part: Partial<Found>) =>
    setFound(found?.map((f, j) => (j === i ? { ...f, ...part } : f)));

  function finishEditing() {
    if (!editing) return;
    const f = found?.[editing.i];
    if (!f) return;
    if (!editing.draft.title.trim()) return setError(t("addBooking.errors.title"));
    const booking = bookingOf(editing.draft, tripZone, f.booking);
    // The person has looked at it now.
    change(editing.i, {
      booking,
      unsure: false,
      double: have.some((b) => sameBooking(b, booking)),
      picked: true,
    });
    setError(undefined);
    setEditing(undefined);
  }

  const count = found?.filter((f) => f.picked).length ?? 0;
  const trouble = error ? (
    <Text color="vermilion" accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={found ? t("importBooking.reviewTitle") : t("importBooking.title")}
          subtitle={trip?.title}
          backLabel={t("importBooking.back")}
          onBack={() => router.back()}
          scene="flight"
        />

        {found ? (
          <>
            <Text color="muted">
              {t(
                found.length === 0
                  ? "importBooking.mail.nothing"
                  : mail
                    ? "importBooking.mail.reviewHint"
                    : "importBooking.reviewHint",
                { from: mail?.from || t("importBooking.mail.nobody") },
              )}
            </Text>
            {found.map((f, i) => {
              const b = f.booking;
              if (editing?.i === i) {
                return (
                  <Card key={i} tone="tinted" style={{ gap: 14 }}>
                    <BookingFields
                      value={editing.draft}
                      onChange={(draft) => setEditing({ i, draft })}
                      days={days}
                    />
                    <Button label={t("importBooking.done")} fullWidth onPress={finishEditing} />
                  </Card>
                );
              }
              const notes = [
                ...(f.double ? [t("importBooking.double")] : []),
                ...(b.startsAt ? [] : [t("importBooking.noTime")]),
                ...(f.unsure ? [t("importBooking.checkThis")] : []),
              ];
              return (
                <Card key={i} style={{ gap: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                    <View
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: 14,
                        backgroundColor: i % 2 ? colors.gold : colors.matcha,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Icon name={kindIcon(b.kind)} size={22} color={colors.ink} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="caption">{t(`bookings.kinds.${b.kind}`).toUpperCase()}</Text>
                      <Text variant="bodyStrong">{b.title}</Text>
                      {b.provider ? <Text color="muted">{b.provider}</Text> : null}
                      {b.startsAt ? <Text variant="caption">{when(b)}</Text> : null}
                      {b.price ? (
                        <Text variant="caption">
                          {formatMoney(b.price.amountMinor, b.price.currency, locale)}
                        </Text>
                      ) : null}
                    </View>
                    <IconButton
                      accessibilityLabel={t("importBooking.edit", { name: b.title })}
                      variant="secondary"
                      onPress={() => setEditing({ i, draft: draftOf(b, tripZone) })}
                    >
                      <Icon name="pencil" size={20} color={colors.ink} />
                    </IconButton>
                  </View>
                  {notes.length > 0 ? (
                    <View
                      style={{
                        backgroundColor: colors.gold,
                        borderRadius: 14,
                        padding: 12,
                        gap: 2,
                      }}
                    >
                      {notes.map((n) => (
                        <Text key={n} color="ink" style={{ fontSize: 14, lineHeight: 20 }}>
                          {n}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: "row" }}>
                    <Chip
                      label={t("importBooking.include", { name: b.title })}
                      selected={f.picked}
                      onPress={() => change(i, { picked: !f.picked })}
                    />
                  </View>
                </Card>
              );
            })}
            {trouble}
            {found.length > 0 ? (
              <Button
                label={t("importBooking.addSelected", { count })}
                fullWidth
                loading={busy === "adding"}
                disabled={count === 0 || editing !== undefined || busy === "removing"}
                onPress={() => void (mail ? addFromMail(mail, found) : addPicked(found))}
              />
            ) : null}
            {mail ? (
              <ListGroup>
                <ListRow
                  icon="trash"
                  tint={colors.gold}
                  label={t("importBooking.mail.remove")}
                  loading={busy === "removing"}
                  disabled={busy !== undefined}
                  onPress={() => void removeMail(mail)}
                />
              </ListGroup>
            ) : null}
            <Button
              label={t("importBooking.startOver")}
              variant="ghost"
              style={{ alignSelf: "center" }}
              onPress={startOver}
            />
          </>
        ) : (
          <>
            <Text color="muted">{t("importBooking.intro")}</Text>
            {trouble}
            {busy && busy !== "paste" ? (
              <View
                accessible
                accessibilityLiveRegion="polite"
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <ActivityIndicator color={colors.link} />
                <Text color="muted" style={{ flex: 1 }}>
                  {t("importBooking.reading")}
                </Text>
              </View>
            ) : null}
            {mailbox && mailbox.mails.length > 0 ? (
              <WaitingMails
                mails={mailbox.mails}
                trip={trip}
                disabled={busy !== undefined}
                onOpen={openMail}
              />
            ) : null}
            {forwarding && mailbox?.address ? (
              <ForwardAddress address={mailbox.address} onChanged={setMailbox} />
            ) : null}
            <ListGroup>
              {mailbox?.address ? (
                <ListRow
                  icon="send"
                  label={t("importBooking.mail.forward")}
                  detail={t("importBooking.mail.forwardHint")}
                  disabled={busy !== undefined}
                  onPress={() => setForwarding((v) => !v)}
                />
              ) : null}
              <ListRow
                icon="download"
                tint={colors.gold}
                label={t("importBooking.pdf")}
                detail={t("importBooking.pdfHint")}
                disabled={busy !== undefined}
                onPress={() => void read("pdf", pickTicketPdf)}
              />
              <ListRow
                icon="camera"
                label={t("importBooking.photo")}
                detail={t("importBooking.photoHint")}
                disabled={busy !== undefined}
                onPress={() =>
                  choices.photos
                    ? void read("image", pickTicketPhoto)
                    : setError(t("share.errors.photosOff"))
                }
              />
              <ListRow
                icon="chat"
                tint={colors.gold}
                label={t("importBooking.paste")}
                detail={t("importBooking.pasteHint")}
                disabled={busy !== undefined}
                onPress={() => setPasting((v) => !v)}
              />
              <ListRow
                icon="pencil"
                label={t("importBooking.type")}
                detail={t("importBooking.typeHint")}
                disabled={busy !== undefined}
                onPress={() => router.replace(`/trips/${id}/add-booking`)}
              />
            </ListGroup>
            {pasting ? (
              <>
                <Input
                  label={t("importBooking.textLabel")}
                  value={text}
                  onChangeText={setText}
                  multiline
                  maxLength={20000}
                />
                <Button
                  label={t("importBooking.find")}
                  fullWidth
                  loading={busy === "paste"}
                  onPress={() =>
                    text.trim()
                      ? void read("paste", () => Promise.resolve({ text: text.trim() }))
                      : setError(t("importBooking.errors.empty"))
                  }
                />
              </>
            ) : null}
            <Text variant="caption">{t("importBooking.privacy")}</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
