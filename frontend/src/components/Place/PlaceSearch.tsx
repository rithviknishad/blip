import { positionAtom } from "@/atoms/position";
import { dispatch } from "@/commands";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { CategoryTile } from "@/components/Place/categories";
import { Pin } from "@/components/Place/Pin";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { commandErrorText } from "@/lib/commandErrors";
import { distanceText } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import { toastWithUndo } from "@/lib/undoToast";
import type { PlaceSearchResult } from "@/types/place/place";
import { useOnline } from "@/Utils/request/connectivity";
import { Link, useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const MIN_LETTERS = 2;

/** Finds a public place to save. Packet 1E. */
export function PlaceSearch() {
  const { t } = useTranslation(["place", "map", "common"]);
  const navigate = useNavigate();
  const online = useOnline();
  const position = useAtomValue(positionAtom);
  const input = useRef<HTMLInputElement>(null);

  const [text, setText] = useState("");
  const [tooShort, setTooShort] = useState(false);
  const [searching, setSearching] = useState(false);
  // What was searched for last, and what came back. `null` means no answer.
  const [searched, setSearched] = useState<string | null>(null);
  const [results, setResults] = useState<PlaceSearchResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  // False once the user has left the search. A slow save must not pull them back.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // The sheet header takes focus when it mounts. This runs after it, so the
  // field keeps the focus on arrival.
  useEffect(() => input.current?.focus(), []);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (searching || !online) return;
    const query = text.trim();
    if ([...query].length < MIN_LETTERS) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    setSearching(true);
    setSearched(query);
    setResults(null);
    setFailed(false);
    const result = await dispatch("find_place", { query });
    setSearching(false);
    if (result.ok) setResults(result.data);
    else setFailed(true);
  };

  const save = async (found: PlaceSearchResult) => {
    setSaving(true);
    const result = await dispatch("save_place", {
      name: found.name,
      category: found.category,
      search_result_id: found.osm_id,
    });
    if (result.ok) {
      toastWithUndo(t("saved", { name: result.data.name }), result.undo);
      if (!here.current) return;
      void navigate({
        to: "/places/$placeId",
        params: { placeId: result.data.id },
        replace: true,
      });
      return;
    }
    setSaving(false);
    toast.error(commandErrorText(result.error));
  };

  const back = () => void navigate({ to: "/places" });
  const noAnswer = failed || (results !== null && results.length === 0);

  return (
    <>
      <SheetHeader title={t("search")} onBack={back} />
      <SheetBody>
        <ConnectionNote cannot={t("common:connection.no_search")} />
        <form onSubmit={(event) => void search(event)} className="grid gap-3">
          <label
            htmlFor="place-search-query"
            className="text-sm font-medium text-ink-soft"
          >
            {t("search_label")}
          </label>
          <Input
            ref={input}
            id="place-search-query"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-invalid={tooShort || undefined}
            aria-describedby={tooShort ? "place-search-short" : undefined}
          />
          {tooShort && (
            <p id="place-search-short" className="text-sm text-danger">
              {t("validation.query_short")}
            </p>
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={searching || !online}
          >
            {t("search")}
          </Button>
        </form>

        {/* Always there, so that what comes back is read out. */}
        <div aria-live="polite">
          {searching && <LoadingRows />}

          {results && results.length > 0 && (
            <ul className="mt-4">
              {results.map((found) => (
                <li key={found.osm_id}>
                  <ResultRow
                    found={found}
                    distance={
                      position
                        ? distanceText(metresBetween(position, found))
                        : null
                    }
                    disabled={saving}
                    onPick={() => void save(found)}
                  />
                </li>
              ))}
            </ul>
          )}

          {results && results.length > 0 && (
            <p className="mt-3 text-sm text-ink-faint">{t("map:credit")}</p>
          )}

          {searched !== null && noAnswer && (
            <EmptyState
              icon={<Pin />}
              text={
                failed
                  ? t("search_failed")
                  : t("search_none", { query: searched })
              }
            >
              <Link to="/places/new" className={buttonVariants()}>
                {t("pin")}
              </Link>
            </EmptyState>
          )}
        </div>
      </SheetBody>
    </>
  );
}

function ResultRow({
  found,
  distance,
  disabled,
  onPick,
}: {
  found: PlaceSearchResult;
  distance: string | null;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className="row w-full text-left focus-ring hover:bg-hud-raised active:bg-hud-press disabled:opacity-50"
    >
      <CategoryTile category={found.category} />
      <span className="g">
        <span className="n">{found.name}</span>
        <span className="s truncate">{found.address}</span>
      </span>
      {distance && <span className="d">{distance}</span>}
    </button>
  );
}

function LoadingRows() {
  return (
    <div aria-busy className="mt-4">
      {[1, 2, 3].map((row) => (
        <div key={row} className="row">
          <Skeleton className="size-8 rounded-md" />
          <span className="g">
            <Skeleton className="h-4.5 w-3/5" />
            <Skeleton className="mt-2 h-3.5 w-2/5" />
          </span>
        </div>
      ))}
    </div>
  );
}
