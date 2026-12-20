"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { MapRef } from "@vis.gl/react-maplibre";
import MapView from "@/components/map/MapView";
import UserPuck from "@/components/map/UserPuck";
import WorkerMarker from "@/components/map/WorkerMarker";
import { flyToPoint } from "@/lib/map/camera";
import { WorkerMapResult } from "@/lib/types";

/**
 * Mapa del comercio en `/search`, reimplementado sobre el módulo
 * `components/map/` (MapLibre vectorial) manteniendo la misma interfaz de
 * props que la versión Leaflet anterior.
 *
 * Antes tocar un pin sólo abría una tarjeta flotante con nombre/rating y un
 * link "Ver perfil →" adentro — dos toques para llegar a lo que el comercio
 * en realidad busca (evaluar al candidato). Ahora el pin lleva directo al
 * perfil completo del trabajador, un solo toque (Julieta, 2026-07-31).
 */
export default function WorkerSearchMap({
  center,
  workers,
  showOrigin = true,
  zoom = 13,
  className = "h-[60vh] w-full rounded-2xl ring-1 ring-line",
}: {
  center: [number, number];
  /** Acercamiento: 13 alrededor de un origen real; 11 para la vista amplia de CABA sin origen. */
  zoom?: number;
  /** Punto de origen («vos estás acá»); se oculta si todavía no hay origen real. */
  showOrigin?: boolean;
  workers: WorkerMapResult[];
  className?: string;
}) {
  const router = useRouter();
  const mapRef = useRef<MapRef | null>(null);
  const initialCenterRef = useRef(center);
  const hasCenteredOnUserRef = useRef(false);
  // Ver el comentario largo en `ShiftMap`: mutar una ref no re-dispara
  // efectos, así que sin este estado el vuelo a la ubicación real se pierde
  // cuando la geolocalización resuelve ANTES de que el mapa cargue.
  const [ready, setReady] = useState(false);

  const handleLoad = useCallback((map: MapRef) => {
    mapRef.current = map;
    setReady(true);
  }, []);

  // Mismo comportamiento que `ShiftMap` en `/map`: cuando la geolocalización
  // resuelve DESPUÉS de que el mapa cargó, `center` pasa del default (CABA) a
  // la posición real y hay que volar hasta ahí — `MapView` no es una vista
  // controlada. Sin esto, `/search` se quedaba para siempre en el centro por
  // defecto aunque el puck del usuario ya estuviera en otro lado (Julieta,
  // reporte repetido: "sigue sin apuntar a la geolocalización en la que
  // estoy"). El caso inverso —geolocalización antes del load— lo cubre
  // `syncCamera` dentro de `MapView`.
  useEffect(() => {
    if (hasCenteredOnUserRef.current || !mapRef.current) return;
    const [initLat, initLng] = initialCenterRef.current;
    if (center[0] === initLat && center[1] === initLng) return;
    hasCenteredOnUserRef.current = true;
    flyToPoint(mapRef.current, center, { zoom, duration: 1400 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center, ready]);

  // El zoom cambia sin que cambie el centro (el comercio sin local negó la
  // ubicación: de esperar a la vista amplia de CABA). `MapView` no es
  // controlada, así que se mueve a mano.
  const zoomInicial = useRef(zoom);
  useEffect(() => {
    if (!ready || !mapRef.current || zoom === zoomInicial.current) return;
    zoomInicial.current = zoom;
    flyToPoint(mapRef.current, center, { zoom, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, ready]);

  const located = useMemo(
    () =>
      workers.filter(
        (w): w is WorkerMapResult & { latitude: number; longitude: number } =>
          w.latitude != null && w.longitude != null
      ),
    [workers]
  );

  return (
    // Wrapper externo: conserva exactamente el `className` del caller (tamaño/
    // posición/bordes), igual que antes cuando se aplicaba directo al mapa.
    <div className={className}>
      <div className="relative h-full w-full overflow-hidden rounded-[inherit]">
        <MapView
          center={center}
          zoom={zoom}
          onLoad={handleLoad}
          className="absolute inset-0 h-full w-full"
        >
          {showOrigin && <UserPuck center={center} />}
          {located.map((worker, index) => (
            <WorkerMarker
              key={worker.profile_id}
              id={worker.profile_id}
              longitude={worker.longitude}
              latitude={worker.latitude}
              photoUrl={worker.photo_url}
              name={worker.full_name}
              rating={worker.rating}
              isLive={worker.is_live}
              active={false}
              delayMs={index * 60}
              onClick={(id) => router.push(`/workers/${id}`)}
            />
          ))}
        </MapView>
      </div>
    </div>
  );
}
