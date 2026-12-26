import { pickingAtom } from "@/atoms/map";
import { PlacePins } from "@/components/Place/PlacePins";
import { HudSheet } from "@/components/ui/hud-sheet";
import { Outlet, useMatch, useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

/** The place book: one sheet for the list, a place and the form. */
export function PlacesLayout() {
  const { t } = useTranslation("place");
  const navigate = useNavigate();
  const picking = useAtomValue(pickingAtom);
  const close = useCallback(() => void navigate({ to: "/" }), [navigate]);
  // One open place is short, so more of the map around it stays visible.
  const onePlace = useMatch({
    from: "/_app/places/$placeId/",
    shouldThrow: false,
  });

  return (
    <main>
      <PlacePins />
      <HudSheet
        label={t("list_title")}
        onClose={close}
        tall={!onePlace}
        minimised={picking}
      >
        <Outlet />
      </HudSheet>
    </main>
  );
}
