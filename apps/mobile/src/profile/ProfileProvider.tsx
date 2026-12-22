import { defaultCurrency, defaultUnits, localeFor, type Units } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/auth";
import { localStore } from "@/local/store";

interface ProfileValue {
  /** Stable account ID, once the profile has loaded. */
  userId: string | undefined;
  displayName: string | undefined;
  avatarSeed: string | undefined;
  /** True when the profile has loaded without a name and the person has not put the question off. */
  needsName: boolean;
  /** Stops asking for a name until the next sign-in on this phone. */
  putOffName: () => void;
  /** What the person said they enjoy at sign-up or since. */
  interests: readonly string[];
  /** ISO 3166-1 region, or null until the person or the phone gives one. */
  region: string | null;
  /** ISO 4217 code, or "" when unknown. */
  currency: string;
  units: Units;
  /** Locale for formatting dates, numbers and money: device language, home region. */
  locale: string;
  /** Re-reads the profile after a change, so formatting follows at once. */
  reload: () => Promise<void>;
}

/** Cleared on sign-out with the rest of the local store. */
const NAME_LATER = "nameLater";

const NO_INTERESTS: readonly string[] = [];

const ProfileContext = createContext<ProfileValue | null>(null);

type Me = {
  id: string;
  displayName?: string | undefined;
  avatarSeed?: string | undefined;
  travelStyle?: { interests?: string[] };
  homeRegion?: string | undefined;
  homeCurrency?: string | undefined;
  units?: Units & { firstWeekday: number };
  regionSource?: "device" | "confirmed";
};

/**
 * The signed-in person's profile with phone-based fallbacks, so screens always have a region,
 * currency and units to format with, even offline or before the profile loads.
 */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const { api, status } = useAuth();
  const [me, setMe] = useState<Me | undefined>();
  const [nameLater, setNameLater] = useState<boolean | undefined>();

  const reload = useCallback(async () => {
    try {
      setMe(await api.unwrap(api.GET("/v1/me")));
    } catch {
      // Keep what we have; screens fall back to the phone's settings.
    }
  }, [api]);

  useEffect(() => {
    if (status !== "signedIn") {
      setMe(undefined);
      setNameLater(undefined);
      return;
    }
    void reload();
    localStore()
      .get(NAME_LATER)
      .then((v) => setNameLater(v === true))
      .catch(() => setNameLater(false));
  }, [status, reload]);

  const putOffName = useCallback(() => {
    setNameLater(true);
    void localStore()
      .put(NAME_LATER, true)
      .catch(() => undefined);
  }, []);

  const value = useMemo<ProfileValue>(() => {
    const device = getLocales()[0];
    const tag = device?.languageTag ?? "en";
    // Until the person confirms, the saved values are placeholders (unknown region and currency),
    // so the phone's settings are used instead.
    const saved = me?.regionSource === "confirmed" ? me : undefined;
    const region = saved?.homeRegion ?? device?.regionCode ?? null;
    return {
      userId: me?.id,
      displayName: me?.displayName,
      avatarSeed: me?.avatarSeed,
      needsName: me !== undefined && !me.displayName && nameLater === false,
      putOffName,
      interests: me?.travelStyle?.interests ?? NO_INTERESTS,
      region,
      currency: saved?.homeCurrency ?? defaultCurrency(region) ?? "",
      units: saved?.units ?? defaultUnits(region, tag),
      locale: localeFor(tag, region),
      reload,
    };
  }, [me, nameLater, putOffName, reload]);

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("useProfile must be used inside ProfileProvider");
  return value;
}
