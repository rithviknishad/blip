import type { Loss } from "@/commands/outbox/queue";
import i18n from "i18next";
import { toast } from "sonner";

const ID = "lost-changes";

/**
 * Says what the server refused. It stays until it is read: `onRead` is called
 * then, and until then the outbox says it again each time the app opens.
 */
export function tellLost(lost: readonly Loss[], onRead: () => void) {
  if (lost.length === 0) return void toast.dismiss(ID);
  const what = lost
    .map(({ verb, title }) => i18n.t(`common:lost.${verb}`, { title }))
    .join(", ");
  toast.error(i18n.t("common:lost.notice", { count: lost.length, what }), {
    id: ID,
    duration: Infinity,
    action: { label: i18n.t("common:actions.close"), onClick: onRead },
    onDismiss: onRead,
  });
}
