import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Link } from "@tanstack/react-router";
import { MapPinnedIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The map alone, with the way into the place book. Phase 1 adds the HUD. */
export function HomePage() {
  const { t } = useTranslation(["place", "common"]);
  return (
    <main className="top">
      <h1 className="sr">{t("common:app_name")}</h1>
      <Link to="/places" className={cn(buttonVariants(), "glass focus-ring")}>
        <MapPinnedIcon aria-hidden />
        {t("list_title")}
      </Link>
    </main>
  );
}
