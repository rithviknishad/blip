import { Link } from "@tanstack/react-router";
import { ListIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The way to all missions on a phone. A wide screen has the board. */
export function ListButton() {
  const { t } = useTranslation("hud");
  return (
    <Link
      to="/missions"
      aria-label={t("all_missions")}
      className="ib glass focus-ring"
    >
      <ListIcon aria-hidden />
    </Link>
  );
}
