import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { XIcon } from "lucide-react";
import { useState, type ComponentProps, type Ref } from "react";
import { useTranslation } from "react-i18next";

type Props = Omit<
  ComponentProps<typeof Input>,
  "type" | "value" | "onChange"
> & {
  type: "date" | "time";
  value: string;
  onValueChange: (value: string) => void;
  /** The field may be empty. A value then shows a button that clears it. */
  optional?: boolean;
  /** The visible name of the field, used in the clear button's name. */
  label: string;
  ref?: Ref<HTMLInputElement>;
};

/**
 * A date or time field for the mission form. Empty, it shows a dash instead of
 * the browser's own "today" or "12:30 PM", which Safari fills in. The dash is
 * hidden from screen readers.
 */
export function OptionalInput({
  type,
  value,
  onValueChange,
  optional = false,
  label,
  className,
  onFocus,
  onBlur,
  ...props
}: Props) {
  const { t } = useTranslation("mission");
  const [focused, setFocused] = useState(false);
  const empty = value === "";
  const showDash = empty && !focused;
  const clearable = optional && !empty;

  return (
    <div className="relative min-w-0">
      <Input
        {...props}
        type={type}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        className={cn(
          "appearance-none",
          showDash && "text-transparent [&::-webkit-datetime-edit]:opacity-0",
          clearable && "pr-13",
          className,
        )}
      />
      {showDash && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-soft"
        >
          –
        </span>
      )}
      {clearable && (
        <Button
          variant="icon"
          className="absolute top-1/2 right-1 size-11 -translate-y-1/2"
          aria-label={t("clear", { field: label })}
          onClick={() => onValueChange("")}
        >
          <XIcon aria-hidden />
        </Button>
      )}
    </div>
  );
}
