import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useTranslation } from "react-i18next";

/** Nothing to show, not even an old copy. */
export function LoadFailed({
  text,
  retrying,
  onRetry,
}: {
  text: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation("map");
  return (
    <div role="alert">
      <EmptyState text={text}>
        <Button disabled={retrying} onClick={onRetry}>
          {t("retry")}
        </Button>
      </EmptyState>
    </div>
  );
}
