"use client";

/**
 * Alta de la ubicación del comercio "desde el mapa" (ADR-0006). Reemplaza a
 * `LocationPicker` como método principal del alta: el comercio busca su
 * dirección con un geocoder gratuito (Nominatim/OSM, ver `lib/geocoder.ts`),
 * el mapa centra ahí con un pin arrastrable, y el comercio ajusta a mano si
 * el geocoder erró unos metros. **La posición final del pin es la fuente de
 * verdad de `latitude/longitude`**; la dirección/ciudad vienen del resultado
 * elegido pero quedan editables.
 *
 * Si el geocoder falla (red/disponibilidad) se muestra un aviso y se ofrece
 * volver al `LocationPicker` clásico vía `onFallback` — el alta nunca queda
 * bloqueada por una dependencia externa caída.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Marker, type MapRef, type MarkerDragEvent } from "@vis.gl/react-maplibre";
import MapView from "@/components/map/MapView";
import { flyToPoint } from "@/lib/map/camera";
import { getCurrentPosition } from "@/lib/geolocation";
import { searchAddress, type GeocodeResult } from "@/lib/geocoder";
import { TextField } from "@/components/ui";
import { SearchIcon, MapPinIcon, AlertTriangleIcon, XCircleIcon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { CENTRO_CABA, ZOOM_AMPLIO } from "@/lib/map/centro-del-mapa";

const DEBOUNCE_MS = 400;
/** Sin pin todavía: CABA de lejos y sin marcador (la vista amplia de
 *  `centroDelMapa`), hasta que haya una búsqueda o un pin previo. */
const DEFAULT_CENTER = CENTRO_CABA;

export interface MapAddressSelection {
  address: string;
  city: string;
  latitude: number;
  longitude: number;
}

type SearchStatus = "idle" | "loading" | "success" | "empty" | "error";

export default function MapAddressPicker({
  initial,
  onChange,
  onFallback,
}: {
  initial?: Partial<MapAddressSelection>;
  /** La posición final del pin es la fuente de verdad de lat/lng (ADR-0006). */
  onChange: (selection: MapAddressSelection) => void;
  /** El comercio pidió volver al selector manual (provincia/localidad). */
  onFallback: () => void;
}) {
  const hasInitialPin =
    typeof initial?.latitude === "number" && typeof initial?.longitude === "number";

  const [query, setQuery] = useState(initial?.address ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(
    hasInitialPin
      ? { lat: initial!.latitude as number, lng: initial!.longitude as number }
      : null
  );
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [status, setStatus] = useState<SearchStatus>("idle");
  const [dragging, setDragging] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  // El geocoder por texto ubica aproximado (a veces erra la cuadra/edificio,
  // reporte real de Julieta con su propia dirección). Antes la única pista de
  // que el pin es ajustable era un texto chico debajo del mapa, fácil de no
  // ver — este cartel es explícito y desaparece recién cuando el comercio
  // arrastra el pin, usa su ubicación GPS, o confirma a mano.
  const [justPickedFromSearch, setJustPickedFromSearch] = useState(false);

  const mapRef = useRef<MapRef | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // No dispara una búsqueda al precargar la dirección ya guardada del perfil.
  const skipNextSearchRef = useRef(Boolean(initial?.address));

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    },
    []
  );

  useEffect(() => {
    // Lo pendiente se cancela siempre (también cuando la selección se salta la
    // búsqueda); si no, un timer viejo dispara igual y reabre la lista encima.
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    // Query corta: no se dispara pedido ni se resetea estado acá (evita
    // setState síncrono en el cuerpo del efecto) — el render ya oculta el
    // dropdown para queries < 3 caracteres, ver `showDropdown` más abajo.
    const trimmed = query.trim();
    if (trimmed.length < 3) return;

    debounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      abortRef.current = controller;
      setStatus("loading");
      searchAddress(trimmed, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          setStatus(found.length ? "success" : "empty");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResults([]);
          setStatus("error");
        });
    }, DEBOUNCE_MS);
  }, [query]);

  const handleLoad = useCallback((map: MapRef) => {
    mapRef.current = map;
  }, []);

  function selectResult(result: GeocodeResult) {
    // El cambio de texto que hace esta selección no tiene que reabrir la lista
    // (el efecto de búsqueda se dispararía con el texto elegido). Si el texto no
    // cambia, el efecto no corre y el flag quedaría armado para la próxima tecla.
    if (result.address !== query) skipNextSearchRef.current = true;
    setQuery(result.address);
    setAddress(result.address);
    setCity(result.city);
    setPin({ lat: result.latitude, lng: result.longitude });
    setResults([]);
    setStatus("idle");
    setJustPickedFromSearch(true);
    flyToPoint(mapRef.current, [result.latitude, result.longitude], { zoom: 17, duration: 900 });
    onChange({
      address: result.address,
      city: result.city,
      latitude: result.latitude,
      longitude: result.longitude,
    });
  }

  function handleDragStart() {
    setDragging(true);
    // Además del propio manejo de MapLibre GL (que ya debería frenar el
    // paneo mientras se arrastra el marker), lo apagamos a mano: reporte
    // real de Julieta de que el mapa entero se movía junto con el pin en
    // vez de quedar fijo — defensa barata contra el bug más común y
    // documentado de "arrastrar el marker también arrastra el mapa".
    mapRef.current?.getMap().dragPan.disable();
  }

  function handleDragEnd(e: MarkerDragEvent) {
    setDragging(false);
    setJustPickedFromSearch(false);
    mapRef.current?.getMap().dragPan.enable();
    const { lat, lng } = e.lngLat;
    setPin({ lat, lng });
    onChange({ address, city, latitude: lat, longitude: lng });
  }

  function editAddress(value: string) {
    setAddress(value);
    if (pin) onChange({ address: value, city, latitude: pin.lat, longitude: pin.lng });
  }

  function editCity(value: string) {
    setCity(value);
    if (pin) onChange({ address, city: value, latitude: pin.lat, longitude: pin.lng });
  }

  async function useMyLocation() {
    setGeoBusy(true);
    setGeoError(null);
    try {
      const { latitude, longitude } = await getCurrentPosition();
      setPin({ lat: latitude, lng: longitude });
      setJustPickedFromSearch(false);
      flyToPoint(mapRef.current, [latitude, longitude], { zoom: 16, duration: 900 });
      onChange({ address, city, latitude, longitude });
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : "No pudimos acceder a tu ubicación.");
    } finally {
      setGeoBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <div className="foco-contenedor flex items-center gap-2 rounded-[var(--radius-input)] bg-card px-3.5 ring-1 ring-line">
          <SearchIcon size={17} className="shrink-0 text-ink-mute" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscá la dirección de tu local"
            aria-label="Buscar dirección"
            data-foco-contenedor
            className="min-h-[48px] w-full bg-transparent text-body text-ink outline-none placeholder:text-ink-mute"
          />
          {status === "loading" && (
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          )}
          {query && status !== "loading" && (
            <button
              type="button"
              aria-label="Borrar búsqueda"
              onClick={() => {
                setQuery("");
                setResults([]);
                setStatus("idle");
              }}
              className="shrink-0 text-ink/25 hover:text-ink-mute"
            >
              <XCircleIcon size={17} />
            </button>
          )}
        </div>

        {query.trim().length >= 3 && status === "success" && results.length > 0 && (
          <ul className="absolute z-10 mt-1.5 w-full overflow-hidden rounded-2xl bg-card py-1 shadow-[var(--shadow-float)] ring-1 ring-line">
            {results.map((result, idx) => (
              <li key={`${result.latitude}-${result.longitude}-${idx}`}>
                <button
                  type="button"
                  onClick={() => selectResult(result)}
                  className="flex w-full items-start gap-2 px-3.5 py-2.5 text-left text-sm hover:bg-surface"
                >
                  <MapPinIcon size={16} className="mt-0.5 shrink-0 text-ink-mute" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{result.address}</span>
                    {result.city && (
                      <span className="block truncate text-xs text-ink-soft">{result.city}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {query.trim().length >= 3 && status === "empty" && (
          <p className="mt-1.5 px-1 text-xs text-ink-soft">
            No encontramos esa dirección. Probá con otro texto (calle y altura) o ajustá el pin a mano.
          </p>
        )}
      </div>

      {status === "error" && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text ring-1 ring-warning/20">
          <span className="flex items-center gap-2">
            <AlertTriangleIcon size={16} className="shrink-0" />
            No pudimos conectarnos al buscador de direcciones.
          </span>
          <button
            type="button"
            onClick={onFallback}
            className="shrink-0 font-semibold underline decoration-warning/40 underline-offset-2 hover:opacity-80"
          >
            Usar selector manual
          </button>
        </div>
      )}

      <div className="mapa-selector relative h-64 w-full overflow-hidden rounded-[var(--radius-card)] ring-1 ring-line">
        <MapView
          center={pin ? [pin.lat, pin.lng] : DEFAULT_CENTER}
          zoom={hasInitialPin ? 16 : ZOOM_AMPLIO}
          onLoad={handleLoad}
          className="absolute inset-0 h-full w-full"
          // Mapa embebido en un formulario largo con scroll (reporte real de
          // Julieta): sin esto, arrastrar un dedo sobre el mapa para seguir
          // bajando la página lo paneaba a él en cambio, atrapando el scroll.
          cooperativeGestures
        >
          {pin && (
            <Marker
              longitude={pin.lng}
              latitude={pin.lat}
              anchor="bottom"
              draggable
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
            >
              <div
                className={cn(
                  "origin-bottom cursor-grab transition-transform duration-150 ease-out active:cursor-grabbing",
                  dragging ? "-translate-y-1.5 scale-110" : "scale-100"
                )}
              >
                <svg
                  width="34"
                  height="44"
                  viewBox="0 0 34 44"
                  className="drop-shadow-[0_6px_10px_rgba(17,17,17,0.35)]"
                >
                  <path
                    d="M17 0C7.6 0 0 7.6 0 17c0 12.2 17 27 17 27s17-14.8 17-27C34 7.6 26.4 0 17 0z"
                    fill="var(--color-primary)"
                  />
                  <circle cx="17" cy="17" r="6.5" fill="white" />
                </svg>
              </div>
            </Marker>
          )}
        </MapView>

        {!pin && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-card/75 px-6 text-center text-sm font-medium text-ink-soft">
            Buscá tu dirección arriba para ubicar el local en el mapa
          </div>
        )}
      </div>

      {justPickedFromSearch && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text ring-1 ring-warning/20">
          <span className="flex items-center gap-2">
            <AlertTriangleIcon size={16} className="shrink-0" />
            Este punto es aproximado. Arrastrá el pin hasta la entrada de tu
            local, o usá tu ubicación GPS si estás ahí ahora.
          </span>
          <button
            type="button"
            onClick={() => setJustPickedFromSearch(false)}
            className="shrink-0 font-semibold underline decoration-warning/40 underline-offset-2 hover:opacity-80"
          >
            Ya lo verifiqué
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-soft">
          {pin
            ? "Arrastrá el pin para ajustar la ubicación exacta."
            : "También podés usar tu ubicación actual como punto de partida."}
        </p>
        <button
          type="button"
          onClick={useMyLocation}
          disabled={geoBusy}
          className={cn(
            // Recto, como los demás secundarios (2026-11-19). Recién elegida
            // una dirección del buscador se resalta en azul hondo, como lo
            // actual de un indicador: antes en ámbar, que es sólo la acción.
            "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[var(--radius-relieve)] px-3 py-1.5 text-xs font-semibold ring-1 disabled:opacity-60",
            justPickedFromSearch
              ? "bg-primary-text text-card ring-primary-text"
              : "bg-card text-ink ring-line hover:bg-surface"
          )}
        >
          <MapPinIcon size={14} />
          {geoBusy ? "Obteniendo ubicación…" : "Usar mi ubicación actual"}
        </button>
      </div>
      {geoError && <p className="text-xs text-danger-text">{geoError}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label="Dirección" value={address} onChange={editAddress} placeholder="Calle y altura" />
        <TextField label="Ciudad / barrio" value={city} onChange={editCity} placeholder="Ej: Palermo, CABA" />
      </div>

      <button
        type="button"
        onClick={onFallback}
        className="w-fit text-xs font-medium text-ink-soft underline decoration-line underline-offset-2 hover:text-ink"
      >
        ¿No encontrás tu dirección? Cargala a mano
      </button>
    </div>
  );
}
