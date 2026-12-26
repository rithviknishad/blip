import { PlaceForm } from "@/components/Place/PlaceForm";
import { useNavigate } from "@tanstack/react-router";

export function PlaceCreate() {
  const navigate = useNavigate();
  return (
    <PlaceForm
      onBack={() => void navigate({ to: "/places" })}
      onSaved={(placeId) =>
        void navigate({
          to: "/places/$placeId",
          params: { placeId },
          replace: true,
        })
      }
    />
  );
}
