import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { ApiError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { useTranslation } from "@/i18n";
import { Button, Card, Text } from "@/ui";

type Job = components["schemas"]["RecapVideo"];
type State = { kind: "loading" } | { kind: "off" } | { kind: "none" } | { kind: "job"; job: Job };

const POLL_MS = 3000;

/** Shares the video itself; the link is for one download and stops working after an hour. */
async function shareVideo(url: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  // Loaded only now, like the photo picker, so tests and older builds can do without them.
  const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
  const Sharing = require("expo-sharing") as typeof import("expo-sharing");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const file = await File.downloadFileAsync(url, new File(Paths.cache, "voyagami-trip.mp4"), {
    idempotent: true,
  });
  await Sharing.shareAsync(file.uri, { mimeType: "video/mp4", UTI: "public.mpeg-4" });
}

/** Make the recap as a vertical video and share it. Hidden while the server has no renderer (503). */
export function RecapVideo({ tripId, canEdit }: { tripId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const { api } = useAuth();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const refresh = useCallback(async () => {
    try {
      const job = await api.unwrap(
        api.GET("/v1/trips/{tripId}/recap/video", { params: { path: { tripId } } }),
      );
      setState({ kind: "job", job });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState({ kind: "none" });
      else if (e instanceof ApiError && e.status === 503) setState({ kind: "off" });
      // Any other failure keeps what is on screen; the next poll or visit tries again.
    }
  }, [api, tripId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const running =
    state.kind === "job" && (state.job.state === "queued" || state.job.state === "rendering");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [running, refresh]);

  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      const job = await api.unwrap(
        api.POST("/v1/trips/{tripId}/recap/video", { params: { path: { tripId } } }),
      );
      setState({ kind: "job", job });
    } catch (e) {
      if (e instanceof ApiError && e.status === 503) setState({ kind: "off" });
      else setError(t("recapVideo.startError"));
    } finally {
      setBusy(false);
    }
  }

  async function share(url: string) {
    setBusy(true);
    setError(undefined);
    try {
      await shareVideo(url);
    } catch {
      setError(t("recapVideo.shareError"));
      void refresh(); // a fresh link, in case this one ran out
    } finally {
      setBusy(false);
    }
  }

  if (state.kind === "loading" || state.kind === "off") return null;
  if (state.kind === "none" && !canEdit) return null;

  const job = state.kind === "job" ? state.job : undefined;
  const limits = job
    ? [
        job.maxSeconds > 0
          ? t("recapVideo.length", { seconds: job.maxSeconds })
          : t("recapVideo.fullLength"),
        job.watermark ? t("recapVideo.watermark") : t("recapVideo.noWatermark"),
      ].join(" ")
    : t("recapVideo.freeNote");

  return (
    <Card style={{ gap: 8 }}>
      <Text variant="bodyStrong" heading>
        {t("recapVideo.title")}
      </Text>
      <Text variant="caption">{limits}</Text>
      <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
        {job && running ? <Text>{t("recapVideo.working", { percent: job.progress })}</Text> : null}
        {job?.state === "failed" ? <Text>{job.error ?? t("recapVideo.failed")}</Text> : null}
        {error ? <Text>{error}</Text> : null}
      </View>
      {job?.state === "ready" && job.url ? (
        <Button
          label={t("recapVideo.share")}
          icon="share"
          fullWidth
          loading={busy}
          onPress={() => void share(job.url ?? "")}
        />
      ) : null}
      {canEdit && !running ? (
        <Button
          label={t(job ? "recapVideo.again" : "recapVideo.make")}
          icon="film"
          fullWidth
          variant={job?.state === "ready" ? "ghost" : "primary"}
          loading={busy}
          onPress={() => void start()}
        />
      ) : null}
    </Card>
  );
}
