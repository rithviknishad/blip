import { completedTitleAtom } from "@/atoms/hud";
import { useAtom } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/** How long the banner stays if its animation does not end. */
export const BANNER_MS = 2000;

/**
 * "Mission complete", across the map, with the title. It never blocks a tap
 * (`pointer-events: none` in `hud.css`). Reduced motion holds it instead.
 */
export function CompleteBanner() {
  const { t } = useTranslation("hud");
  const [title, setTitle] = useAtom(completedTitleAtom);

  useEffect(() => {
    if (title === null) return;
    const timer = window.setTimeout(() => setTitle(null), BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [title, setTitle]);

  // The live region is always there: one that arrives with its text is often
  // not read out. The key restarts the animation for a second mission.
  return (
    <div aria-live="polite">
      {title !== null && (
        <div className="banner-clip" key={title}>
          <div className="banner" onAnimationEnd={() => setTitle(null)}>
            <small>{t("mission_complete")}</small>
            <b>{title}</b>
          </div>
        </div>
      )}
    </div>
  );
}
