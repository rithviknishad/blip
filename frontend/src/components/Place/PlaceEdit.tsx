import { PlaceForm } from "@/components/Place/PlaceForm";
import { WithPlace } from "@/components/Place/WithPlace";
import { useNavigate, useParams } from "@tanstack/react-router";

export function PlaceEdit() {
  const { placeId } = useParams({ from: "/_app/places/$placeId/edit" });
  const navigate = useNavigate();
  const toPlace = () =>
    void navigate({
      to: "/places/$placeId",
      params: { placeId },
      replace: true,
    });
  return (
    <WithPlace placeId={placeId} onBack={toPlace}>
      {(place) => (
        <PlaceForm
          key={place.id}
          place={place}
          onBack={toPlace}
          onSaved={toPlace}
        />
      )}
    </WithPlace>
  );
}
