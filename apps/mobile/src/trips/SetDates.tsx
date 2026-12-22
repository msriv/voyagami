import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef } from "react";
import { View } from "react-native";

import { useTranslation } from "@/i18n";
import { ListGroup, ListRow, Text } from "@/ui";

/** Says that something needs the trip's dates, with the way to set them right under it. */
export function SetDates({
  tripId,
  note,
  canEdit = true,
  onReturn,
}: {
  tripId: string;
  note: string;
  canEdit?: boolean;
  /** Runs when the person comes back, to go on with what needed the dates. */
  onReturn?: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const went = useRef(false);
  const latest = useRef(onReturn);
  latest.current = onReturn;
  useFocusEffect(
    useCallback(() => {
      if (!went.current) return;
      went.current = false;
      latest.current?.();
    }, []),
  );
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityLiveRegion="polite">{note}</Text>
      {canEdit ? (
        <ListGroup>
          <ListRow
            icon="calendar"
            label={t("tripDates.set")}
            onPress={() => {
              went.current = true;
              router.push(`/trips/${tripId}/dates`);
            }}
          />
        </ListGroup>
      ) : null}
    </View>
  );
}
