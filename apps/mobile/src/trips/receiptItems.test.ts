import { minorToText } from "./money";
import { itemsBody, shareItems, type ReceiptLine } from "./ReceiptItems";

const line = (amountMinor: number, ...uids: string[]): ReceiptLine => ({
  name: "x",
  amountMinor,
  currency: "EUR",
  uids,
});

test("tax goes on top in proportion and every cent is paid", () => {
  const lines = [line(1000, "a", "b", "c"), line(500, "a")];
  const got = shareItems(lines, 1655);
  expect(Object.values(got).reduce((n, x) => n + x, 0)).toBe(1655);
  expect(got["a"]).toBeGreaterThan(got["b"] ?? 0);
  expect(Math.abs((got["b"] ?? 0) - (got["c"] ?? 0))).toBeLessThanOrEqual(1);
});

test("someone who had nothing pays nothing", () => {
  expect(itemsBody([line(100, "a")], 90)).toEqual({
    method: "exact",
    parts: [{ uid: "a", value: 90 }],
  });
});

test("an amount turns into what the amount field takes", () => {
  expect(minorToText(5, "EUR")).toBe("0.05");
  expect(minorToText(1250, "EUR")).toBe("12.50");
  expect(minorToText(125000, "VND")).toBe("125000");
});
