// First: see the file.
import "@/lib/zodWithoutEval";

import "@/style/index.css";

import App from "@/App";
import { StartFailed } from "@/components/Common/FullPage";
import { loadConfig } from "@/config";
import { initI18n } from "@/i18n";
import { registerServiceWorker } from "@/lib/registerServiceWorker";
import { router } from "@/router";
import {
  clearAccountData,
  startPersistence,
} from "@/Utils/request/queryClient";
import { isSignedIn, subscribeSession } from "@/Utils/request/session";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

const container = document.getElementById("root");
if (!container) throw new Error("index.html has no #root");
const root = createRoot(container);
const render = (node: ReactNode) =>
  root.render(<StrictMode>{node}</StrictMode>);

async function start() {
  await initI18n();
  try {
    await loadConfig();
  } catch (error) {
    console.error(error);
    render(<StartFailed />);
    return;
  }
  // The condition is a constant in the build, so a normal build has no mock code.
  if (import.meta.env.VITE_MOCK === "1") {
    const { startMockServer } = await import("@/mocks/browser");
    startMockServer();
  }
  await startPersistence();

  subscribeSession(() => {
    if (!isSignedIn()) void clearAccountData();
    void router.invalidate(); // the guards decide where to go
  });
  render(<App />);
  registerServiceWorker();
}

void start();
