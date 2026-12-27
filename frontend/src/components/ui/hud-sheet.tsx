import { mapInsetsAtom } from "@/atoms/map";
import { Button } from "@/components/ui/button";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { useSetAtom } from "jotai";
import { ArrowLeftIcon, XIcon } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

/** A finger that moves less than this is a tap. Pixels. */
const DRAG_START = 6;
/** Pulled down this far, the sheet closes. Pixels. */
const CLOSE_AFTER = 120;
/** So does a quick flick. Pixels per ms. */
const FLICK = 0.5;

interface SheetContextValue {
  close: () => void;
  dragHandlers: Pick<
    ComponentProps<"div">,
    "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel"
  >;
}
const SheetContext = createContext<SheetContextValue | null>(null);

interface HudSheetProps {
  label: string;
  onClose: () => void;
  /** Keeps its full height even with little in it, so lists do not jump. */
  tall?: boolean;
  /** Steps aside without losing what is in it, for example to pick a spot. */
  minimised?: boolean;
  /** A `SheetHeader`, a `SheetBody` and maybe a `SheetFooter`. */
  children: ReactNode;
}

/**
 * A panel over the live map, which stays usable. On a phone it comes up from
 * the bottom and can be pulled down to close it. From 1024 px it docks at the
 * left. Escape closes it.
 */
export function HudSheet({
  label,
  onClose,
  tall = false,
  minimised = false,
  children,
}: HudSheetProps) {
  const docked = useIsDocked();
  const setInsets = useSetAtom(mapInsetsAtom);
  const ref = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState(0);
  const drag = useRef<{
    y: number;
    lastY: number;
    time: number;
    speed: number;
  }>(null);

  // Tells the map which part of it is still visible.
  useEffect(() => {
    const sheet = ref.current;
    if (minimised || !sheet) return;
    const observer = new ResizeObserver(() => {
      setInsets(
        docked
          ? { left: sheet.offsetLeft + sheet.offsetWidth, bottom: 0 }
          : { left: 0, bottom: sheet.offsetHeight },
      );
    });
    observer.observe(sheet);
    return () => {
      observer.disconnect();
      setInsets({ left: 0, bottom: 0 });
    };
  }, [docked, minimised, setInsets]);

  useEffect(() => {
    if (minimised) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Dialogs and open lists live outside the sheet and handle it themselves.
      // In a form, one key must not throw away what was typed.
      const focused = document.activeElement;
      const ours =
        focused === document.body ||
        ref.current?.contains(focused) ||
        focused?.closest("[data-map-stage]");
      if (ours && !focused?.closest("form")) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [minimised, onClose]);

  const endDrag = () => {
    drag.current = null;
    setOffset(0);
  };
  const dragHandlers: SheetContextValue["dragHandlers"] = docked
    ? {}
    : {
        onPointerDown({ target, clientY, timeStamp }: PointerEvent) {
          if ((target as HTMLElement).closest("button, a")) return;
          drag.current = {
            y: clientY,
            lastY: clientY,
            time: timeStamp,
            speed: 0,
          };
        },
        onPointerMove(event) {
          const state = drag.current;
          if (!state) return;
          const moved = event.clientY - state.y;
          if (offset === 0) {
            if (moved < DRAG_START) return;
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          const elapsed = Math.max(1, event.timeStamp - state.time);
          state.speed = (event.clientY - state.lastY) / elapsed;
          state.lastY = event.clientY;
          state.time = event.timeStamp;
          setOffset(Math.max(0, moved));
        },
        onPointerUp() {
          const speed = drag.current?.speed ?? 0;
          if (offset > CLOSE_AFTER || (offset > DRAG_START && speed > FLICK))
            onClose();
          endDrag();
        },
        onPointerCancel: endDrag,
      };

  return (
    <SheetContext.Provider value={{ close: onClose, dragHandlers }}>
      <section
        ref={ref}
        aria-label={label}
        data-slot="hud-sheet"
        inert={minimised}
        style={offset ? { transform: `translateY(${offset}px)` } : undefined}
        className={cn(
          // The on-screen keyboard covers the page, so the sheet stands on it.
          "sheet bottom-(--keyboard) max-h-[min(84%,760px,calc(100%-var(--keyboard)-var(--safe-t)-12px))] lg:bottom-3 lg:max-h-none",
          tall && "h-full lg:h-auto",
          !offset && "transition-[translate,opacity] duration-(--t-mid)",
          // Only on its way out does it stay visible until the end. Coming back, it can be
          // seen at once, or it would refuse the focus that it gets in that moment.
          !offset && minimised && "transition-[translate,opacity,visibility]",
          minimised &&
            "invisible translate-y-full opacity-0 lg:-translate-x-full lg:translate-y-0",
        )}
      >
        <span className="grab" />
        {children}
      </section>
    </SheetContext.Provider>
  );
}

interface SheetHeaderProps {
  title: ReactNode;
  /** Shown as an arrow before the title. */
  onBack?: () => void;
  /** One or two icon buttons or links, before the close button. */
  children?: ReactNode;
}

/** The title row. It takes the focus when the sheet's content changes. */
export function SheetHeader({ title, onBack, children }: SheetHeaderProps) {
  const { t } = useTranslation();
  const sheet = useContext(SheetContext);
  if (!sheet) throw new Error("Use SheetHeader inside HudSheet");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  return (
    <div
      className={cn("head shrink-0 touch-none", onBack && "pl-2")}
      {...sheet.dragHandlers}
    >
      {onBack && (
        <Button variant="icon" aria-label={t("actions.back")} onClick={onBack}>
          <ArrowLeftIcon aria-hidden />
        </Button>
      )}
      <h1
        ref={heading}
        tabIndex={-1}
        className="disp line-clamp-3 min-w-0 wrap-anywhere outline-none"
      >
        {title}
      </h1>
      {children}
      <Button
        variant="icon"
        aria-label={t("actions.close")}
        onClick={sheet.close}
      >
        <XIcon aria-hidden />
      </Button>
    </div>
  );
}

/** The scrolling part. */
export function SheetBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("body min-h-0 flex-1", className)} {...props} />;
}

/** Always visible, within reach of the thumb. For the main action. */
export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex shrink-0 gap-2 border-t border-hud-line px-4 pt-3 pb-[calc(var(--safe-b)+14px)]",
        className,
      )}
      {...props}
    />
  );
}
