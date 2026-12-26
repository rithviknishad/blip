import { draftPositionAtom, pickingAtom } from "@/atoms/map";
import { PinDrop } from "@/components/Place/PinDrop";
import type { PlaceFormInput } from "@/components/Place/placeFormSchema";
import { Button } from "@/components/ui/button";
import {
  FormControl,
  FormField,
  FormGroupLabel,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { useDevicePosition } from "@/hooks/useDevicePosition";
import { mapAtom } from "@/map/mapAtom";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { LocateFixedIcon, MapPinIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

/** Where the place is: where the user stands now, or a spot on the map. */
export function PositionField({ saved }: { saved: boolean }) {
  const { t } = useTranslation(["place", "map"]);
  const { control, setValue } = useFormContext<PlaceFormInput>();
  const { position, category } = useWatch({ control }) as PlaceFormInput;
  const [picking, setPicking] = useAtom(pickingAtom);
  const setDraft = useSetAtom(draftPositionAtom);
  const map = useAtomValue(mapAtom);
  const pinButton = useRef<HTMLButtonElement | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [changed, setChanged] = useState(false);

  // The map shows the pin before the place is saved.
  useEffect(() => setDraft(position), [position, setDraft]);
  useEffect(
    () => () => {
      setDraft(null);
      setPicking(false);
    },
    [setDraft, setPicking],
  );

  const choose = (next: NonNullable<PlaceFormInput["position"]>) => {
    setChanged(true);
    setValue("position", next, { shouldDirty: true, shouldValidate: true });
  };
  const { state, locate } = useDevicePosition(
    ({ accuracy: metres, latitude, longitude }) => {
      setAccuracy(metres);
      choose({ latitude, longitude, source: "current_location" });
    },
  );
  const stopPicking = useCallback(() => {
    setPicking(false);
    // After the sheet is back, or it would refuse the focus.
    requestAnimationFrame(() => pinButton.current?.focus());
  }, [setPicking]);

  const summary = () => {
    if (!position) return t("spot_none");
    if (position.source === "current_location" && accuracy !== null)
      return t("spot_here", { metres: Math.max(1, Math.round(accuracy)) });
    return t(saved && !changed ? "spot_saved" : "spot_pin");
  };

  return (
    <FormField
      control={control}
      name="position"
      render={({ field }) => (
        <FormItem>
          <FormGroupLabel>{t("where")}</FormGroupLabel>
          <FormControl group>
            <div role="group" className="flex flex-wrap gap-2.5">
              <Button
                className="flex-1"
                disabled={state === "waiting"}
                onClick={() => void locate()}
              >
                <LocateFixedIcon aria-hidden />
                {t(state === "waiting" ? "map:gps_waiting" : "here")}
              </Button>
              <Button
                ref={(element: HTMLButtonElement | null) => {
                  pinButton.current = element;
                  field.ref(element);
                }}
                className="flex-1"
                // Not before the map is there, and never in a browser that
                // cannot draw one.
                disabled={!map}
                onClick={() => setPicking(true)}
              >
                <MapPinIcon aria-hidden />
                {t(position ? "move_pin" : "pin")}
              </Button>
            </div>
          </FormControl>
          <p role="status" className="text-sm text-ink-soft">
            {state === "denied" || state === "unavailable" ? (
              <span className="text-warn">
                {state === "denied"
                  ? `${t("map:gps_denied")} ${t("gps_denied_pin")}`
                  : t("gps_unavailable")}
              </span>
            ) : (
              summary()
            )}
          </p>
          <FormMessage />
          {picking && (
            <PinDrop
              start={position}
              category={category}
              onCancel={stopPicking}
              onUse={(spot) => {
                choose({ ...spot, source: "pin" });
                stopPicking();
              }}
            />
          )}
        </FormItem>
      )}
    />
  );
}
