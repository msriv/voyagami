import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { useState } from "react";
import { Share, View } from "react-native";

import { NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import type { Trip } from "@/trips/summary";
import { Card, ListGroup, ListRow, Text } from "@/ui";

import { fitsTrip, type Mailbox, type WaitingMail } from "./mail";

/** The emails the person forwarded, the ones for this trip first. Nothing in them is on a trip yet. */
export function WaitingMails({
  mails,
  trip,
  disabled,
  onOpen,
}: {
  mails: WaitingMail[];
  trip: Trip | undefined;
  disabled: boolean;
  onOpen: (mail: WaitingMail) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const locale = getLocales()[0]?.languageTag ?? "en";
  const here = mails.filter((m) => fitsTrip(m, trip));
  const sorted = [...here, ...mails.filter((m) => !here.includes(m))];
  return (
    <ListGroup title={t("importBooking.mail.waiting")}>
      {sorted.map((m, i) => (
        <ListRow
          key={m.id}
          icon="ticket"
          tint={i % 2 ? colors.matcha : colors.gold}
          label={
            m.candidates.map((c) => c.booking.title).join(", ") || t("importBooking.mail.unread")
          }
          detail={[
            t("importBooking.mail.from", {
              from: m.from || t("importBooking.mail.nobody"),
              date: formatDate(new Date(m.receivedAt), locale),
            }),
            ...(here.includes(m) ? [] : [t("importBooking.mail.otherDates")]),
          ].join("\n")}
          disabled={disabled}
          onPress={() => onOpen(m)}
        />
      ))}
    </ListGroup>
  );
}

/** The person's own address to forward confirmations to, and a way to change it. */
export function ForwardAddress({
  address,
  onChanged,
}: {
  address: string;
  onChanged: (box: Mailbox) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function replace() {
    // The old one may be saved in the person's contacts, so the first press only says what happens.
    if (!asking) return setAsking(true);
    setBusy(true);
    setError(undefined);
    try {
      onChanged(await api.unwrap(api.POST("/v1/me/booking-mail/address")));
      setAsking(false);
    } catch (e) {
      setError(
        t(
          e instanceof NetworkError
            ? "importBooking.errors.offline"
            : "importBooking.errors.generic",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Card tone="tinted" style={{ gap: 6 }}>
        <Text variant="caption">{t("importBooking.mail.yours")}</Text>
        <Text variant="bodyStrong" selectable>
          {address}
        </Text>
        <Text color="muted">{t("importBooking.mail.how")}</Text>
      </Card>
      <ListGroup>
        <ListRow
          icon="share"
          label={t("importBooking.mail.share")}
          detail={t("importBooking.mail.shareHint")}
          onPress={() => void Share.share({ message: address }).catch(() => undefined)}
        />
        <ListRow
          icon="refresh"
          tint={colors.gold}
          label={t(asking ? "importBooking.mail.replaceNow" : "importBooking.mail.replace")}
          detail={t(asking ? "importBooking.mail.replaceAsk" : "importBooking.mail.replaceHint")}
          loading={busy}
          onPress={() => void replace()}
        />
      </ListGroup>
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
