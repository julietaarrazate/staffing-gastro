"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { MapRef, ViewStateChangeEvent } from "@vis.gl/react-maplibre";
import MapView from "@/components/map/MapView";
import UserPuck from "@/components/map/UserPuck";
import WorkerMarker from "@/components/map/WorkerMarker";
import ZonaMarker from "@/components/map/ZonaMarker";
import { enDosGrupos, zonasEnElMapa, type ZonaEnElMapa } from "@/lib/personas-cerca";
import { fitPoints, flyToPoint } from "@/lib/map/camera";
import { puntosDelEncuadre, type VistaDelMapa } from "@/lib/map/centro-del-mapa";
import { WorkerMapResult } from "@/lib/types";

/** Ancho (px) desde el que no hay cielo encima ni hoja abajo (`md`). */
const ANCHO_SIN_HOJA = 768;

/**
 * Mapa del comercio en `/search`, reimplementado sobre el módulo
 * `components/map/` (MapLibre vectorial).
 *
 * Antes tocar un pin sólo abría una tarjeta flotante con nombre/rating y un
 * link "Ver perfil →" adentro — dos toques para llegar a lo que el comercio
 * en realidad busca (evaluar al candidato). Ahora el pin lleva directo al
 * perfil completo del trabajador, un solo toque (Julieta, 2026-07-31).
 *
 * Dónde abre lo decide `vista` (`centroDelMapa`, el criterio único de las
 * pantallas con mapa): el local, la ubicación de quien busca o CABA de lejos
 * sin punto. Con personas, encuadra la referencia y a todas las que trajo la
 * búsqueda, con el radio que tenga: quien está ahora y cada círculo de zona
 * (el mapa de turnos encuadra sólo los tres más cercanos; acá el título dice
 * cuántas son y se tienen que ver).
 */
export default function WorkerSearchMap({
  vista,
  workers,
  className = "h-[60vh] w-full rounded-2xl ring-1 ring-line",
}: {
  vista: VistaDelMapa;
  workers: WorkerMapResult[];
  className?: string;
}) {
  const router = useRouter();
  const mapRef = useRef<MapRef | null>(null);
  // Ver el comentario largo en `ShiftMap`: mutar una ref no re-dispara
  // efectos, así que sin este estado el vuelo a la referencia se pierde
  // cuando llega ANTES de que el mapa cargue.
  const [ready, setReady] = useState(false);

  const handleLoad = useCallback((map: MapRef) => {
    mapRef.current = map;
    setReady(true);
  }, []);

  // Desde que la persona mueve el mapa, la apertura no vuelve a encuadrar.
  const personaMovioRef = useRef(false);
  const handleMoveEnd = useCallback((event: ViewStateChangeEvent) => {
    if (event.originalEvent) personaMovioRef.current = true;
  }, []);

  // En el mapa, un pin con foto es una persona que está ahí ahora («Disponible
  // ahora»). La gente de la zona va junta, en un círculo por zona con cuántas
  // son: de ellas se sabe qué zona eligieron, no dónde están (ADR-0059).
  const { enVivo, zonas, located } = useMemo(() => {
    const grupos = enDosGrupos(workers);
    const enVivo = grupos.ahora.filter(
      (w): w is WorkerMapResult & { latitude: number; longitude: number } =>
        w.latitude != null && w.longitude != null
    );
    const zonas = zonasEnElMapa(grupos.zona);
    // Lo que entra en el encuadre al abrir: las personas y las zonas.
    return { enVivo, zonas, located: [...enVivo, ...zonas] };
  }, [workers]);

  const acercarAZona = useCallback((zona: ZonaEnElMapa) => {
    const map = mapRef.current;
    if (!map) return;
    personaMovioRef.current = true;
    flyToPoint(map, [zona.latitude, zona.longitude], { zoom: 14, duration: 700 });
  }, []);

  // Apertura (la misma regla que `ShiftMap`): mientras se espera la referencia
  // no se mueve; con personas cerca encuadra la referencia y a todas ellas
  // UNA vez; sin nadie cerca, vuela a `vista.centro` con `vista.zoom` (el local
  // de cerca o CABA de lejos). `MapView` no es controlada: se mueve a mano.
  const encuadradoRef = useRef(false);
  const vueloRef = useRef<string | null>(null);
  const claveVistaRef = useRef<string | null>(null);
  const [lat, lng] = vista.centro;
  const { estado, zoom } = vista;
  useEffect(() => {
    const map = mapRef.current;
    // Una referencia nueva (llegó el GPS tarde, tocó «Estoy acá») vuelve a
    // encuadrar, salvo que la persona ya haya movido el mapa.
    const claveVista = `${estado},${lat},${lng}`;
    if (claveVistaRef.current !== claveVista) {
      claveVistaRef.current = claveVista;
      encuadradoRef.current = false;
    }
    if (!ready || !map || encuadradoRef.current || personaMovioRef.current) return;
    if (estado === "esperando") return;
    const puntos = puntosDelEncuadre(vista, located, { todos: true });
    if (puntos.length === 0) {
      const clave = `${lat},${lng},${zoom}`;
      if (vueloRef.current === clave) return;
      vueloRef.current = clave;
      flyToPoint(map, [lat, lng], { zoom, duration: 1400 });
      return;
    }
    encuadradoRef.current = true;
    // En el celular el título y los filtros flotan arriba y la hoja asoma abajo.
    const celular = map.getContainer().clientWidth < ANCHO_SIN_HOJA;
    const padding = celular ? { top: 220, bottom: 170, left: 48, right: 48 } : 56;
    fitPoints(map, puntos, { padding, maxZoom: 14, duration: 900 });
    // `vista` entra por sus partes (la identidad cambia en cada render del padre).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, estado, zoom, ready, located]);

  return (
    // Wrapper externo: conserva exactamente el `className` del caller (tamaño/
    // posición/bordes), igual que antes cuando se aplicaba directo al mapa.
    <div className={className}>
      <div className="relative h-full w-full overflow-hidden rounded-[inherit]">
        <MapView
          center={vista.centro}
          zoom={vista.zoom}
          onLoad={handleLoad}
          onMoveEnd={handleMoveEnd}
          className="absolute inset-0 h-full w-full"
        >
          {vista.conPunto && <UserPuck center={vista.centro} />}
          {zonas.map((zona, index) => (
            <ZonaMarker key={zona.clave} zona={zona} delayMs={index * 60} onClick={acercarAZona} />
          ))}
          {enVivo.map((worker, index) => (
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
