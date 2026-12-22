import { formatBytes } from "@voyagami/locale";
import { getLocales } from "expo-localization";
import { Fragment, useEffect, useState } from "react";
import { Image, Linking } from "react-native";

import { ApiError, NetworkError, type components } from "@voyagami/api-client";

import { useAuth } from "@/auth";
import { uploadPhoto } from "@/feed/photos";
import { useTranslation } from "@/i18n";
import { usePlanGate } from "@/plans/usePlanGate";
import { useTheme } from "@/theme";
import { ListGroup, ListRow, Text } from "@/ui";

import { pickFile } from "./files";

type BookingFile = components["schemas"]["BookingFile"];

/**
 * The tickets and passes kept with a booking. A tap shows a picture here and opens a PDF.
 * `onBlocked` closes the sheet this is in, so the paywall is not stacked on top of it.
 */
export function BookingFiles({
  tripId,
  bookingId,
  canEdit,
  onBlocked,
}: {
  tripId: string;
  bookingId: string;
  canEdit: boolean;
  onBlocked: () => void;
}) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const { api } = useAuth();
  const gate = usePlanGate("files", tripId);
  const locale = getLocales()[0]?.languageTag ?? "en";
  const [files, setFiles] = useState<BookingFile[] | undefined>();
  const [open, setOpen] = useState<{ id: string; url: string } | undefined>();
  const [choosing, setChoosing] = useState(false);
  /** The file being opened or deleted, or "add". */
  const [busy, setBusy] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let live = true;
    api
      .unwrap(
        api.GET("/v1/trips/{tripId}/bookings/{bookingId}/files", {
          params: { path: { tripId, bookingId } },
        }),
      )
      .then((r) => live && setFiles(r.files))
      .catch(() => live && setError(t("bookings.files.loadError")));
    return () => {
      live = false;
    };
  }, [api, tripId, bookingId, t]);

  async function run(what: string, action: () => Promise<void>) {
    setBusy(what);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError && e.code === "limit_reached") return onBlocked();
      setError(
        t(e instanceof NetworkError ? "bookings.errors.offline" : "bookings.errors.generic"),
      );
    } finally {
      setBusy(undefined);
    }
  }

  const add = (kind: "pdf" | "photo") =>
    run("add", async () => {
      const picked = await pickFile(kind);
      if (picked === "tooBig") return setError(t("bookings.files.tooBig"));
      if (!picked) return;
      const { uri, contentType, size } = picked;
      const name =
        picked.name || `${t("bookings.files.photoName", { n: (files?.length ?? 0) + 1 })}.jpg`;
      const start = await api.unwrap(
        api.POST("/v1/trips/{tripId}/bookings/{bookingId}/files", {
          params: { path: { tripId, bookingId } },
          body: { name, contentType, size },
        }),
      );
      await uploadPhoto(uri, start.url, start.headers);
      const file = await api.unwrap(
        api.POST("/v1/trips/{tripId}/bookings/{bookingId}/files/{fileId}/done", {
          params: { path: { tripId, bookingId, fileId: start.fileId } },
        }),
      );
      setFiles((have) => [...(have ?? []), file]);
      setChoosing(false);
    });

  const show = (file: BookingFile) => {
    if (open?.id === file.id) return setOpen(undefined);
    void run(file.id, async () => {
      const { url } = await api.unwrap(
        api.GET("/v1/trips/{tripId}/bookings/{bookingId}/files/{fileId}/download", {
          params: { path: { tripId, bookingId, fileId: file.id } },
        }),
      );
      setOpen({ id: file.id, url });
      // shortcut: a PDF opens in the browser and needs a signal, keep a copy on the phone when tickets must work offline.
      if (!file.contentType.startsWith("image/")) await Linking.openURL(url);
    });
  };

  const remove = (file: BookingFile) =>
    run(file.id, async () => {
      await api.unwrap(
        api.DELETE("/v1/trips/{tripId}/bookings/{bookingId}/files/{fileId}", {
          params: { path: { tripId, bookingId, fileId: file.id } },
        }),
      );
      setFiles((have) => have?.filter((f) => f.id !== file.id));
      setOpen(undefined);
    });

  return (
    <>
      {files?.length === 0 && !canEdit ? (
        <Text color="muted">{t("bookings.files.empty")}</Text>
      ) : null}
      {files?.length || canEdit ? (
        <ListGroup>
          {files?.map((f) => (
            <Fragment key={f.id}>
              <ListRow
                label={f.name}
                detail={formatBytes(f.size, locale)}
                icon="ticket"
                tint={colors.matcha}
                loading={busy === f.id}
                onPress={() => show(f)}
              />
              {open?.id === f.id && f.contentType.startsWith("image/") ? (
                <Image
                  source={{ uri: open.url }}
                  accessibilityLabel={f.name}
                  resizeMode="contain"
                  style={{ height: 380, margin: 14, borderRadius: radius.card }}
                />
              ) : null}
              {open?.id === f.id && canEdit ? (
                <ListRow
                  label={t("bookings.files.remove")}
                  icon="trash"
                  tint={colors.gold}
                  onPress={() => void remove(f)}
                />
              ) : null}
            </Fragment>
          ))}
          {canEdit ? (
            <ListRow
              label={t("bookings.files.add")}
              icon="plus"
              tint={colors.indigoSoft}
              loading={busy === "add"}
              onPress={() => {
                if (gate.loaded && !gate.allowed) onBlocked();
                gate.run(() => setChoosing(!choosing));
              }}
            />
          ) : null}
          {choosing ? (
            <ListRow
              label={t("bookings.files.pdf")}
              icon="ticket"
              tint={colors.gold}
              disabled={busy !== undefined}
              onPress={() => void add("pdf")}
            />
          ) : null}
          {choosing ? (
            <ListRow
              label={t("bookings.files.photo")}
              icon="camera"
              tint={colors.gold}
              disabled={busy !== undefined}
              onPress={() => void add("photo")}
            />
          ) : null}
        </ListGroup>
      ) : null}
      {error ? (
        <Text color="vermilion" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </>
  );
}
