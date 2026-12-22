import { useFonts } from "expo-font";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";

import { AuthProvider, useAuth } from "@/auth";
import "@/i18n";
import { installRemoteLog, reporter } from "@/logging/remoteLog";
import { PaywallProvider } from "@/plans/Paywall";
import { PurchasesProvider } from "@/plans/PurchasesProvider";
import { AnalyticsSender } from "@/analytics/Analytics";
import { ConsentProvider } from "@/privacy/Consent";
import { TourProvider } from "@/tour/Tour";
import { ProfileProvider } from "@/profile";
import { fontAssets, loadLook, ThemeProvider, useTheme, type Look } from "@/theme";

// Shows a render error on screen with Retry and Reset buttons instead of a blank screen.
export { ErrorScreen as ErrorBoundary } from "@/ErrorScreen";

installRemoteLog();
void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [look, setLook] = useState<Look | undefined>();
  const ready = (fontsLoaded || fontError !== null) && look !== undefined;

  // Read before the first screen, so a dark app never opens with a white flash.
  useEffect(() => {
    loadLook().then(setLook, () => setLook("light"));
  }, []);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <ThemeProvider initial={look}>
      <AuthProvider>
        <ProfileProvider>
          <Bar />
          <ConsentProvider>
            <AnalyticsSender />
            <PurchasesProvider>
              <TourProvider>
                <Screens />
              </TourProvider>
            </PurchasesProvider>
          </ConsentProvider>
        </ProfileProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function Bar() {
  return <StatusBar style={useTheme().scheme === "dark" ? "light" : "dark"} />;
}

// Signed-in people only reach the tabs; everyone else only reaches sign-in. Nothing shows
// until the saved session has been read, so a returning person never sees sign-in flash by.
function Screens() {
  const { status } = useAuth();
  const router = useRouter();
  const previous = useRef(status);
  const pathname = usePathname();

  useEffect(() => reporter.setRoute(pathname), [pathname]);

  // When the session changes after launch, the screen we were on is now guarded off, so go to the
  // new start screen. The first read after launch is skipped so deep links keep working.
  useEffect(() => {
    if (previous.current !== "loading" && previous.current !== status) {
      router.replace("/");
    }
    previous.current = status;
  }, [status, router]);

  const { colors } = useTheme();
  if (status === "loading") return null;
  const signedIn = status === "signedIn";
  return (
    <PaywallProvider>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.washi } }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="gallery" />
          <Stack.Screen name="privacy" />
          <Stack.Screen name="onboarding/region" />
          <Stack.Screen name="onboarding/name" />
          <Stack.Screen name="onboarding/style" />
          <Stack.Screen name="onboarding/connect" />
          <Stack.Screen name="trips/new" options={{ presentation: "modal" }} />
          <Stack.Screen name="trips/[id]" />
          <Stack.Screen name="trips/[id]/itinerary" />
          <Stack.Screen name="trips/[id]/start" />
          <Stack.Screen name="trips/[id]/dates" />
          <Stack.Screen name="trips/[id]/places" />
          <Stack.Screen name="trips/[id]/add-place" />
          <Stack.Screen name="trips/[id]/money" />
          <Stack.Screen name="trips/[id]/bookings" />
          <Stack.Screen name="trips/[id]/journal" />
          <Stack.Screen name="trips/[id]/crew" />
          <Stack.Screen name="trips/[id]/polls" />
          <Stack.Screen name="trips/[id]/stays" />
          <Stack.Screen name="trips/[id]/picks" />
          <Stack.Screen name="trips/[id]/ask" />
          <Stack.Screen name="trips/[id]/experiences" />
          <Stack.Screen name="help" />
          <Stack.Screen name="trips/[id]/place" />
          <Stack.Screen name="trips/[id]/live" />
          <Stack.Screen name="trips/[id]/comments" />
          <Stack.Screen name="plans" />
          <Stack.Screen name="manage-subscription" />
          <Stack.Screen name="trial-end" />
          <Stack.Screen name="trips/[id]/settle" />
          <Stack.Screen name="trips/[id]/sync" />
          <Stack.Screen name="join" />
          <Stack.Screen name="demo" />
          <Stack.Screen name="share" />
          <Stack.Screen name="share-place" />
          <Stack.Screen name="trips/[id]/add-booking" />
          <Stack.Screen name="trips/[id]/add-expense" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </PaywallProvider>
  );
}
