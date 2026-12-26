import { useConnection } from "@/Utils/request/connectivity";
import { WifiOffIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The one notice that says why the buttons of a screen are disabled. */
export function ConnectionNote() {
  const { t } = useTranslation("hud");
  const connection = useConnection();
  if (connection === "online") return null;
  return (
    <p
      role="status"
      className="mb-3 flex items-center gap-3 rounded-md bg-hud-raised px-4 py-3 text-sm text-warn"
    >
      <WifiOffIcon aria-hidden className="size-5 shrink-0" />
      {t(connection === "offline" ? "offline" : "server_unreachable")}
    </p>
  );
}
