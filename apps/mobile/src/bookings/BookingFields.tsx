import { useState } from "react";

import type { components } from "@voyagami/api-client";

import { useTranslation } from "@/i18n";
import { kindIcon } from "@/trips/kindIcons";
import { usePlanFields } from "@/trips/usePlanFields";
import { utcToZoned, zonedToUtc } from "@/trips/zoned";
import { choiceField, Input, PickerFields } from "@/ui";

type BookingCreate = components["schemas"]["BookingCreate"];

const kinds = ["flight", "stay", "train", "bus", "activity", "other"] as const;

/** A booking as the form holds it, with its start on the clock of the place it starts in. */
export interface BookingDraft {
  kind: BookingCreate["kind"];
  title: string;
  provider: string;
  day: string | undefined;
  /** "HH:mm", or "" for none. */
  time: string;
}

export const emptyBooking: BookingDraft = {
  kind: "flight",
  title: "",
  provider: "",
  day: undefined,
  time: "",
};

export function draftOf(b: BookingCreate, tripZone: string): BookingDraft {
  const at = b.startsAt ? utcToZoned(b.startsAt, b.startTimeZone ?? tripZone) : undefined;
  return {
    kind: b.kind,
    title: b.title,
    provider: b.provider ?? "",
    day: at?.date,
    time: at?.time ?? "",
  };
}

/** The booking to send. What the form does not show, such as the price, stays as it was in `from`. */
export function bookingOf(d: BookingDraft, tripZone: string, from?: BookingCreate): BookingCreate {
  const rest = { ...from };
  const zone = rest.startTimeZone ?? tripZone;
  delete rest.startsAt;
  delete rest.startTimeZone;
  delete rest.provider;
  return {
    ...rest,
    kind: d.kind,
    title: d.title.trim(),
    ...(d.provider.trim() ? { provider: d.provider.trim() } : null),
    ...(d.day
      ? { startsAt: zonedToUtc(d.day, d.time || "00:00", zone), startTimeZone: zone }
      : null),
  };
}

/** What a booking is, its name, who runs it, and when it starts. */
export function BookingFields({
  value,
  onChange,
  days,
}: {
  value: BookingDraft;
  onChange: (next: BookingDraft) => void;
  /** The trip's days. */
  days: string[];
}) {
  const { t } = useTranslation();
  const { dayField, timeField } = usePlanFields();
  const [open, setOpen] = useState<string | undefined>();
  const set = (part: Partial<BookingDraft>) => onChange({ ...value, ...part });
  // A flight can leave the day before the trip starts.
  const outside = value.day !== undefined && !days.includes(value.day);
  const choices = outside ? [...days, value.day as string].sort() : days;
  return (
    <>
      <Input
        label={t("addBooking.titleLabel")}
        placeholder={t("addBooking.titleHint")}
        value={value.title}
        onChangeText={(title) => set({ title })}
        maxLength={120}
      />
      <Input
        label={t("addBooking.providerLabel")}
        value={value.provider}
        onChangeText={(provider) => set({ provider })}
        maxLength={120}
      />
      <PickerFields
        open={open}
        onOpen={setOpen}
        fields={[
          choiceField({
            key: "kind",
            label: t("addBooking.kindLabel"),
            icon: kindIcon(value.kind),
            options: kinds.map((k) => ({ key: k, label: t(`bookings.kinds.${k}`) })),
            value: value.kind,
            onChange: (kind) => set({ kind }),
          }),
          ...(choices.length > 0
            ? [
                dayField({
                  days: choices,
                  value: value.day,
                  numbered: !outside,
                  onChange: (day) => set({ day }),
                  onClear: () => set({ day: undefined }),
                }),
                timeField({
                  value: value.time,
                  // A time needs a day to be on.
                  onChange: (time) =>
                    set({ time, day: value.day ?? (time ? choices[0] : undefined) }),
                }),
              ]
            : []),
        ]}
      />
    </>
  );
}
