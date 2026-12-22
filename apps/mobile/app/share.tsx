import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { pickPhotos, uploadPhoto } from "@/feed/photos";
import { useTranslation } from "@/i18n";
import { localStore } from "@/local/store";
import { useConsent } from "@/privacy/Consent";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import {
  Avatar,
  Button,
  Card,
  IconButton,
  Input,
  ListGroup,
  ListRow,
  ScreenHeader,
  Text,
} from "@/ui";
import { Icon } from "@/ui/icons";

const MAX_PHOTOS = 4;
const MAX_TEXT = 2000;
/** Must match model.PostRulesVersion in the API. Raise both when the rules below change. */
const RULES_VERSION = 1;
const RULES_KEY = "feedRules";
const rules = ["kind", "yours", "private", "legal", "removal"] as const;

/** Share a travel log with everyone. Nothing from a trip is sent except what is on this screen. */
export default function ShareScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const { displayName, avatarSeed } = useProfile();
  const { choices } = useConsent();
  const router = useRouter();
  const from = useLocalSearchParams<{ text?: string; place?: string }>();
  const [agreed, setAgreed] = useState<boolean | undefined>();
  const [text, setText] = useState((from.text ?? "").slice(0, MAX_TEXT));
  // Kept in the address, because the location search hands it back that way.
  const place = from.place ?? "";
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState<"photos" | "uploading" | "checking" | undefined>();
  const [error, setError] = useState<string | undefined>();
  // A draft whose photos are already uploaded, so a check that failed can be retried as it is.
  const draft = useRef<string | undefined>(undefined);

  useEffect(() => {
    localStore()
      .get(RULES_KEY)
      .then((v) => setAgreed(v === RULES_VERSION))
      .catch(() => setAgreed(false));
  }, []);

  // The server copies the name and the place into a draft, so a new one needs a new draft.
  useEffect(() => {
    draft.current = undefined;
  }, [displayName, place]);

  const changed = () => {
    draft.current = undefined;
    setError(undefined);
  };

  async function addPhotos() {
    if (!choices.photos) return setError(t("share.errors.photosOff"));
    setBusy("photos");
    setError(undefined);
    try {
      const picked = await pickPhotos(MAX_PHOTOS - photos.length);
      if (!picked) setError(t("share.errors.noPicker"));
      else if (picked.length > 0) {
        changed();
        setPhotos([...photos, ...picked]);
      }
    } catch {
      setError(t("share.errors.photo"));
    }
    setBusy(undefined);
  }

  async function share() {
    if (!text.trim() && photos.length === 0) return setError(t("share.errors.empty"));
    setError(undefined);
    setBusy("uploading");
    try {
      let postId = draft.current;
      if (!postId) {
        const d = await api.unwrap(
          api.POST("/v1/posts", {
            body: {
              text: text.trim(),
              place: place.trim(),
              photos: photos.length,
              rulesVersion: RULES_VERSION,
            },
          }),
        );
        for (const [i, u] of d.uploads.entries())
          await uploadPhoto(photos[i] as string, u.url, u.headers);
        draft.current = postId = d.postId;
      }
      setBusy("checking");
      const result = await api.unwrap(
        api.POST("/v1/posts/{postId}/publish", { params: { path: { postId } } }),
      );
      if (result.published) return router.dismissTo("/feed");
      draft.current = undefined; // the server deleted it
      const why = t(`share.rejected.${result.reason ?? "other"}`);
      setError(result.photo ? t("share.rejectedPhoto", { n: result.photo, why }) : why);
    } catch (e) {
      // Anything but a check that could not run needs a fresh draft next time.
      const unchecked = e instanceof ApiError && e.code === "unavailable" && draft.current;
      if (!unchecked && !(e instanceof NetworkError)) draft.current = undefined;
      setError(
        t(
          unchecked
            ? "share.errors.unchecked"
            : e instanceof NetworkError
              ? "share.errors.offline"
              : e instanceof ApiError && e.code === "rate_limited"
                ? "share.errors.tooMany"
                : "share.errors.generic",
        ),
      );
    }
    setBusy(undefined);
  }

  const header = (
    <ScreenHeader
      title={t(agreed === false ? "share.rulesTitle" : "share.title")}
      backLabel={t("share.back")}
      onBack={() => router.back()}
      {...(photos.length > 0 ? null : { scene: "memories" as const })}
    />
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.washi }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {header}
        {agreed === undefined ? null : !agreed ? (
          <>
            <Text>{t("share.rulesIntro")}</Text>
            <Card style={{ gap: 14 }}>
              {rules.map((r) => (
                <View key={r} style={{ flexDirection: "row", gap: 12 }}>
                  <Icon name="check" size={20} color={colors.indigo} />
                  <Text style={{ flex: 1 }}>{t(`share.rules.${r}`)}</Text>
                </View>
              ))}
            </Card>
            <Button
              label={t("share.agree")}
              fullWidth
              onPress={() => {
                setAgreed(true);
                void localStore()
                  .put(RULES_KEY, RULES_VERSION)
                  .catch(() => undefined);
              }}
            />
          </>
        ) : (
          <>
            <Text color="muted">{t("share.intro")}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {photos.map((uri, i) => (
                <View key={uri} style={{ flexBasis: "45%", flexGrow: 1 }}>
                  <Image
                    source={{ uri }}
                    accessible
                    accessibilityRole="image"
                    accessibilityLabel={t("share.photo", { n: i + 1 })}
                    accessibilityIgnoresInvertColors
                    style={{ aspectRatio: 4 / 3, borderRadius: radius.card }}
                  />
                  <IconButton
                    accessibilityLabel={t("share.removePhoto", { n: i + 1 })}
                    variant="secondary"
                    disabled={busy !== undefined}
                    style={{ position: "absolute", top: 8, right: 8 }}
                    onPress={() => {
                      changed();
                      setPhotos(photos.filter((p) => p !== uri));
                    }}
                  >
                    <Icon name="close" color={colors.ink} />
                  </IconButton>
                </View>
              ))}
            </View>
            {photos.length < MAX_PHOTOS ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("share.addPhotos")}
                accessibilityHint={t("share.photoHint", { count: MAX_PHOTOS })}
                accessibilityState={{ disabled: busy !== undefined, busy: busy === "photos" }}
                disabled={busy !== undefined}
                onPress={() => void addPhotos()}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 14,
                  padding: 16,
                  borderRadius: radius.card,
                  borderWidth: 2,
                  borderStyle: "dashed",
                  borderColor: colors.indigo,
                  backgroundColor: colors.white,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <View
                  style={{
                    width: 58,
                    height: 58,
                    borderRadius: 20,
                    backgroundColor: colors.gold,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {busy === "photos" ? (
                    <ActivityIndicator color={colors.ink} />
                  ) : (
                    <Icon name="camera" size={28} color={colors.ink} />
                  )}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{t("share.addPhotos")}</Text>
                  <Text variant="caption">{t("share.photoHint", { count: MAX_PHOTOS })}</Text>
                </View>
              </Pressable>
            ) : (
              <Text variant="caption">{t("share.photoHint", { count: MAX_PHOTOS })}</Text>
            )}
            <Input
              label={t("share.textLabel")}
              value={text}
              editable={busy === undefined}
              onChangeText={(v) => {
                changed();
                setText(v);
              }}
              maxLength={MAX_TEXT}
              multiline
            />
            <View style={{ gap: 6 }}>
              <Text variant="bodyStrong">{t("share.placeLabel")}</Text>
              <ListGroup>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={{ flex: 1 }}>
                    <ListRow
                      icon="pin"
                      label={place || t("share.placeAdd")}
                      detail={place ? undefined : t("share.placeHint")}
                      {...(place
                        ? { accessibilityLabel: t("share.placeChange", { place }), end: <></> }
                        : null)}
                      disabled={busy !== undefined}
                      onPress={() => {
                        setError(undefined);
                        router.push("/share-place");
                      }}
                    />
                  </View>
                  {place ? (
                    <IconButton
                      accessibilityLabel={t("share.placeRemove")}
                      disabled={busy !== undefined}
                      style={{ marginRight: 6 }}
                      onPress={() => {
                        setError(undefined);
                        router.setParams({ place: "" });
                      }}
                    >
                      <Icon name="close" size={20} color={colors.ink} />
                    </IconButton>
                  ) : null}
                </View>
              </ListGroup>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Avatar seed={avatarSeed} />
              <Text style={{ flex: 1 }}>
                {t("share.as", { name: displayName || t("profile.traveller") })}
              </Text>
            </View>
            {displayName ? null : (
              <Button
                label={t("share.addName")}
                variant="secondary"
                disabled={busy !== undefined}
                onPress={() => router.push("/onboarding/name")}
              />
            )}
            {error ? (
              <Text color="vermilion" accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
            <Button
              label={t(
                busy === "uploading"
                  ? "share.uploading"
                  : busy === "checking"
                    ? "share.checking"
                    : "share.submit",
              )}
              icon="send"
              fullWidth
              loading={busy === "uploading" || busy === "checking"}
              disabled={busy !== undefined}
              onPress={() => void share()}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
