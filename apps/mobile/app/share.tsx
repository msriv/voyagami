import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Image, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { pickPhotos, uploadPhoto } from "@/feed/photos";
import { useTranslation } from "@/i18n";
import { localStore } from "@/local/store";
import { useConsent } from "@/privacy/Consent";
import { useProfile } from "@/profile";
import { useTheme } from "@/theme";
import { Avatar, Button, Card, IconButton, Input, Text } from "@/ui";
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
  const [place, setPlace] = useState(from.place ?? "");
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

  // The server copies the name into a draft, so a new name needs a new draft.
  useEffect(() => {
    draft.current = undefined;
  }, [displayName]);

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
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <IconButton
        accessibilityLabel={t("share.back")}
        variant="secondary"
        onPress={() => router.back()}
      >
        <Icon name="back" color={colors.ink} />
      </IconButton>
      <Text variant="title" heading style={{ flex: 1 }}>
        {t(agreed === false ? "share.rulesTitle" : "share.title")}
      </Text>
    </View>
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
            <Card style={{ gap: 12 }}>
              {rules.map((r) => (
                <Text key={r}>{t(`share.rules.${r}`)}</Text>
              ))}
            </Card>
            <Button
              label={t("share.agree")}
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
              <Button
                label={t("share.addPhotos")}
                icon="plus"
                variant="secondary"
                loading={busy === "photos"}
                disabled={busy !== undefined}
                onPress={() => void addPhotos()}
              />
            ) : null}
            <Text variant="caption">{t("share.photoHint", { count: MAX_PHOTOS })}</Text>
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
            <Input
              label={t("share.placeLabel")}
              hint={t("share.placeHint")}
              value={place}
              editable={busy === undefined}
              onChangeText={(v) => {
                changed();
                setPlace(v);
              }}
              maxLength={80}
            />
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
