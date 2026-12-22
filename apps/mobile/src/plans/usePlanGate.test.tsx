import { renderHook } from "@testing-library/react-native";

import { usePlanGate } from "./usePlanGate";

const mockShow = jest.fn();
let mockAnswer = { loaded: false, allowed: false };
jest.mock("./Paywall", () => ({ usePaywall: () => ({ show: mockShow }) }));
jest.mock("@/entitlements", () => ({ useEntitlement: () => mockAnswer }));

describe("usePlanGate", () => {
  beforeEach(() => mockShow.mockClear());

  it.each([
    ["does the action when the plan includes it", { loaded: true, allowed: true }, true],
    ["opens the paywall when it does not", { loaded: true, allowed: false }, false],
    ["leaves it to the server while unknown", { loaded: false, allowed: false }, true],
  ])("%s", async (_, answer, acts) => {
    mockAnswer = answer;
    const action = jest.fn();
    const { result } = await renderHook(() => usePlanGate("receiptScans", "t1"));
    result.current.run(action);
    expect(action).toHaveBeenCalledTimes(acts ? 1 : 0);
    if (acts) expect(mockShow).not.toHaveBeenCalled();
    else expect(mockShow).toHaveBeenCalledWith("receiptScans");
  });
});
