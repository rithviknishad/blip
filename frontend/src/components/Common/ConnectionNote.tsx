import { cn } from "@/lib/utils";
import { useConnection } from "@/Utils/request/connectivity";
import { useWaiting } from "@/Utils/request/waiting";
import { CloudUploadIcon, WifiOffIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * What the connection means for the user now, or null when there is nothing to
 * say. `cannot` is what has to wait for a connection here, in one sentence.
 * Everything else is kept and sent later.
 */
export function useConnectionLine(cannot?: string): string | null {
  const { t } = useTranslation(["common", "hud"]);
  const connection = useConnection();
  const { count } = useWaiting();
  const waiting = count > 0 && t("common:connection.waiting", { count });
  if (connection === "online") return waiting || null;
  return [
    connection === "offline"
      ? t("common:connection.offline")
      : t("hud:server_unreachable"),
    cannot,
    waiting || (!cannot && t("common:connection.later")),
  ]
    .filter(Boolean)
    .join(" ");
}

/** The one notice of a sheet about the connection and what waits for it. */
export function ConnectionNote({ cannot }: { cannot?: string }) {
  const line = useConnectionLine(cannot);
  const online = useConnection() === "online";
  if (!line) return null;
  const Icon = online ? CloudUploadIcon : WifiOffIcon;
  return (
    <p
      role="status"
      className={cn(
        "mb-3 flex items-center gap-3 rounded-md bg-hud-raised px-4 py-3 text-sm",
        online ? "text-ink-soft" : "text-warn",
      )}
    >
      <Icon aria-hidden className="size-5 shrink-0" />
      {line}
    </p>
  );
}
