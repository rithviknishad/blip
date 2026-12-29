import { cardSlotAtom } from "@/atoms/hud";
import { mapInsetsAtom } from "@/atoms/map";
import { heightOf } from "@/components/Hud/useReach";
import { Button } from "@/components/ui/button";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { useAtomValue, useSetAtom } from "jotai";
import { XIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

interface SpotCardProps {
  icon: ReactNode;
  title: string;
  /** What it is, or how far away. */
  sub: string | null;
  /** The text under it. */
  children: ReactNode;
  /** The buttons. */
  acts: ReactNode;
  onClose: () => void;
}

/** The card of a spot on the map that is no mission yet. Stands where a mission's does. */
export function SpotCard({
  icon,
  title,
  sub,
  children,
  acts,
  onClose,
}: SpotCardProps) {
  const { t } = useTranslation("common");
  const docked = useIsDocked();
  const slot = useAtomValue(cardSlotAtom);
  const setInsets = useSetAtom(mapInsetsAtom);
  const card = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  // The map keeps the marker in the part that stays free.
  useEffect(() => {
    const stack = slot?.parentElement;
    if (docked || !card.current || !stack) return;
    const observer = new ResizeObserver(() => {
      // Hidden while the user types. The map stays where it is.
      if (card.current?.offsetHeight)
        setInsets({ left: 0, bottom: heightOf(stack) });
    });
    observer.observe(card.current);
    observer.observe(stack);
    return () => {
      observer.disconnect();
      setInsets({ left: 0, bottom: 0 });
    };
  }, [docked, slot, setInsets]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A field and a dialog have their own Escape.
      if (document.activeElement?.closest("form, [role=dialog]")) return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const content = (
    <section ref={card} aria-label={title} className="card glass">
      <header>
        {icon}
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="disp outline-none">
            {title}
          </h2>
          {sub && <p className="sub">{sub}</p>}
        </div>
        <Button
          variant="icon"
          className="focus-ring"
          aria-label={t("actions.close")}
          onClick={onClose}
        >
          <XIcon aria-hidden />
        </Button>
      </header>
      <p className="mt-2 text-ink-soft">{children}</p>
      <div className="acts">{acts}</div>
    </section>
  );
  if (docked) return content;
  return slot && createPortal(content, slot);
}
