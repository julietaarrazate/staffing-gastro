"use client";

/**
 * "Va en camino" del lado del comercio: dónde está el trabajador y qué le
 * falta para llegar.
 *
 * Responde una sola pregunta — "¿llega?" — y por eso muestra tres cosas y
 * nada más: el punto de la persona, la línea hasta el local y a qué distancia
 * está. La línea es recta a propósito: no es el camino que va a hacer ni el
 * que hizo, es la distancia que falta. Dibujar una ruta de calles sugeriría
 * que sabemos por dónde viene, y no lo sabemos ni queremos saberlo (el
 * backend guarda una sola posición, nunca el recorrido).
 *
 * `en_route_at` se muestra siempre: un punto sin "hace cuánto" es peor que no
 * tenerlo, porque una posición vieja se lee como actual.
 *
 * Con la última señal de hace más de cinco minutos ya no se dice cuánto falta
 * (repaso de geolocalización, 2026-12-28): quien viaja avisa su posición cada
 * minuto con «Mis turnos» abierto, y con el teléfono en el bolsillo deja de
 * avisar. Un «~12 min» calculado sobre una posición de hace media hora es una
 * promesa que nadie hizo. Se dice desde cuándo no hay señal y dónde estaba.
 *
 * El tiempo estimado es el dato grande porque es la pregunta real ("¿llega a
 * las 20?"), y lleva "~" porque sale de la línea recta y una velocidad de
 * colectivo, no de un ruteo (ver `estimateArrivalMin`).
 */

import { useEffect, useMemo, useState } from "react";
import { Layer, Marker, Source, type MapRef } from "@vis.gl/react-maplibre";
import MapView from "@/components/map/MapView";
import { formatAgo } from "@/lib/datetime";
import { fitPoints } from "@/lib/map/camera";
import { haversineKm } from "@/lib/map/geo";
import { estimateArrivalMin } from "@/lib/map/travel-time";
import { formatDistance } from "@/lib/format";

const SOURCE_ID = "en-route-line";

/** Pasado esto sin una posición nueva, el tiempo de llegada deja de mostrarse. */
const SENAL_VIEJA_MS = 5 * 60_000;

export default function EnRouteMap({
  venueLatitude,
  venueLongitude,
  workerLatitude,
  workerLongitude,
  reportedAt,
  workerName,
}: {
  venueLatitude: number;
  venueLongitude: number;
  workerLatitude: number;
  workerLongitude: number;
  reportedAt: string;
  /** El turno no trae hoy el nombre del asignado (sólo `worker_profile_id`),
   *  así que en el panel sale sin nombre. El comercio igual sabe a quién
   *  asignó; queda el prop para cuando el turno lo exponga. */
  workerName?: string | null;
}) {
  const distanceKm = haversineKm(
    [workerLatitude, workerLongitude],
    [venueLatitude, venueLongitude]
  );
  const arrivalMin = estimateArrivalMin(distanceKm);

  // Reloj propio: la señal "envejece" aunque el panel no traiga nada nuevo
  // (sin red, por ejemplo, el panel no se vuelve a dibujar). Se compara con la
  // hora del dispositivo: uno con el reloj más de cinco minutos adelantado
  // leería «Sin señal» siempre; es el mismo límite que ya tiene el «hace N».
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const sinSenal = ahora - new Date(reportedAt).getTime() > SENAL_VIEJA_MS;

  // Encuadre inicial (antes del `load`): el punto medio y un zoom por
  // distancia. Es sólo el arranque; el encuadre real lo hace `fitPoints` abajo.
  const center: [number, number] = [
    (venueLatitude + workerLatitude) / 2,
    (venueLongitude + workerLongitude) / 2,
  ];

  const zoom = distanceKm > 8 ? 10 : distanceKm > 3 ? 11.5 : distanceKm > 1 ? 13 : 14;

  // El trabajador se mueve: en cada posición nueva el encuadre vuelve a
  // incluir los dos puntos (antes quedaba fijo en el de la primera, y a más de
  // ~3 km el punto salía del recuadro). El mapa no es interactivo, así que no
  // hay una vista manual a la que respetarle.
  const [map, setMap] = useState<MapRef | null>(null);
  useEffect(() => {
    fitPoints(map, [
      [venueLatitude, venueLongitude],
      [workerLatitude, workerLongitude],
    ]);
  }, [map, venueLatitude, venueLongitude, workerLatitude, workerLongitude]);

  const line = useMemo<GeoJSON.Feature<GeoJSON.LineString>>(
    () => ({
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: [
          [workerLongitude, workerLatitude],
          [venueLongitude, venueLatitude],
        ],
      },
    }),
    [workerLatitude, workerLongitude, venueLatitude, venueLongitude]
  );

  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] ring-1 ring-line">
      <MapView
        center={center}
        zoom={zoom}
        interactive={false}
        onLoad={setMap}
        attribution={false}
        className="h-36 w-full"
      >
        <Source id={SOURCE_ID} type="geojson" data={line}>
          <Layer
            id={`${SOURCE_ID}-stroke`}
            type="line"
            paint={{
              "line-color": "#d63b22",
              "line-width": 2,
              "line-opacity": 0.7,
              "line-dasharray": [2, 2],
            }}
          />
        </Source>

        {/* El local: cuadrado, fijo, es el destino. */}
        <Marker longitude={venueLongitude} latitude={venueLatitude} anchor="center">
          <div className="h-3.5 w-3.5 rounded-[4px] border-2 border-white bg-night shadow-[0_2px_6px_rgba(0,0,0,0.3)]" />
        </Marker>

        {/* El trabajador: redondo y con halo, es lo que se mueve. */}
        <Marker longitude={workerLongitude} latitude={workerLatitude} anchor="center">
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute -inset-2 rounded-full bg-primary/25 [animation:puckHalo_2s_ease-out_infinite]" />
            <span className="h-4 w-4 rounded-full border-[3px] border-white bg-primary shadow-[0_2px_6px_rgba(0,0,0,0.3)]" />
          </span>
        </Marker>
      </MapView>

      <div className="flex items-center justify-between gap-3 bg-card px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">
            {workerName ? `${workerName} va en camino` : "Va en camino"}
          </p>
          <p className="text-xs text-ink-soft">
            {sinSenal
              ? `Sin señal desde ${formatAgo(reportedAt)}. Estaba a ${formatDistance(distanceKm)}.`
              : `a ${formatDistance(distanceKm)} · ${formatAgo(reportedAt)}`}
          </p>
        </div>
        {!sinSenal && (
          <p className="shrink-0 text-right text-sm font-bold tabular-nums text-ink">
            {arrivalMin === null ? "Llegando" : `~${arrivalMin} min`}
          </p>
        )}
      </div>
    </div>
  );
}
