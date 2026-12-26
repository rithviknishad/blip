import { Outlet } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const MapStage = lazy(() => import("@/map/MapStage"));

/** The map, and whatever slides over it. The map never unmounts. */
export function RootLayout() {
  return (
    <>
      <Suspense>
        <MapStage />
      </Suspense>
      <Outlet />
    </>
  );
}
