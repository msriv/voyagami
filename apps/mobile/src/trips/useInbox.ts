import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import type { components } from "@voyagami/api-client";

import { useAuth } from "@/auth";

import { partitionTrips, todayIso, type Trip } from "./summary";
import type { Activity } from "./WhatChanged";

type Schemas = components["schemas"];
type TripName = Pick<Trip, "id" | "title">;

export type Need = { key: string; trip: TripName } & (
  | { kind: "vote"; poll: Schemas["Poll"] }
  | { kind: "owe"; toUid: string; amountMinor: number; currency: string }
  | { kind: "task"; task: Schemas["Task"] }
);

export interface Inbox {
  needs: Need[];
  updates: (Activity & { trip: TripName })[];
  crew: Schemas["Member"][];
}

/** What one trip asks of me: votes I have not cast, money I owe, and my open jobs. */
export function needsOf(
  trip: TripName,
  me: string,
  polls: Schemas["Poll"][],
  balances: Schemas["Balances"] | undefined,
  tasks: Schemas["Task"][],
): Need[] {
  const name = { id: trip.id, title: trip.title };
  return [
    ...polls
      .filter((p) => p.status === "open" && p.myVote.length === 0)
      .map((poll) => ({ kind: "vote" as const, key: `v${poll.id}`, trip: name, poll })),
    ...(balances?.transfers ?? [])
      .filter((x) => x.fromUid === me)
      .map((x) => ({
        kind: "owe" as const,
        key: `o${trip.id}${x.toUid}`,
        trip: name,
        toUid: x.toUid,
        amountMinor: x.amountMinor,
        currency: balances?.currency ?? "",
      })),
    ...tasks
      .filter((x) => !x.done && x.assigneeUid === me)
      .map((task) => ({ kind: "task" as const, key: `t${task.id}`, trip: name, task })),
  ];
}

// shortcut: asks for each trip's lists by themselves, so it looks at this many trips; needs one list from the server when people have more.
const TRIPS = 6;
const UPDATES = 30;

export type InboxState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; inbox: Inbox };

/** Everything the Notifications screen lists, put together from the trips. Read again on every visit. */
export function useInbox(me: string | undefined) {
  const { api } = useAuth();
  const [state, setState] = useState<InboxState>({ kind: "loading" });

  const load = useCallback(async () => {
    if (!me) return;
    try {
      const { trips } = await api.unwrap(api.GET("/v1/trips"));
      const { upcoming, past } = partitionTrips(trips, todayIso());
      // Trips that are over come after the rest, but stay in: that is when people settle up.
      const looked = await Promise.all(
        [...upcoming, ...past].slice(0, TRIPS).map(async (trip) => {
          const params = { path: { tripId: trip.id } };
          // One list that fails must not hide the others.
          const or = <T, E>(p: Promise<T>, fallback: E) => p.catch(() => fallback);
          const over = past.includes(trip);
          const [polls, balances, tasks, changes, members] = await Promise.all([
            over
              ? { polls: [] }
              : or(api.unwrap(api.GET("/v1/trips/{tripId}/polls", { params })), { polls: [] }),
            or(api.unwrap(api.GET("/v1/trips/{tripId}/balances", { params })), undefined),
            over
              ? { tasks: [] }
              : or(api.unwrap(api.GET("/v1/trips/{tripId}/tasks", { params })), { tasks: [] }),
            or(api.unwrap(api.GET("/v1/trips/{tripId}/activity", { params })), { activity: [] }),
            or(api.unwrap(api.GET("/v1/trips/{tripId}/members", { params })), { members: [] }),
          ]);
          return {
            needs: needsOf(trip, me, polls.polls, balances, tasks.tasks),
            updates: changes.activity
              .filter((a) => a.actorUid !== me)
              .map((a) => ({ ...a, trip: { id: trip.id, title: trip.title } })),
            crew: members.members,
          };
        }),
      );
      setState({
        kind: "ready",
        inbox: {
          needs: looked.flatMap((x) => x.needs),
          updates: looked
            .flatMap((x) => x.updates)
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(0, UPDATES),
          crew: looked.flatMap((x) => x.crew),
        },
      });
    } catch {
      setState((s) => (s.kind === "ready" ? s : { kind: "error" }));
    }
  }, [api, me]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return { state, load };
}
