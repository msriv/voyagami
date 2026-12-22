import { getLocales } from "expo-localization";
import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Avatar, Button, Card, Chip, IconButton, Input, Text } from "@/ui";
import { Icon } from "@/ui/icons";

import { todayIso } from "./summary";
import { type Member, NobodyFace, type Task, TaskSheet } from "./TaskSheet";
import { usePlanFields } from "./usePlanFields";

type State = { kind: "loading" } | { kind: "ready"; tasks: Task[] } | { kind: "error" };

const FILTERS = ["everyone", "mine", "done"] as const;

const PENDING = "pending-";

/** A trip's checklist. Ticking and deleting show at once and roll back if the server says no. */
export function TripTasks({
  tripId,
  canEdit,
  crew,
}: {
  tripId: string;
  canEdit: boolean;
  crew: Member[];
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { api } = useAuth();
  const { userId } = useProfile();
  const { dateOf } = usePlanFields();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [title, setTitle] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("everyone");
  const [openId, setOpenId] = useState<string | undefined>();
  const [message, setMessage] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      const { tasks } = await api.unwrap(
        api.GET("/v1/trips/{tripId}/tasks", { params: { path: { tripId } } }),
      );
      setState({ kind: "ready", tasks });
    } catch {
      setState({ kind: "error" });
    }
  }, [api, tripId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tasks = state.kind === "ready" ? state.tasks : [];
  const put = (next: Task[]) => setState({ kind: "ready", tasks: next });
  const fail = (e: unknown) =>
    setMessage(t(e instanceof NetworkError ? "tasks.errors.offline" : "tasks.errors.generic"));

  async function change(task: Task, patch: Partial<Omit<Task, "id">>) {
    if (task.id.startsWith(PENDING)) return;
    setMessage(undefined);
    const before = tasks;
    put(tasks.map((x) => (x.id === task.id ? { ...x, ...patch } : x)));
    try {
      await api.unwrap(
        api.PATCH("/v1/trips/{tripId}/tasks/{taskId}", {
          params: { path: { tripId, taskId: task.id } },
          body: patch,
        }),
      );
    } catch (e) {
      put(before);
      fail(e);
    }
  }

  async function remove(task: Task) {
    if (task.id.startsWith(PENDING)) return;
    setMessage(undefined);
    setOpenId(undefined);
    const before = tasks;
    put(tasks.filter((x) => x.id !== task.id));
    try {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/tasks/{taskId}", {
          params: { path: { tripId, taskId: task.id } },
        }),
      );
    } catch (e) {
      put(before);
      fail(e);
    }
  }

  async function add() {
    const text = title.trim();
    if (!text) {
      setMessage(t("tasks.errors.blank"));
      return;
    }
    setMessage(undefined);
    setTitle("");
    const before = tasks;
    // Written on my own list, so it is mine.
    const mine = filter === "mine" && userId ? { assigneeUid: userId } : null;
    if (filter === "done") setFilter("everyone");
    const temp = { id: `${PENDING}${Date.now()}`, title: text, done: false, ...mine };
    put([...tasks, temp]);
    try {
      const saved = await api.unwrap(
        api.POST("/v1/trips/{tripId}/tasks", {
          params: { path: { tripId } },
          body: { title: text, ...mine },
        }),
      );
      setState((s) =>
        s.kind === "ready"
          ? { kind: "ready", tasks: s.tasks.map((x) => (x.id === temp.id ? saved : x)) }
          : s,
      );
    } catch (e) {
      put(before);
      setTitle(text);
      fail(e);
    }
  }

  const today = todayIso();
  const isMine = (x: Task) => userId !== undefined && x.assigneeUid === userId;
  const lists = {
    everyone: tasks,
    mine: tasks.filter((x) => !x.done && isMine(x)),
    done: tasks.filter((x) => x.done),
  };
  const shown = lists[filter];
  const open = tasks.find((x) => x.id === openId);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: 8 }}>
        <Text variant="title" heading style={{ flexGrow: 1 }}>
          {t("tasks.heading")}
        </Text>
        {tasks.length > 0 ? (
          <Text variant="caption" color="ink">
            {t("tasks.progress", { done: tasks.filter((x) => x.done).length, count: tasks.length })}
          </Text>
        ) : null}
      </View>
      <Text variant="caption">{t("tasks.hint")}</Text>
      {state.kind === "loading" ? <Text color="muted">{t("tasks.loading")}</Text> : null}
      {state.kind === "error" ? (
        <View style={{ gap: 8 }}>
          <Text>{t("tasks.loadError")}</Text>
          <Button label={t("tasks.retry")} variant="secondary" onPress={() => void load()} />
        </View>
      ) : null}
      {state.kind === "ready" && tasks.length === 0 ? (
        <Text color="muted">{t(canEdit ? "tasks.empty" : "tasks.emptyViewer")}</Text>
      ) : null}
      {tasks.length > 1 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {FILTERS.map((f) => (
            <Chip
              key={f}
              label={t(`tasks.filters.${f}`, { count: lists[f].length })}
              selected={filter === f}
              onPress={() => setFilter(f)}
            />
          ))}
        </View>
      ) : null}
      {tasks.length > 0 && shown.length === 0 ? (
        <Text color="muted">{t(filter === "mine" ? "tasks.noneMine" : "tasks.noneDone")}</Text>
      ) : null}
      {shown.length > 0 ? (
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          {shown.map((task, i) => {
            const person = crew.find((m) => m.uid === task.assigneeUid);
            const late = !task.done && task.dueOn !== undefined && task.dueOn < today;
            const due = task.dueOn
              ? t(late ? "tasks.wasDue" : "tasks.due", { date: dateOf(task.dueOn) })
              : undefined;
            const details = [person?.displayName, due].filter(Boolean).join(", ");
            // A viewer can still tick off what the crew gave them.
            const canTick = canEdit || isMine(task);
            return (
              <View
                key={task.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: colors.washi,
                }}
              >
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={[task.title, details].filter(Boolean).join(", ")}
                  accessibilityState={{ checked: task.done, disabled: !canTick }}
                  disabled={!canTick}
                  onPress={() => void change(task, { done: !task.done })}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: 60,
                    paddingVertical: 8,
                  }}
                >
                  <View
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 8,
                      borderWidth: 2,
                      borderColor: colors.indigo,
                      backgroundColor: task.done ? colors.indigo : "transparent",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {task.done ? <Icon name="check" size={16} color={colors.white} /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      color={task.done ? "muted" : "ink"}
                      style={{ textDecorationLine: task.done ? "line-through" : "none" }}
                    >
                      {task.title}
                    </Text>
                    {due ? (
                      <Text variant="caption" color={late ? "vermilion" : "muted"}>
                        {due}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                {canEdit ? (
                  <IconButton
                    accessibilityLabel={t("tasks.details", { title: task.title })}
                    onPress={() => {
                      if (!task.id.startsWith(PENDING)) setOpenId(task.id);
                    }}
                  >
                    {person ? (
                      <Avatar seed={person.avatarSeed} size={34} />
                    ) : (
                      <NobodyFace size={34} />
                    )}
                  </IconButton>
                ) : person ? (
                  <Avatar seed={person.avatarSeed} size={34} />
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}
      {open ? (
        <TaskSheet
          task={open}
          crew={crew.filter((m) => m.status === "active")}
          locale={getLocales()[0]?.languageTag ?? "en"}
          onChange={(patch) => void change(open, patch)}
          onRemove={() => void remove(open)}
          onClose={() => setOpenId(undefined)}
        />
      ) : null}
      {canEdit ? (
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Input
              label={t("tasks.newLabel")}
              value={title}
              onChangeText={setTitle}
              maxLength={120}
              returnKeyType="done"
              onSubmitEditing={() => void add()}
            />
          </View>
          <IconButton
            accessibilityLabel={t("tasks.add")}
            variant="primary"
            onPress={() => void add()}
          >
            <Icon name="plus" color={colors.white} />
          </IconButton>
        </View>
      ) : null}
      {message ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
    </View>
  );
}
