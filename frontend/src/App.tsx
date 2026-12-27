import { Alerts } from "@/alerts/Alerts";
import { ConfirmDialog } from "@/components/Common/ConfirmDialog";
import { Toaster } from "@/components/ui/sonner";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useReconnect } from "@/hooks/useReconnect";
import { router } from "@/router";
import { AppSounds } from "@/sound/AppSounds";
import { queryClient } from "@/Utils/request/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";

export default function App() {
  useKeyboardInset();
  useReconnect();
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Alerts />
      <AppSounds />
      <ConfirmDialog />
      <Toaster />
    </QueryClientProvider>
  );
}
