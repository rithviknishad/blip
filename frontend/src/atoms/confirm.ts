import type { Confirm, ConfirmRequest } from "@/commands/types";
import { subscribeSession } from "@/Utils/request/session";
import { atom, getDefaultStore } from "jotai";

interface OpenConfirm extends ConfirmRequest {
  answer: (yes: boolean) => void;
}

/** The question that `ConfirmDialog` is showing. */
export const confirmAtom = atom<OpenConfirm | null>(null);

/** A question belongs to the session in which it was asked. */
subscribeSession(() => getDefaultStore().get(confirmAtom)?.answer(false));

/** Asks in the app's own dialog. A second question answers the first with no. */
export const askInDialog: Confirm = (request) => {
  const store = getDefaultStore();
  store.get(confirmAtom)?.answer(false);
  return new Promise((resolve) => {
    store.set(confirmAtom, {
      ...request,
      answer: (yes) => {
        store.set(confirmAtom, null);
        resolve(yes);
      },
    });
  });
};
