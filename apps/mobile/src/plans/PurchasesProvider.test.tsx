import { act, render, waitFor } from "@testing-library/react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import Purchases from "react-native-purchases";

import { usePlanPrices, type PlanPrices } from "./prices";
import { purchasesKey, PurchasesProvider } from "./PurchasesProvider";

let mockUserId: string | undefined;
jest.mock("@/profile", () => ({ useProfile: () => ({ userId: mockUserId }) }));

const sdk = jest.mocked(Purchases);
const pkg = (identifier: string, priceString: string) => ({
  product: { identifier, priceString, introPrice: null },
});
let prices: PlanPrices = {};
function Probe() {
  prices = usePlanPrices();
  return null;
}
const setup = () =>
  render(
    <PurchasesProvider>
      <Probe />
    </PurchasesProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  prices = {};
  mockUserId = "u1";
  process.env.EXPO_PUBLIC_REVENUECAT_API_KEY = "test_abc";
  sdk.getOfferings.mockResolvedValue({
    current: {
      availablePackages: [pkg("plus_yearly:yearly", "$24.99"), pkg("trip_pass_week", "$4.99")],
    },
  } as never);
});
afterEach(() => delete process.env.EXPO_PUBLIC_REVENUECAT_API_KEY);

describe("PurchasesProvider", () => {
  it.each([
    ["no key", "", "u1"],
    ["no account yet", "test_abc", undefined],
  ])("leaves purchases off with %s", async (_, key, user) => {
    process.env.EXPO_PUBLIC_REVENUECAT_API_KEY = key;
    mockUserId = user;
    await setup();
    expect(sdk.configure).not.toHaveBeenCalled();
    expect(prices).toEqual({});
  });

  it("never gives a Test Store key to an installed release build", () => {
    const dev = __DEV__;
    const env = Constants.executionEnvironment;
    try {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = false;
      Constants.executionEnvironment = ExecutionEnvironment.Standalone;
      expect(purchasesKey()).toBe("");
      Constants.executionEnvironment = ExecutionEnvironment.StoreClient; // Expo Go
      expect(purchasesKey()).toBe("test_abc");
    } finally {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev;
      Constants.executionEnvironment = env;
    }
  });

  it("uses the account ID and names the trip before a pass is bought", async () => {
    await setup();
    await waitFor(() => expect(prices.pass?.week).toBe("$4.99"));
    expect(prices.plusYearly).toBe("$24.99");
    expect(prices.yearlyTrial).toBe(false);
    expect(sdk.configure).toHaveBeenCalledWith({ apiKey: "test_abc", appUserID: "u1" });

    const order: string[] = [];
    sdk.setAttributes.mockImplementationOnce(async () => void order.push("trip"));
    sdk.purchasePackage.mockImplementationOnce((async () => void order.push("buy")) as never);
    await act(async () => {
      await expect(prices.buy?.({ product: "trip_pass_week", tripId: "t1" })).resolves.toBe(
        "bought",
      );
    });
    expect(sdk.setAttributes).toHaveBeenCalledWith({ tripId: "t1" });
    expect(order).toEqual(["trip", "buy"]);
  });

  it("does not buy a pass when the trip could not be named", async () => {
    await setup();
    await waitFor(() => expect(prices.buy).toBeDefined());
    sdk.setAttributes.mockRejectedValueOnce(new Error("offline"));
    await expect(prices.buy?.({ product: "trip_pass_week", tripId: "t1" })).rejects.toThrow();
    expect(sdk.purchasePackage).not.toHaveBeenCalled();
  });

  it("tells cancelled and pending apart from failed", async () => {
    await setup();
    await waitFor(() => expect(prices.buy).toBeDefined());
    const buy = () => prices.buy?.({ product: "plus_yearly" });
    sdk.purchasePackage.mockRejectedValueOnce({ code: "1" });
    await expect(buy()).resolves.toBe("cancelled");
    sdk.purchasePackage.mockRejectedValueOnce({ code: "20" });
    await expect(buy()).resolves.toBe("pending");
    sdk.purchasePackage.mockRejectedValueOnce({ code: "2" });
    await expect(buy()).rejects.toEqual({ code: "2" });
  });
});
