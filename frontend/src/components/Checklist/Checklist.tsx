import { useTick, type Owner } from "@/components/Checklist/useTick";
import type { ShownItem } from "@/engine/checklist";
import { cn } from "@/lib/utils";
import { Checkbox } from "@base-ui/react/checkbox";
import { CheckIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** What to bring or to look after. It reminds, and never holds anything back. */
export function Checklist({
  owner,
  items,
  heading: Heading = "h2",
  children,
}: {
  owner: Owner;
  items: readonly ShownItem[];
  heading?: "h2" | "h3";
  /** Stands under the items, such as a field for one more. */
  children?: ReactNode;
}) {
  const { t } = useTranslation("chapter");
  const { shown, tick } = useTick(owner, items);
  const id = useId();
  const left = shown.filter(({ ticked }) => !ticked).length;

  return (
    <section aria-labelledby={id} data-slot="checklist">
      <Heading id={id} className="group flex justify-between gap-3">
        {t("checklist")}
        {shown.length > 0 && (
          <span aria-live="polite" className="font-normal">
            {left > 0
              ? t("checklist_left", { count: left })
              : t("checklist_all")}
          </span>
        )}
      </Heading>
      {shown.length > 0 && (
        <ul>
          {shown.map((item) => (
            <li key={item.id}>
              <label className="row min-h-12! cursor-pointer items-start! py-3!">
                <Checkbox.Root
                  checked={item.ticked}
                  onCheckedChange={(ticked) => tick(item.id, ticked)}
                  className="-mt-px grid size-5.5 flex-none place-items-center rounded-sm border-2 border-ink-faint focus-ring data-checked:border-kind-chore data-checked:bg-kind-chore"
                >
                  <Checkbox.Indicator>
                    <CheckIcon
                      aria-hidden
                      strokeWidth={3}
                      className="size-4 text-ink-on-bright"
                    />
                  </Checkbox.Indicator>
                </Checkbox.Root>
                <span
                  className={cn(
                    "min-w-0 flex-1 wrap-anywhere",
                    item.ticked && "text-ink-soft",
                  )}
                >
                  {item.text}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}
