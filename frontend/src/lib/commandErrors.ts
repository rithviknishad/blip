import type { CommandError } from "@/commands";
import i18n from "i18next";

/** One sentence about a failed command, for a toast or a line in a form. */
export function commandErrorText(error: CommandError): string {
  return error.detail ?? i18n.t(`common:errors.${error.code}`);
}
