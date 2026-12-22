import { formatDate, formatMoney, formatTime, minorDigits } from "@voyagami/locale";
import type { TFunction } from "i18next";
import { View } from "react-native";

import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import type { ColorName } from "@/theme";
import { Text } from "@/ui";

import { isoToDate } from "./dates";
import { convertMinor, readableRate, type RateRatio } from "./money";
import { useRate, type RateQuote } from "./useRate";

/** Older than this and the rate is called saved, not latest: the phone or the source is offline. */
const staleMs = 3 * 60 * 60_000;

/** The two sides of a rate for a sentence, such as "₹1.00" and "₫282". */
export function rateSides(rate: RateRatio, from: string, to: string, locale: string) {
  const r = readableRate(rate, from, to);
  return {
    from: formatMoney(10 ** minorDigits(r.one), r.one, locale),
    to: formatMoney(r.otherMinor, r.other, locale),
  };
}

/** How fresh a rate is, in words. */
export function rateAge(q: RateQuote, t: TFunction, locale: string, now = Date.now()): string {
  const read = new Date(q.fetchedAt);
  const day = formatDate(isoToDate(q.asOf), locale, { timeZone: "UTC" });
  return now - read.getTime() > staleMs
    ? t("rates.saved", { day })
    : t("rates.latest", { day, time: formatTime(read, locale) });
}

/** One rate and its age. Nothing while it loads. */
export function RateLine({ quote, to }: { quote: ReturnType<typeof useRate>; to: string }) {
  const { t } = useTranslation();
  const { locale } = useProfile();
  if (!quote) return null;
  if (quote === "none") return <Text variant="caption">{t("rates.none", { currency: to })}</Text>;
  return (
    <View accessible>
      <Text variant="bodyStrong">
        {t("rates.pair", rateSides(quote.rate, quote.from, quote.to, locale))}
      </Text>
      <Text variant="caption">{rateAge(quote, t, locale)}</Text>
    </View>
  );
}

/** One live rate, looked up and kept fresh while the screen is open. */
export function LiveRate({ from, to }: { from: string; to: string }) {
  return <RateLine quote={useRate(from, to)} to={to} />;
}

/** An amount in the other currency of a rate, as an estimate. Nothing without a rate. */
export function RateEstimate({
  minor,
  quote,
  color = "muted",
}: {
  minor: number;
  quote: ReturnType<typeof useRate>;
  color?: ColorName;
}) {
  const { t } = useTranslation();
  const { locale } = useProfile();
  if (!quote || quote === "none") return null;
  return (
    <Text variant="caption" color={color}>
      {t("rates.home", { amount: formatMoney(convertMinor(minor, quote.rate), quote.to, locale) })}
    </Text>
  );
}
