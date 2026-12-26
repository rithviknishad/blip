import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { LoadFailed } from "@/components/Common/LoadFailed";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  HudSheet,
  SheetBody,
  SheetFooter,
  SheetHeader,
} from "@/components/ui/hud-sheet";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { getConfig } from "@/config";
import { localDateTime } from "@/engine/time";
import { whenText } from "@/lib/format";
import type { TokenCreated, TokenRead } from "@/types/token/token";
import tokenApi from "@/types/token/tokenApi";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import query, { callApi } from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import { nowAtom } from "@/world/clock";
import { zodResolver } from "@hookform/resolvers/zod";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { BotIcon, CheckIcon, CopyIcon } from "lucide-react";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

/** Not kept on the device, and never the keys themselves: only the API's list. */
const tokens = queryOptions({
  queryKey: ["tokens"],
  queryFn: query.all(tokenApi.list),
});

/** The keys of agents that talk to Blip over MCP (ADR 0027). */
export function AgentsSheet() {
  const { t } = useTranslation("agents");
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  // The only place that holds a new key. It is gone when the user leaves.
  const [made, setMade] = useState<TokenCreated | null>(null);

  return (
    <main>
      <HudSheet
        label={t("title")}
        tall
        onClose={() => void navigate({ to: "/" })}
      >
        {made ? (
          <NewKey made={made} onDone={() => setMade(null)} />
        ) : adding ? (
          <AddAgent
            onBack={() => setAdding(false)}
            onMade={(created) => {
              setAdding(false);
              setMade(created);
            }}
          />
        ) : (
          <AgentList
            onBack={() => void navigate({ to: "/settings" })}
            onAdd={() => setAdding(true)}
          />
        )}
      </HudSheet>
    </main>
  );
}

function AgentList({
  onBack,
  onAdd,
}: {
  onBack: () => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation("agents");
  const online = useOnline();
  const { data, error, refetch, isFetching } = useQuery(tokens);
  const [ending, setEnding] = useState<TokenRead | null>(null);
  const [asking, setAsking] = useState(false);

  return (
    <>
      <SheetHeader title={t("title")} onBack={onBack} />
      <SheetBody>
        <ConnectionNote />
        {!data && error && (
          <LoadFailed
            text={t("load_failed")}
            retrying={isFetching}
            onRetry={() => void refetch()}
          />
        )}
        {!data && !error && <LoadingRows />}
        {data?.length === 0 && (
          <EmptyState
            icon={<BotIcon aria-hidden className="size-7 text-ink-faint" />}
            title={t("empty_title")}
            text={t("empty_body")}
          />
        )}
        {data && data.length > 0 && (
          <ul className="grid pt-1.5">
            {data.map((token) => (
              <AgentRow
                key={token.id}
                token={token}
                disabled={!online}
                onEnd={() => {
                  setEnding(token);
                  setAsking(true);
                }}
              />
            ))}
          </ul>
        )}
        <p className="border-t border-hud-line pt-3 text-sm text-ink-soft">
          {t("sees")}
        </p>
        {ending && (
          <EndQuestion
            token={ending}
            open={asking}
            onClose={() => setAsking(false)}
          />
        )}
      </SheetBody>
      <SheetFooter>
        <Button variant="primary" disabled={!online} onClick={onAdd}>
          {t("add")}
        </Button>
      </SheetFooter>
    </>
  );
}

function AgentRow({
  token,
  disabled,
  onEnd,
}: {
  token: TokenRead;
  disabled: boolean;
  onEnd: () => void;
}) {
  const { t } = useTranslation("agents");
  const { data: me } = useQuery(queries.me());
  const now = useAtomValue(nowAtom);
  const { name, last_used_at, read_only } = token;
  const at = (instant: string) => localDateTime(instant, me?.timezone ?? "UTC");
  const used = last_used_at
    ? t("last_used", {
        time: whenText(at(last_used_at), at(now.toISOString())),
      })
    : t("never_used");

  return (
    <li
      data-row
      className="flex items-center gap-4 border-t border-hud-line py-2.5"
    >
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium wrap-anywhere">{name}</span>
        <span className="text-sm text-ink-soft">
          {read_only ? t("used_read_only", { used }) : used}
        </span>
      </span>
      <Button
        variant="quiet"
        aria-label={t("end_label", { name })}
        disabled={disabled}
        onClick={onEnd}
      >
        {t("end")}
      </Button>
    </li>
  );
}

function EndQuestion({
  token: { id, name },
  open,
  onClose,
}: {
  token: TokenRead;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation(["agents", "common"]);
  const queryClient = useQueryClient();
  const online = useOnline();
  const [working, setWorking] = useState(false);

  const end = async () => {
    setWorking(true);
    try {
      await callApi(tokenApi.remove, { pathParams: { id } });
      toast(t("ended", { name }));
    } catch (error) {
      // One that is not there has ended already, on another device.
      if (error instanceof HTTPError && error.status === 404)
        toast(t("ended", { name }));
      else toast.error(t("common:errors.server"));
    }
    await queryClient.invalidateQueries({ queryKey: tokens.queryKey });
    setWorking(false);
    onClose();
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>{t("end_ask", { name })}</AlertDialogTitle>
        <AlertDialogDescription>{t("end_body")}</AlertDialogDescription>
        <AlertDialogFooter>
          <Button
            variant="danger"
            disabled={!online || working}
            onClick={() => void end()}
          >
            {t("end_yes")}
          </Button>
          <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const agentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: "agents:name_missing" })
    .max(60, { error: "agents:name_long" }),
  read_only: z.boolean(),
});

function AddAgent({
  onBack,
  onMade,
}: {
  onBack: () => void;
  onMade: (created: TokenCreated) => void;
}) {
  const { t } = useTranslation(["agents", "common"]);
  const formId = useId();
  const queryClient = useQueryClient();
  const online = useOnline();
  const form = useForm({
    resolver: zodResolver(agentSchema),
    defaultValues: { name: "", read_only: false },
  });
  const { isSubmitting, errors } = form.formState;

  const make = form.handleSubmit(async (body) => {
    try {
      onMade(await callApi(tokenApi.create, { body }));
      void queryClient.invalidateQueries({ queryKey: tokens.queryKey });
    } catch (error) {
      // The API says why, such as that there are too many keys.
      const message =
        (error instanceof HTTPError && error.errors[0]?.msg) ||
        t("common:errors.server");
      form.setError("root", { message });
    }
  });

  return (
    <Form {...form}>
      <SheetHeader title={t("new_title")} onBack={onBack} />
      <SheetBody>
        <ConnectionNote />
        <form
          id={formId}
          onSubmit={make}
          noValidate
          className="grid grid-cols-1 gap-5 pt-1.5"
        >
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("name")}</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="off" enterKeyHint="done" />
                </FormControl>
                <FormDescription>{t("name_hint")}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="read_only"
            render={({ field: { value, onChange } }) => (
              <div className="flex min-h-(--tap) items-center justify-between gap-4">
                <span className="grid min-w-0 gap-0.5">
                  <span className="font-medium">{t("read_only")}</span>
                  <span className="text-sm text-ink-soft">
                    {t("read_only_hint")}
                  </span>
                </span>
                <Switch
                  aria-label={t("read_only")}
                  checked={value}
                  onCheckedChange={onChange}
                />
              </div>
            )}
          />
          {errors.root && (
            <p role="alert" className="text-sm text-danger">
              {errors.root.message}
            </p>
          )}
        </form>
      </SheetBody>
      <SheetFooter>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          disabled={!online || isSubmitting}
        >
          {t("make")}
        </Button>
      </SheetFooter>
    </Form>
  );
}

function NewKey({ made, onDone }: { made: TokenCreated; onDone: () => void }) {
  const { t } = useTranslation("agents");
  const { name, token: key } = made;
  // Agents reach Blip where the app reaches the API.
  const address = getConfig().api_url || window.location.origin;

  return (
    <>
      <SheetHeader title={t("made_title", { name })} />
      <SheetBody>
        <p className="pb-4 text-warn">{t("once")}</p>
        <div className="grid gap-5">
          <Copyable label={t("key")} copyLabel={t("copy_key")} text={key} />
          <Copyable
            label={t("terminal")}
            copyLabel={t("copy_command")}
            text={t("command", { address, key })}
          />
        </div>
      </SheetBody>
      <SheetFooter>
        <Button variant="primary" onClick={onDone}>
          {t("done")}
        </Button>
      </SheetFooter>
    </>
  );
}

/** A text to take along. A tap on it selects all of it, for when copying is refused. */
function Copyable({
  label,
  copyLabel,
  text,
}: {
  label: string;
  copyLabel: string;
  text: string;
}) {
  const { t } = useTranslation("agents");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast.error(t("copy_failed"));
    }
  };

  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-medium text-ink-soft">{label}</p>
      <div className="flex items-start rounded-md border border-hud-line bg-hud-raised">
        <code className="min-w-0 flex-1 py-3 pl-3 font-mono text-sm break-all whitespace-pre-wrap select-all">
          {text}
        </code>
        <Button
          variant="icon"
          aria-label={copyLabel}
          onClick={() => void copy()}
        >
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {copied && t("copied")}
      </p>
    </div>
  );
}

function LoadingRows() {
  return (
    <div aria-busy>
      {[1, 2].map((row) => (
        <div key={row} className="grid gap-2 border-t border-hud-line py-4">
          <Skeleton className="h-4.5 w-2/5" />
          <Skeleton className="h-3.5 w-3/5" />
        </div>
      ))}
    </div>
  );
}
