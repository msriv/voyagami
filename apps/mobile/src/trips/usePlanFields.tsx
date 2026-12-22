import { formatDate } from "@voyagami/locale";
import { getLocales } from "expo-localization";

import { useTranslation } from "@/i18n";
import { type PickerField, Wheel } from "@/ui";

import { isoToDate } from "./dates";
import { displayTime } from "./stops";

const two = (n: number) => String(n).padStart(2, "0");
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const MAX_HOURS = 24;

/** The day, time and length fields of the forms that plan something, ready for PickerFields. */
export function usePlanFields() {
  const { t } = useTranslation();
  const locale = getLocales()[0]?.languageTag ?? "en";

  const dateOf = (iso: string) => formatDate(isoToDate(iso), locale, { timeZone: "UTC" });

  /** How long, such as "1 h 30 min". */
  const lengthText = (minutes: number) =>
    [
      minutes >= 60 ? t("plan.hours", { count: Math.floor(minutes / 60) }) : "",
      minutes % 60 > 0 ? t("plan.minutes", { count: minutes % 60 }) : "",
    ]
      .filter(Boolean)
      .join(" ");

  function dayField(o: {
    days: string[];
    value: string | undefined;
    onChange: (day: string) => void;
    /** Lets the day be taken off again. */
    onClear?: () => void;
    /** False when `days` are not the trip's own, so "Day 2" would be wrong. */
    numbered?: boolean;
  }): PickerField {
    const { numbered = true } = o;
    const i = o.value === undefined ? -1 : o.days.indexOf(o.value);
    return {
      key: "day",
      label: i < 0 || !numbered ? t("plan.day") : t("plan.dayN", { n: i + 1 }),
      icon: "calendar",
      value: i < 0 ? undefined : dateOf(o.days[i] as string),
      // A day that is not one of these, such as a stop left outside the dates, still says which it is.
      empty: o.value && i < 0 ? dateOf(o.value) : t("plan.noDay"),
      onStart: () => o.days[0] && o.onChange(o.days[0]),
      ...(o.onClear ? { onClear: o.onClear, clearLabel: t("plan.clearDay") } : null),
      picker: (
        <Wheel
          label={t("plan.day")}
          options={o.days.map((d, n) =>
            numbered ? t("plan.dayRow", { n: n + 1, date: dateOf(d) }) : dateOf(d),
          )}
          index={Math.max(0, i)}
          onChange={(n) => o.onChange(o.days[n] as string)}
        />
      ),
    };
  }

  function timeField(o: {
    /** "HH:mm", or "" for none. */
    value: string;
    onChange: (time: string) => void;
  }): PickerField {
    const [h = 9, m = 0] = o.value ? o.value.split(":").map(Number) : [];
    return {
      key: "time",
      label: t("plan.time"),
      icon: "clock",
      value: o.value ? displayTime(o.value, locale) : undefined,
      empty: t("plan.noTime"),
      onStart: () => o.onChange("09:00"),
      onClear: () => o.onChange(""),
      clearLabel: t("plan.clearTime"),
      picker: (
        <>
          <Wheel
            label={t("plan.hour")}
            // "9 AM" where people use a 12-hour clock, "09" elsewhere.
            options={Array.from({ length: 24 }, (_, n) =>
              displayTime(`${two(n)}:00`, locale).replace(/\D00/, ""),
            )}
            index={h}
            onChange={(n) => o.onChange(`${two(n)}:${two(m)}`)}
          />
          <Wheel
            label={t("plan.minute")}
            options={MINUTES.map(two)}
            index={m}
            step={5}
            onChange={(n) => o.onChange(`${two(h)}:${two(n)}`)}
          />
        </>
      ),
    };
  }

  function lengthField(o: {
    /** Minutes. 0 is not set. */
    value: number;
    onChange: (minutes: number) => void;
  }): PickerField {
    const hours = Math.floor(o.value / 60);
    const set = (h: number, m: number) => o.onChange(Math.min(h * 60 + m, MAX_HOURS * 60));
    return {
      key: "length",
      label: t("plan.length"),
      icon: "hourglass",
      value: o.value > 0 ? lengthText(o.value) : undefined,
      empty: t("plan.noLength"),
      onStart: () => o.onChange(60),
      onClear: () => o.onChange(0),
      clearLabel: t("plan.clearLength"),
      picker: (
        <>
          <Wheel
            label={t("plan.lengthHours")}
            options={Array.from({ length: MAX_HOURS + 1 }, (_, n) => t("plan.hours", { count: n }))}
            index={hours}
            onChange={(n) => set(n, o.value % 60)}
          />
          <Wheel
            label={t("plan.lengthMinutes")}
            options={MINUTES.map((n) => t("plan.minutes", { count: n }))}
            index={o.value % 60}
            step={5}
            onChange={(n) => set(hours, n)}
          />
        </>
      ),
    };
  }

  return { dayField, timeField, lengthField, lengthText, dateOf };
}
