import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlusIcon } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";

/**
 * Writes one more item. `onAdd` says whether it took the text, and the field is then
 * empty for the next one. In a form, Enter adds the item and does not save.
 */
export function ItemInput({
  onAdd,
  keepOnBlur = false,
  ...props
}: {
  onAdd: (text: string) => boolean | Promise<boolean>;
  /** Leaving the field adds what is in it, so that "Save" does not lose it. */
  keepOnBlur?: boolean;
} & Omit<ComponentProps<typeof Input>, "value" | "onChange" | "onKeyDown">) {
  const { t } = useTranslation("chapter");
  const [text, setText] = useState("");

  const add = async () => {
    const item = text.trim();
    if (item && (await onAdd(item)))
      // What was typed while it was being added stays.
      setText((now) => (now.trim() === item ? "" : now));
  };

  return (
    <div className="flex gap-2">
      <Input
        {...props}
        value={text}
        placeholder={t("checklist_add")}
        // In a form it has a label, which finds it by its ID.
        aria-label={props.id ? undefined : t("checklist_add")}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void add();
        }}
        onBlur={keepOnBlur ? () => void add() : undefined}
      />
      <Button
        aria-label={t("checklist_add")}
        className="flex-none px-3.5"
        disabled={!text.trim()}
        // The field must not lose the focus first, or the item is added twice.
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => void add()}
      >
        <PlusIcon aria-hidden />
      </Button>
    </div>
  );
}
