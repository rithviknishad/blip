import { useTranslation } from "react-i18next";

/** The map alone. The HUD is in AppLayout. The heading is for screen readers. */
export function HomePage() {
  const { t } = useTranslation("common");
  return (
    <main>
      <h1 className="sr">{t("app_name")}</h1>
    </main>
  );
}
