// Native permission modules have no JS implementation under Jest.
jest.mock("expo-contacts", () => ({
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
}));
jest.mock("expo-notifications", () => ({
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ granted: false })),
}));

// The store SDK is native too. Without a key the app never calls it.
jest.mock("react-native-purchases", () => ({
  __esModule: true,
  PURCHASES_ERROR_CODE: { PURCHASE_CANCELLED_ERROR: "1", PAYMENT_PENDING_ERROR: "20" },
  default: {
    isConfigured: jest.fn(() => Promise.resolve(false)),
    configure: jest.fn(),
    logIn: jest.fn(() => Promise.resolve()),
    getOfferings: jest.fn(),
    setAttributes: jest.fn(() => Promise.resolve()),
    purchasePackage: jest.fn(() => Promise.resolve()),
    restorePurchases: jest.fn(() => Promise.resolve()),
  },
}));

// The native map has no JS implementation; screens only need it to render children.
jest.mock("react-native-maps", () => {
  const { View, Pressable } = jest.requireActual<typeof import("react-native")>("react-native");
  const { useImperativeHandle } = jest.requireActual<typeof import("react")>("react");
  // A test moves it with fireEvent(map, "regionChangeComplete", region). The app's own moves land at once.
  const MapView = ({
    children,
    ref,
    ...rest
  }: {
    children?: unknown;
    ref?: import("react").Ref<unknown>;
    onRegionChangeComplete?: (region: unknown) => void;
  }) => {
    useImperativeHandle(ref, () => ({
      animateToRegion: (region: unknown) => rest.onRegionChangeComplete?.(region),
    }));
    return (
      <View testID="map" {...rest}>
        {children as never}
      </View>
    );
  };
  return {
    __esModule: true,
    default: MapView,
    // A joined pin has no title, so a test finds it by the ids of its stops.
    Marker: ({
      title,
      identifier,
      onPress,
    }: {
      title?: string;
      identifier?: string;
      onPress?: () => void;
    }) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`pin ${title ?? identifier}`}
        onPress={onPress}
      />
    ),
    Polyline: () => null,
    LocalTile: ({ pathTemplate }: { pathTemplate: string }) => (
      <View testID={`tiles ${pathTemplate}`} />
    ),
  };
});

// Every test starts with an empty device store and never touches native SQLite.
import { memoryStore, setLocalStore } from "../src/local/store";
beforeEach(() => {
  const store = memoryStore();
  setLocalStore(store);
  // Most tests are not about the question for a name, so it counts as put off. name.test.tsx undoes this.
  return store.put("nameLater", true);
});
