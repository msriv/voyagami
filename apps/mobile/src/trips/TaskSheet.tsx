import type { components } from "@voyagami/api-client";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useTranslation } from "@/i18n";
import { useTheme } from "@/theme";
import { Avatar, Button, ListGroup, ListRow, Sheet, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { DateRangePicker } from "./DateRangePicker";
import { usePlanFields } from "./usePlanFields";

export type Task = components["schemas"]["Task"];
export type Member = components["schemas"]["Member"];
type TaskPatch = components["schemas"]["TaskUpdate"];

export interface TaskSheetProps {
  task: Task;
  crew: Member[];
  locale: string;
  onChange: (patch: TaskPatch) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** One job on the checklist: who does it, by when, and taking it off. Each choice is saved at once. */
export function TaskSheet({ task, crew, locale, onChange, onRemove, onClose }: TaskSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { dateOf } = usePlanFields();
  const [picking, setPicking] = useState(false);
  const people = [
    { uid: "", name: t("tasks.nobody"), seed: undefined },
    ...crew.map((m) => ({ uid: m.uid, name: m.displayName ?? "", seed: m.avatarSeed })),
  ];

  return (
    <Sheet
      visible
      onClose={onClose}
      title={task.title}
      closeLabel={t("tasks.close")}
      closeIcon={<Icon name="close" color={colors.ink} />}
    >
      <View style={{ gap: 18, paddingBottom: 12 }}>
        <View style={{ gap: 10 }}>
          <Text variant="bodyStrong" heading>
            {t("tasks.who")}
          </Text>
          <View
            accessibilityRole="radiogroup"
            style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
          >
            {people.map((p) => {
              const checked = (task.assigneeUid ?? "") === p.uid;
              return (
                <Pressable
                  key={p.uid}
                  accessibilityRole="radio"
                  accessibilityLabel={p.name}
                  accessibilityState={{ checked }}
                  onPress={() => onChange({ assigneeUid: p.uid })}
                  style={{
                    minWidth: 84,
                    maxWidth: "100%",
                    alignItems: "center",
                    gap: 6,
                    padding: 10,
                    borderRadius: 18,
                    borderWidth: 2,
                    borderColor: checked ? colors.indigo : "transparent",
                    backgroundColor: colors.white,
                  }}
                >
                  {p.uid ? <Avatar seed={p.seed} size={44} /> : <NobodyFace size={44} />}
                  <Text variant={checked ? "bodyStrong" : "body"}>{p.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <Text variant="bodyStrong" heading>
            {t("tasks.when")}
          </Text>
          <ListGroup>
            <ListRow
              icon="calendar"
              label={task.dueOn ? dateOf(task.dueOn) : t("tasks.noDay")}
              accessibilityLabel={task.dueOn ? dateOf(task.dueOn) : t("tasks.noDay")}
              onPress={() => setPicking((v) => !v)}
            />
          </ListGroup>
          {picking ? (
            <>
              <DateRangePicker
                single
                locale={locale}
                value={task.dueOn ? { start: task.dueOn } : {}}
                onChange={({ start }) => {
                  if (start) onChange({ dueOn: start });
                  setPicking(false);
                }}
              />
              {task.dueOn ? (
                <Button
                  label={t("tasks.clearDay")}
                  variant="ghost"
                  style={{ alignSelf: "center" }}
                  onPress={() => {
                    onChange({ dueOn: "" });
                    setPicking(false);
                  }}
                />
              ) : null}
            </>
          ) : null}
        </View>

        <Button
          label={t("tasks.remove")}
          accessibilityLabel={t("tasks.delete", { title: task.title })}
          icon="trash"
          variant="ghost"
          style={{ alignSelf: "center" }}
          onPress={onRemove}
        />
      </View>
    </Sheet>
  );
}

/** Where a face goes once somebody takes the job. */
export function NobodyFace({ size }: { size: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.washi,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name="person" size={size * 0.5} color={colors.muted} />
    </View>
  );
}
