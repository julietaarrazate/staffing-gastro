"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapRef, ViewStateChangeEvent } from "@vis.gl/react-maplibre";
import MapView from "@/components/map/MapView";
import UserPuck from "@/components/map/UserPuck";
import RadiusRing from "@/components/map/RadiusRing";
import ShiftMarker from "@/components/map/ShiftMarker";
import ClusterMarker from "@/components/map/ClusterMarker";
import { buildShiftClusterIndex, isCluster, type ShiftClusterFeature } from "@/lib/map/clustering";
import {
  createBottomPaddingApplier,
  easeToPoint,
  fitPoints,
  flyToPoint,
  type BottomPaddingApplier,
} from "@/lib/map/camera";
import { haversineKm } from "@/lib/map/geo";
import { puntosDelEncuadre, type VistaDelMapa } from "@/lib/map/centro-del-mapa";
import { anchoEstimadoPin, colocarPastillas, proyectarEnEncuadre, type PinParaPastilla } from "@/lib/map/pastillas";
import { Shift } from "@/lib/types";

/** Ancho (px) desde el que el título no flota sobre el mapa (`md`). */
const ANCHO_SIN_CIELO = 768;

/** Desde este zoom el nombre del local se ve al lado de cada pin. */
const ZOOM_NOMBRES = 15;

/** Radio de búsqueda mostrado en el anillo (ver docs/reference/MAPS_REDESIGN.md §4.1). */
const SEARCH_RADIUS_KM = 2;

interface Viewport {
  bbox: [number, number, number, number];
  zoom: number;
  /** Tamaño visible del mapa (px), para ubicar las pastillas de los nombres. */
  ancho: number;
  alto: number;
}

function medir(map: MapRef, zoom: number): Viewport {
  const c = map.getContainer();
  return { bbox: boundsToBbox(map), zoom, ancho: c.clientWidth, alto: c.clientHeight };
}

function boundsToBbox(map: MapRef): [number, number, number, number] {
  const bounds = map.getBounds();
  return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
}

/**
 * Mapa del worker en `/map`, reimplementado sobre el módulo `components/map/`
 * (MapLibre vectorial) manteniendo la misma interfaz de props que la versión
 * Leaflet anterior. Ver docs/reference/MAPS_REDESIGN.md §4/§5 y ADR-0001.
 */
export default function ShiftMap({
  shifts,
  vista,
  activeId,
  onSelect,
  followActive,
  bottomPadding = 0,
}: {
  shifts: Shift[];
  /** Dónde abre y si hay punto propio: `centroDelMapa` (`lib/map/centro-del-mapa.ts`),
   * el criterio único de todas las pantallas con mapa. */
  vista: VistaDelMapa;
  activeId: string | null;
  onSelect: (id: string) => void;
  /** Si la cámara acompaña a la tarjeta activa. Al abrir es `false`: el mapa
   * se queda en la persona y recién sigue a una tarjeta cuando ella toca o
   * desliza (o cuando no hay GPS, ver `app/map/page.tsx`). */
  followActive: boolean;
  /** Alto en px que la hoja de tarjetas tapa abajo (mobile). La cámara lo deja
   * libre para que el encuadre y los vuelos caigan arriba de la hoja. */
  bottomPadding?: number;
}) {
  const mapRef = useRef<MapRef | null>(null);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const center = vista.centro;
  // Sin referencia real (vista amplia o esperando) no hay punto azul ni anillo.
  const sinOrigen = !vista.conPunto;
  // ESTADO, no sólo la ref: los dos efectos de cámara de abajo necesitan
  // volver a correr cuando el mapa termina de cargar. Con sólo `mapRef` no
  // pueden — mutar una ref no dispara ningún re-render, así que un efecto que
  // salió temprano porque `mapRef.current` era `null` NO se reintenta nunca.
  // Ésa es la raíz de "el mapa no apunta a donde le pido", reportada varias
  // veces: la orden de cámara se emitía antes de que el mapa existiera y se
  // perdía en silencio. Con `ready` en las dependencias, cada intención de
  // cámara se re-aplica en cuanto hay mapa.
  const [ready, setReady] = useState(false);

  const handleLoad = useCallback((map: MapRef) => {
    mapRef.current = map;
    setViewport(medir(map, map.getZoom()));
    setReady(true);
  }, []);

  const handleMoveEnd = useCallback((event: ViewStateChangeEvent) => {
    // Sólo los movimientos de la persona traen `originalEvent`; los vuelos
    // programáticos no. Desde el primero, la apertura no vuelve a encuadrar.
    if (event.originalEvent) personaMovioRef.current = true;
    const map = event.target as unknown as MapRef;
    setViewport(medir(map, event.viewState.zoom));
  }, []);

  // Padding inferior = alto de la hoja. Va ANTES de los efectos de vuelo (el
  // orden de los efectos es el del archivo). Con el mapa quieto se aplica en el
  // momento; en movimiento, al `moveend` (ver `createBottomPaddingApplier`). Todo
  // vuelo programático sale con el padding vigente (`paddingRef`).
  const paddingRef = useRef(bottomPadding);
  const applierRef = useRef<BottomPaddingApplier | null>(null);
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const applier = createBottomPaddingApplier(mapRef.current);
    applierRef.current = applier;
    return () => {
      applier.cancel();
      applierRef.current = null;
    };
  }, [ready]);
  useEffect(() => {
    paddingRef.current = bottomPadding;
    applierRef.current?.apply(bottomPadding);
  }, [bottomPadding, ready]);
  // Con `reuseMaps` el mapa vuelve al pool: sin esto otra pantalla heredaría
  // el padding de esta.
  useEffect(
    () => () => {
      try {
        mapRef.current?.jumpTo({ padding: { top: 0, left: 0, right: 0, bottom: 0 } });
      } catch {
        // el mapa ya se destruyó
      }
    },
    []
  );

  // Apertura: encuadra la referencia y los resultados más cercanos (hasta
  // tres, dentro de 15 km; `puntosDelEncuadre`). Antes abría fijo en zoom 14
  // (±1,3 km): con pocos turnos el mapa abría vacío y la persona creía que no
  // había trabajo (recorrida previa a la beta, 2026-12-19). Encuadra UNA vez,
  // cuando ya están la referencia y la primera tanda de turnos: filtrar o
  // deslizar tarjetas después no mueve la cámara, ni tampoco si la persona ya
  // movió el mapa. Sin turnos cerca, vuela a `vista.centro` con `vista.zoom`
  // (la referencia de cerca o CABA de lejos). Mientras la vista está
  // `esperando` no se mueve: si encuadrara, la referencia real ya no movería
  // la cámara al llegar. `maxZoom: 14`: nunca acerca más que antes (las
  // pastillas con el nombre del local aparecen desde `ZOOM_NOMBRES`).
  const encuadradoRef = useRef(false);
  const vueloRef = useRef<string | null>(null);
  const claveVistaRef = useRef<string | null>(null);
  const personaMovioRef = useRef(false);
  const [lat, lng] = center;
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
    const puntos = puntosDelEncuadre(vista, shifts);
    if (puntos.length === 0) {
      const clave = `${lat},${lng},${zoom}`;
      if (vueloRef.current === clave) return;
      vueloRef.current = clave;
      flyToPoint(map, [lat, lng], { zoom, duration: 1400, bottomPadding: paddingRef.current });
      return;
    }
    encuadradoRef.current = true;
    // En el teléfono el título, los chips y el aviso flotan sobre el mapa
    // (hasta ~250 px con el título en tres renglones y «No pudimos ubicarte»,
    // más los ~40 px del globo del pin, que se dibuja arriba de su punto)
    // y tapaban el punto y los pines de arriba. Desde `md` el título va en el
    // panel de al lado y no hay nada encima. Abajo, la hoja va como padding
    // del mapa (`createBottomPaddingApplier`); el encuadre queda arriba de las
    // tarjetas.
    const arriba = map.getContainer().clientWidth < ANCHO_SIN_CIELO ? 290 : 56;
    fitPoints(map, puntos, { padding: { top: arriba, left: 48, right: 48, bottom: 48 }, maxZoom: 14, duration: 900 });
    // `vista` entra por sus partes (la identidad cambia en cada render del padre).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, estado, zoom, ready, shifts]);

  const active = shifts.find((s) => s.id === activeId);
  const activeLat = active?.latitude;
  const activeLng = active?.longitude;

  // Scroll del carrusel -> tarjeta activa -> paneo al marcador de ESE turno.
  // `ready` en las dependencias (ver arriba): la primera tarjeta ya está
  // activa antes de que el mapa cargue, así que sin esto el paneo inicial se
  // perdía y el mapa se quedaba mostrando la zona del usuario en vez de la
  // dirección del turno — justo el síntoma reportado ("deberían pinearte y
  // dirigirte directamente a la dirección, no mostrar una zona que ya no
  // estás"). `zoom: 15` para que el paneo ACERQUE a la dirección: sin fijar
  // zoom, `easeTo` conserva el que hubiera, que tras el vuelo inicial es una
  // vista de barrio donde el pin queda perdido.
  //
  // Sólo con `followActive`: si corría también al abrir, la cámara volaba a
  // la persona y enseguida saltaba a la primera tarjeta, así que el mapa
  // mostraba siempre la zona de ese turno y no dónde estaba la persona
  // (auditoría de interfaz 2026-10-11, B02).
  useEffect(() => {
    if (!followActive || !mapRef.current || activeLat == null || activeLng == null) return;
    const options = { zoom: 15, duration: 450, bottomPadding: paddingRef.current };
    easeToPoint(mapRef.current, [activeLat, activeLng], options);
  }, [activeLat, activeLng, ready, followActive]);

  const clusterIndex = useMemo(() => buildShiftClusterIndex(shifts), [shifts]);

  const clusters = useMemo<ShiftClusterFeature[]>(() => {
    if (!viewport) return [];
    return clusterIndex.getClusters(viewport.bbox, Math.round(viewport.zoom));
  }, [clusterIndex, viewport]);

  // Stagger de aparición del más cercano al más lejano (docs/reference/MAPS_REDESIGN.md §5).
  const orderedClusters = useMemo(
    () =>
      [...clusters].sort((a, b) => {
        const da = haversineKm(center, [a.geometry.coordinates[1], a.geometry.coordinates[0]]);
        const db = haversineKm(center, [b.geometry.coordinates[1], b.geometry.coordinates[0]]);
        return da - db;
      }),
    [clusters, center]
  );

  // Las pastillas con el nombre del local (zoom 15 o más). Se recalculan al
  // terminar de mover el mapa, igual que los clusters.
  const pastillas = useMemo(() => {
    if (!viewport || viewport.zoom < ZOOM_NOMBRES) return new Map();
    const pines: PinParaPastilla[] = [];
    for (const f of orderedClusters) {
      if (isCluster(f)) continue;
      const { shiftId, companyName, payLabel, isMatch } = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const { x, y } = proyectarEnEncuadre(viewport.bbox, viewport.ancho, viewport.alto, lng, lat);
      pines.push({ id: shiftId, nombre: companyName, x, y, pinAncho: anchoEstimadoPin(payLabel, isMatch) });
    }
    return colocarPastillas(pines, viewport.ancho, activeId);
  }, [orderedClusters, viewport, activeId]);

  const handleClusterClick = useCallback(
    (clusterId: number, lng: number, lat: number) => {
      if (!mapRef.current) return;
      const expansionZoom = Math.min(clusterIndex.getClusterExpansionZoom(clusterId), 18);
      const options = { zoom: expansionZoom, duration: 600, bottomPadding: paddingRef.current };
      easeToPoint(mapRef.current, [lat, lng], options);
    },
    [clusterIndex]
  );

  // Handler estable para ShiftMarker: recibe el `id` en vez de cerrar sobre
  // la variable de cada iteración del `.map`, así React.memo puede evitar
  // re-renderizar los marcadores que no cambiaron al seleccionar uno.
  const handleShiftSelect = useCallback((id: string) => onSelect(id), [onSelect]);

  return (
    <MapView
      center={center}
      zoom={vista.zoom}
      onLoad={handleLoad}
      onMoveEnd={handleMoveEnd}
      className="absolute inset-0 h-full w-full"
    >
      {!sinOrigen && <UserPuck center={center} />}
      {!sinOrigen && <RadiusRing center={center} radiusKm={SEARCH_RADIUS_KM} />}
      {orderedClusters.map((feature, index) => {
        const [lng, lat] = feature.geometry.coordinates;
        if (isCluster(feature)) {
          return (
            <ClusterMarker
              key={`cluster-${feature.properties.cluster_id}`}
              clusterId={feature.properties.cluster_id}
              longitude={lng}
              latitude={lat}
              count={feature.properties.point_count}
              delayMs={index * 80}
              onClick={handleClusterClick}
            />
          );
        }
        const { shiftId, position, urgent, payAmount, payLabel, isMatch, companyName } = feature.properties;
        return (
          <ShiftMarker
            key={shiftId}
            id={shiftId}
            longitude={lng}
            latitude={lat}
            position={position}
            payAmount={payAmount}
            payLabel={payLabel}
            urgent={urgent}
            isMatch={isMatch}
            active={shiftId === activeId}
            delayMs={index * 80}
            nombre={companyName}
            pastilla={pastillas.get(shiftId) ?? null}
            onClick={handleShiftSelect}
          />
        );
      })}
    </MapView>
  );
}
