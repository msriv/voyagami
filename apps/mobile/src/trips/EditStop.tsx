import { NetworkError } from "@voyagami/api-client";
import { useState } from "react";
import { View } from "react-native";

import { track } from "@/analytics/track";
import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { PlacePhoto } from "@/photos/PlacePhoto";
import { useTheme } from "@/theme";
import { Button, IconButton, Input, PickerFields, type PickerField, Text, choiceField } from "@/ui";
import { Icon } from "@/ui/icons";

import { moveBody, placeInDay, stopsOn, type Stop } from "./stops";
import { usePlanFields } from "./usePlanFields";

export interface EditStopProps {
  tripId: string;
  stop: Stop;
  stops: Stop[];
  days: string[];
  /** False when `days` are not the trip's own, on a trip with no fixed dates. */
  numbered?: boolean;
  onSaved: (stop: Stop) => void;
  onRemoved: () => void;
}

/** What goes in the sheet for one stop: when, how long, where in the plan, and a note. Save sends it all. */
export function EditStop({
  tripId,
  stop,
  stops,
  days,
  numbered = true,
  onSaved,
  onRemoved,
}: EditStopProps) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const { dayField, timeField, lengthField } = usePlanFields();
  const [date, setDate] = useState(stop.date);
  const [index, setIndex] = useState(placeInDay(stops, stop));
  const [time, setTime] = useState(stop.startLocal ?? "");
  const [length, setLength] = useState(stop.durationMin ?? 0);
  const [note, setNote] = useState(stop.note ?? "");
  const [open, setOpen] = useState<string | undefined>();
  const [writing, setWriting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const others = stopsOn(stops, date).filter((s) => s.id !== stop.id);
  const places = [
    t("itinerary.first"),
    ...others.map((s) => t("itinerary.after", { name: s.place.name ?? "" })),
  ];
  const params = { path: { tripId, stopId: stop.id } };

  async function send(run: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await run();
    } catch (e) {
      setError(
        t(e instanceof NetworkError ? "itinerary.errors.offline" : "itinerary.errors.generic"),
      );
      setBusy(false);
    }
  }

  const save = () =>
    send(async () => {
      const move = moveBody(stops, stop, date, index);
      const saved = await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/stops/{stopId}", {
          params,
          body: { startLocal: time, durationMin: length, note: note.trim(), ...move },
        }),
      );
      if (move) track("itinerary_reordered", { tripId });
      onSaved(saved);
    });

  const remove = () =>
    send(async () => {
      await api.unwrap(api.DELETE("/v1/trips/{tripId}/stops/{stopId}", { params }));
      track("place_removed", { tripId });
      onRemoved();
    });

  const fields: PickerField[] = [
    dayField({
      days,
      numbered,
      value: date,
      onChange: (d) => {
        setDate(d);
        // Back on its own day it keeps its place. On another day it goes last.
        setIndex(d === stop.date ? placeInDay(stops, stop) : stopsOn(stops, d).length);
      },
    }),
    ...(others.length > 0
      ? [
          choiceField({
            key: "place",
            label: t("itinerary.place"),
            icon: "route",
            options: places.map((label, i) => ({ key: String(i), label })),
            value: String(index),
            onChange: (i) => setIndex(Number(i)),
          }),
        ]
      : []),
    timeField({ value: time, onChange: setTime }),
    lengthField({ value: length, onChange: setLength }),
  ];

  return (
    <View style={{ gap: 14, paddingBottom: 12 }}>
      {/* Out of the way while the keyboard needs the room. */}
      {stop.place.photo && !writing ? (
        <PlacePhoto photo={stop.place.photo} height={120} style={{ borderRadius: radius.card }} />
      ) : null}
      <PickerFields fields={fields} open={open} onOpen={setOpen} />
      <Input
        label={t("itinerary.noteLabel")}
        placeholder={t("itinerary.noteHint")}
        value={note}
        onChangeText={setNote}
        onFocus={() => {
          setOpen(undefined);
          setWriting(true);
        }}
        onBlur={() => setWriting(false)}
        maxLength={2000}
        multiline
      />
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {asking ? (
        <View style={{ gap: 10 }}>
          <Text variant="bodyStrong" accessibilityLiveRegion="polite">
            {t("itinerary.removeAsk", { name: stop.place.name ?? "" })}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Button
              label={t("itinerary.remove")}
              variant="accent"
              loading={busy}
              style={{ flexGrow: 1 }}
              onPress={() => void remove()}
            />
            <Button
              label={t("itinerary.keep")}
              variant="secondary"
              style={{ flexGrow: 1 }}
              onPress={() => setAsking(false)}
            />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Button
            label={t("itinerary.save")}
            loading={busy}
            style={{ flex: 1 }}
            onPress={() => void save()}
          />
          <IconButton
            accessibilityLabel={t("itinerary.remove")}
            variant="secondary"
            onPress={() => setAsking(true)}
          >
            <Icon name="trash" size={20} color={colors.ink} />
          </IconButton>
        </View>
      )}
    </View>
  );
}
