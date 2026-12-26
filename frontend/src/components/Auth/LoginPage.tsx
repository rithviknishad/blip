import { BlipMark } from "@/components/Common/BlipMark";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import authApi from "@/types/auth/authApi";
import query from "@/Utils/request/query";
import { startSession } from "@/Utils/request/session";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

const loginSchema = z.object({
  username: z.string().min(1, { error: "auth:username_required" }),
  password: z.string().min(1, { error: "auth:password_required" }),
});

/** Where the problem is shown, and which text. */
function problemOf(error: unknown) {
  if (error instanceof NetworkError)
    return ["root", "auth:unreachable"] as const;
  if (error instanceof HTTPError) {
    if (error.status === 429) return ["password", "auth:too_many"] as const;
    if ([400, 401, 403].includes(error.status))
      return ["password", "auth:wrong"] as const;
  }
  return ["root", "auth:failed"] as const;
}

/** Over the live map, which stays mounted when the user gets in. */
export function LoginPage() {
  const { t } = useTranslation("auth");
  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: "", password: "" },
  });
  const { isSubmitting, errors } = form.formState;

  const signIn = form.handleSubmit(async (credentials) => {
    try {
      // The guard of `_public` then opens the page that was asked for.
      startSession(await query(authApi.login, { body: credentials })());
    } catch (error) {
      const [field, message] = problemOf(error);
      form.setError(field, { message }, { shouldFocus: true });
    }
  });

  return (
    <main className="absolute inset-x-0 bottom-(--keyboard) z-2 max-h-full overflow-y-auto bg-linear-to-t from-hud from-78% to-transparent px-5 pt-16 pb-[calc(var(--safe-b)+24px)] lg:inset-auto lg:top-1/2 lg:left-1/2 lg:w-90 lg:-translate-1/2 lg:rounded-lg lg:bg-hud lg:bg-none lg:p-7 lg:shadow-hud">
      <BlipMark className="size-9" />
      <h1 className="disp mt-3 text-xl">{t("title")}</h1>
      <p className="text-ink-soft">{t("lead")}</p>
      {errors.root?.message && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {t(errors.root.message as never)}
        </p>
      )}
      <Form {...form}>
        <form onSubmit={signIn} noValidate className="mt-5 grid gap-3.5">
          <FormField
            control={form.control}
            name="username"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("username")}</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("password")}</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="password"
                    autoComplete="current-password"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button
            type="submit"
            variant="primary"
            className="mt-2"
            disabled={isSubmitting}
          >
            {t(isSubmitting ? "signing_in" : "sign_in")}
          </Button>
        </form>
      </Form>
    </main>
  );
}
