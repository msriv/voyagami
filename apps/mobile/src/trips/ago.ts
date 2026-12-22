import { formatDate } from "@voyagami/locale";
import type { TFunction } from "i18next";

const MINUTE = 60_000;

/** How long ago something was, in words: "Just now", "12 min ago", "3 h ago", "2 days ago", then the date. */
export function ago(at: string, t: TFunction, locale: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(at)) / MINUTE);
  if (minutes < 1) return t("ago.now");
  if (minutes < 60) return t("ago.minutes", { count: minutes });
  if (minutes < 24 * 60) return t("ago.hours", { count: Math.floor(minutes / 60) });
  const days = Math.floor(minutes / (24 * 60));
  return days < 7 ? t("ago.days", { count: days }) : formatDate(new Date(at), locale);
}
