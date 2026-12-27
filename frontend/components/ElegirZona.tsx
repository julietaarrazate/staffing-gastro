"use client";

/**
 * Elegir la zona tocando: el GPS primero; si no, la provincia como un renglón y
 * sus barrios o ciudades como una lista. Qué se elige y qué se entrega es lo
 * mismo que en `LocationPicker` (`useUbicacion`).
 */
import { useEffect, useId, useRef, useState } from "react";
import { useUbicacion, type LocationSelection } from "@/components/LocationPicker";
import { CheckIcon, ChevronRightIcon, LocateIcon } from "@/components/icons";
import { PROVINCES } from "@/lib/locations";
import estilos from "./ElegirZona.module.css";

/** Con menos que esto se ve entera y el buscador sobra. */
const LISTA_LARGA = 8;

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function ElegirZona({
  onSelect,
  initialCity,
}: {
  onSelect: (selection: LocationSelection) => void;
  initialCity?: string | null;
}) {
  const id = useId();
  const { provinceIdx, localityName, province, geoStatus, geoMsg, changeProvince, selectLocality, useMyLocation: ubicarme } =
    useUbicacion({ onSelect, initialCity });
  const [busqueda, setBusqueda] = useState("");
  const lista = useRef<HTMLDivElement>(null);
  const nivel = province.localityLabel;
  const larga = province.localities.length > LISTA_LARGA;
  // Sólo se filtra con el buscador a la vista: si no, no habría dónde borrarlo.
  const visibles = larga
    ? province.localities.filter((l) => sinTildes(l.name).includes(sinTildes(busqueda.trim())))
    : province.localities;

  // La elegida queda a la vista dentro de la lista (no se mueve la hoja).
  useEffect(() => {
    const caja = lista.current;
    const fila = caja?.querySelector<HTMLElement>("input:checked")?.parentElement;
    if (!caja || !fila) return;
    const arriba = fila.offsetTop;
    if (arriba < caja.scrollTop || arriba + fila.offsetHeight > caja.scrollTop + caja.clientHeight) {
      // Dos renglones más arriba, enteros: sin uno cortado contra el borde.
      const primera = fila.previousElementSibling?.previousElementSibling ?? caja.firstElementChild;
      caja.scrollTop = primera instanceof HTMLElement ? primera.offsetTop : arriba;
    }
  }, [provinceIdx, localityName]);

  return (
    <div className="flex flex-col">
      <button type="button" onClick={() => {
          setBusqueda("");
          ubicarme();
        }} disabled={geoStatus === "loading"} className={estilos.ubicar}>
        <LocateIcon size={20} />
        {geoStatus === "loading" ? "Obteniendo ubicación…" : "Usar mi ubicación"}
      </button>
      <p role="status" className={geoMsg ? `mt-2 text-sm font-semibold ${geoStatus === "error" ? "text-danger-text" : "text-ink"}` : undefined}>
        {geoMsg}
      </p>

      <p className={estilos.rotulo}>O elegila</p>
      <div className={estilos.provincia}>
        <span className="min-w-0 flex-1" aria-hidden>
          <span className={estilos.provinciaRotulo}>Provincia</span>
          <span className="block break-words text-sm font-extrabold text-ink">{province.name}</span>
        </span>
        <ChevronRightIcon size={18} aria-hidden className="shrink-0 text-ink-mute" />
        {/* El desplegable del teléfono, invisible encima del renglón. */}
        <select
          aria-label="Provincia"
          value={provinceIdx}
          onChange={(e) => {
            setBusqueda("");
            changeProvince(Number(e.target.value));
          }}
        >
          {PROVINCES.map((p, i) => (
            <option key={p.name} value={i}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <p id={`${id}-nivel`} className={estilos.rotulo}>
        {nivel}
      </p>
      {larga && (
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          // Enter en el buscador no tiene que guardar la parte.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          aria-label={`Buscar ${nivel.toLowerCase()}`}
          placeholder={`Buscar ${nivel.toLowerCase()}`}
          className="campo mb-2 min-h-[44px] w-full rounded-[var(--radius-input)] bg-surface px-3.5 text-base text-ink outline-none ring-1 ring-line"
        />
      )}
      <div ref={lista} role="radiogroup" aria-labelledby={`${id}-nivel`} className={estilos.lista}>
        {visibles.map((l) => (
          <label key={l.name} className={estilos.fila}>
            <input type="radio" name={`${id}-zona`} checked={l.name === localityName} onChange={() => selectLocality(l.name)} />
            <span className="min-w-0 break-words">{l.name}</span>
            <CheckIcon size={18} strokeWidth={3.2} aria-hidden className={estilos.tilde} />
          </label>
        ))}
        {visibles.length === 0 && <p className="px-3 py-3 text-sm text-ink-soft">No hay ninguno con ese nombre.</p>}
      </div>
    </div>
  );
}
