import { SwitchRow } from "@/components/Settings/rows";
import { play } from "@/sound/play";
import { canVibrate, soundOnAtom, vibrationOnAtom } from "@/sound/settings";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";

/** Two rows of the settings. Switched on, each one says what it does. */
export function SoundRows() {
  const { t } = useTranslation("settings");
  const [soundOn, setSoundOn] = useAtom(soundOnAtom);
  const [vibrationOn, setVibrationOn] = useAtom(vibrationOnAtom);
  const change = (set: (on: boolean) => void) => (on: boolean) => {
    set(on);
    if (on) void play("added");
  };
  return (
    <>
      <SwitchRow
        name={t("sound")}
        checked={soundOn}
        onCheckedChange={change(setSoundOn)}
      />
      {canVibrate() && (
        <SwitchRow
          name={t("vibration")}
          checked={vibrationOn}
          onCheckedChange={change(setVibrationOn)}
        />
      )}
    </>
  );
}
