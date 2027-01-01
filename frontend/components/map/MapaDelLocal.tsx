"use client";

// Mapa chico y quieto con el pin de un local: lo que se mira en «Para validar».
import { Marker } from "@vis.gl/react-maplibre";
import MapView from "@/components/map/MapView";
import PinDeLocal from "@/components/map/PinDeLocal";

export default function MapaDelLocal({
  latitude,
  longitude,
  etiqueta,
}: {
  latitude: number;
  longitude: number;
  etiqueta: string;
}) {
  return (
    <div role="img" aria-label={etiqueta} className="relative h-44 w-full overflow-hidden lg:h-64">
      <MapView
        center={[latitude, longitude]}
        zoom={16}
        interactive={false}
        className="absolute inset-0 h-full w-full"
      >
        <Marker latitude={latitude} longitude={longitude} anchor="bottom">
          <PinDeLocal />
        </Marker>
      </MapView>
    </div>
  );
}
