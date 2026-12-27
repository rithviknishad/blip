import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

/** One line of the settings: a name, and what it is set to. */
const line = "flex min-h-13 items-center justify-between gap-4 py-1.5";

/** What belongs together, with a hairline between the rows. */
export function Group({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    // Not a region: "Map" is the name of the map itself.
    <div role="group" aria-labelledby={id} className="pt-5 first:pt-1">
      <h2 id={id} className="pb-1 text-sm font-medium text-ink-soft">
        {title}
      </h2>
      <div className="divide-y divide-hud-line border-y border-hud-line">
        {children}
      </div>
    </div>
  );
}

/** For a control that is none of the ones below. */
export function Row({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-row className={cn(line, className)}>
      {children}
    </div>
  );
}

export function RowName({
  id,
  name,
  hint,
}: {
  id?: string;
  name: string;
  hint?: ReactNode;
}) {
  return (
    <span className="grid min-w-0 gap-0.5">
      <span id={id} className="font-medium">
        {name}
      </span>
      {hint && <span className="text-sm text-ink-soft">{hint}</span>}
    </span>
  );
}

interface LinkRowProps {
  to: LinkProps["to"];
  name: string;
  hint?: ReactNode;
}

/** Opens a page of its own. */
export function LinkRow({ to, ...words }: LinkRowProps) {
  return (
    <div data-row>
      <Link to={to} className={cn(line, "rounded-md focus-ring")}>
        <RowName {...words} />
        <ChevronRightIcon
          aria-hidden
          className="size-4.5 shrink-0 text-ink-faint"
        />
      </Link>
    </div>
  );
}

interface SwitchRowProps {
  name: string;
  hint?: ReactNode;
  /** What the switch is called, when that is not the name of the row. */
  label?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function SwitchRow({
  name,
  hint,
  label = name,
  ...props
}: SwitchRowProps) {
  return (
    <Row>
      <RowName name={name} hint={hint} />
      <Switch aria-label={label} className="shrink-0" {...props} />
    </Row>
  );
}
