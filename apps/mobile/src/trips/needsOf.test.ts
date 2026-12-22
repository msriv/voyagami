import { needsOf } from "./useInbox";

const trip = { id: "t1", title: "Hanoi" };
const poll = (id: string, status: "open" | "closed", myVote: string[]) => ({
  id,
  question: "Dinner?",
  options: [],
  multi: false,
  status,
  createdBy: "u2",
  myVote,
  voters: 1,
});

it("asks for votes not cast, money I owe and my open jobs, and nothing else", () => {
  const needs = needsOf(
    trip,
    "u1",
    [poll("p1", "open", []), poll("p2", "open", ["a"]), poll("p3", "closed", [])],
    {
      currency: "VND",
      balances: [],
      transfers: [
        { fromUid: "u1", toUid: "u2", amountMinor: 500 },
        { fromUid: "u3", toUid: "u1", amountMinor: 900 },
      ],
    },
    [
      { id: "k1", title: "Visa", done: false, assigneeUid: "u1" },
      { id: "k2", title: "SIM", done: true, assigneeUid: "u1" },
      { id: "k3", title: "Cab", done: false },
    ],
  );
  expect(needs.map((n) => n.key)).toEqual(["vp1", "ot1u2", "tk1"]);
});
