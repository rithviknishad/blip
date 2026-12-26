import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** One message in the middle of the screen, for when there is nothing else. */
export function FullPage({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <main className="absolute inset-0 z-10 grid place-items-center overflow-y-auto p-6">
      <div className="max-w-sm rounded-lg bg-hud p-6 shadow-hud">
        <h1 className="disp text-xl uppercase">{title}</h1>
        <p className="mt-2 text-ink-soft">{text}</p>
        <div className="acts">{children}</div>
      </div>
    </main>
  );
}

/** Shown before the router starts, when `/config.json` cannot be read. */
export function StartFailed() {
  const { t } = useTranslation(["common", "map"]);
  return (
    <FullPage title={t("start_failed.title")} text={t("start_failed.text")}>
      <Button variant="primary" onClick={() => window.location.reload()}>
        {t("map:retry")}
      </Button>
    </FullPage>
  );
}

export function RouteCrashed({ reset }: { reset: () => void }) {
  const { t } = useTranslation(["common", "map"]);
  return (
    <FullPage title={t("crashed.title")} text={t("crashed.text")}>
      <Button variant="primary" onClick={reset}>
        {t("map:retry")}
      </Button>
    </FullPage>
  );
}

export function NotFoundPage() {
  const { t } = useTranslation(["common", "map"]);
  return (
    <FullPage title={t("not_found_page.title")} text={t("not_found_page.text")}>
      <Link to="/" className={buttonVariants({ variant: "primary" })}>
        {t("not_found_page.action")}
      </Link>
    </FullPage>
  );
}
