import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Appearance, useColorScheme } from "react-native";

import { fontFamily } from "./fonts";
import { saveLook, type Look } from "./look";
import { darkPalette, hitArea, lightPalette, radius, type Palette } from "./tokens";

export interface Theme {
  scheme: "light" | "dark";
  colors: Palette;
  fontFamily: typeof fontFamily;
  radius: typeof radius;
  hitArea: typeof hitArea;
}

const themes = {
  light: { scheme: "light", colors: lightPalette, fontFamily, radius, hitArea },
  dark: { scheme: "dark", colors: darkPalette, fontFamily, radius, hitArea },
} as const satisfies Record<string, Theme>;

interface LookApi {
  /** What the person chose. */
  look: Look;
  setLook: (look: Look) => void;
  /** Says whether their plan includes dark mode. While it does not, the app stays light and keeps the choice. */
  allowDark: (allowed: boolean) => void;
}

const ThemeContext = createContext<Theme>(themes.light);
const LookContext = createContext<LookApi>({
  look: "light",
  setLook: () => undefined,
  allowDark: () => undefined,
});

/** Light unless the person chose otherwise. `initial` is the choice kept on the phone. */
export function ThemeProvider({
  children,
  initial = "light",
}: {
  children: ReactNode;
  initial?: Look;
}) {
  const phone = useColorScheme();
  const [look, choose] = useState(initial);
  // The plan is asked after the first screen shows. Until then the kept choice stands.
  const [allowed, allowDark] = useState(true);
  const wanted = allowed ? look : "light";
  const scheme = wanted === "system" ? (phone === "dark" ? "dark" : "light") : wanted;

  // The keyboard and the phone's own dialogs follow the app, not the other way round.
  useEffect(
    () => Appearance.setColorScheme(wanted === "system" ? "unspecified" : wanted),
    [wanted],
  );

  const setLook = useCallback((next: Look) => {
    choose(next);
    void saveLook(next).catch(() => undefined);
  }, []);
  const api = useMemo(() => ({ look, setLook, allowDark }), [look, setLook]);
  return (
    <LookContext.Provider value={api}>
      <ThemeContext.Provider value={themes[scheme]}>{children}</ThemeContext.Provider>
    </LookContext.Provider>
  );
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

export function useLook(): LookApi {
  return useContext(LookContext);
}
