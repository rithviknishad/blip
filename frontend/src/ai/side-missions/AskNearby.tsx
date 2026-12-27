import { lineFor, offersFor, showOffers } from "@/ai/side-missions/offers";
import { say } from "@/ai/side-missions/say";
import { useWorld } from "@/world/useWorld";
import { useTranslation } from "react-i18next";

/** The way to ask for side missions while Blip's AI can't be asked. */
export function AskNearby({ className }: { className?: string }) {
  const { t } = useTranslation("suggest");
  const world = useWorld();
  const ask = async () => {
    const offers = await offersFor(0, { world, ai: false });
    if (offers.length > 0) showOffers(offers, world, { by: "me" });
    say(lineFor(offers, world));
  };
  return (
    <button type="button" className={className} onClick={() => void ask()}>
      {t("list")}
    </button>
  );
}
