"use client";

import Link from "next/link";
import { useState } from "react";
import { MapPinIcon } from "@/components/icons";
import { formatShiftTime } from "@/lib/datetime";
import { plural } from "@/lib/format";
import {
  captureCurrentLocation,
  clearStoredLocation,
  type CurrentLocation,
} from "@/lib/current-location";

/**
 * Desde dónde se están midiendo los turnos del feed, siempre a la vista.
 *
 * El trabajador tiene que poder saber —y cambiar— desde qué punto se ordena
 * su feed. Antes se medía siempre desde la zona fija del perfil, sin decirlo
 * en ningún lado: si estabas en otro barrio, los turnos de al lado te
 * aparecían como lejanos y no había forma de entender por qué.
 */
export default function LocationBar({
  current,
  profileCity,
  onChange,
  cantidad,
  disponibleHasta = null,
}: {
  current: CurrentLocation | null;
  profileCity: string | null;
  onChange: (location: CurrentLocation | null) => void;
  /** «Disponible ahora» prendido y vigente (ADR-0043): los turnos se miden
   *  desde la posición que la persona compartió. Se dice eso, y hasta qué
   *  hora, en vez de la zona del perfil; lo que se toca lleva al perfil, que
   *  es donde se apaga. «Estoy acá», si se usó, sigue mandando. */
  disponibleHasta?: string | null;
  /** La compu de Buscar (ADR-0033): la línea del encabezado empieza con cuántos
   *  turnos hay («3 turnos cerca de Palermo · Estoy acá»); `null` mientras no se
   *  sabe (carga o error). Sin esto, la línea de siempre del Inicio. */
  cantidad?: number | null;
}) {
  // `null` (cargando o con error): la línea de la compu, sin la cuenta todavía.
  const compu = cantidad !== undefined;
  const conCuenta = typeof cantidad === "number";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disponible = !current && disponibleHasta !== null;
  const hasta = disponibleHasta ? formatShiftTime(disponibleHasta) : "";

  async function useHere() {
    setError(null);
    setLoading(true);
    try {
      onChange(await captureCurrentLocation());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No pudimos acceder a tu ubicación."
      );
    } finally {
      setLoading(false);
    }
  }

  function backToProfile() {
    clearStoredLocation();
    onChange(null);
    setError(null);
  }

  return (
    // Un renglón debajo del saludo, no una barra propia (2026-09-28,
    // diagnóstico de sobrecarga): arriba del primer turno había buscador,
    // barra de ubicación y chips, tres maneras de decir qué y dónde. La zona
    // sigue a la vista y se cambia desde acá mismo, sin ocupar una fila.
    // Desde el 2026-11-18 va sobre el cielo del Inicio (`.app-cielo`): la
    // letra hereda la tinta del cielo, y lo que se toca va subrayado en vez
    // de en el azul de los links, que sobre el celeste no llega a contraste.
    <div className={compu ? "ubicacion-compu" : "mt-1"}>
      <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm">
        {!compu && <MapPinIcon size={14} className="shrink-0 opacity-70" />}
        <span className="min-w-0 truncate">
          {conCuenta && (
            <>
              <b data-testid="buscar-cuenta" className="font-semibold text-ink">
                {plural(cantidad, "turno", "turnos")}
              </b>{" "}
            </>
          )}
          {current || disponible ? (
            <>
              {conCuenta ? "cerca de " : "Turnos cerca de "}
              <span className={compu ? "" : "font-semibold"}>donde estás ahora</span>
            </>
          ) : profileCity ? (
            <>
              {conCuenta ? "cerca de " : "Turnos cerca de "}
              <span className={compu ? "" : "font-semibold"}>{profileCity}</span>
            </>
          ) : conCuenta ? (
            "· sin tu ubicación"
          ) : (
            "Ordená los turnos por cercanía"
          )}
        </span>
        {compu && <span aria-hidden>·</span>}
        {/* Sin punto entre la zona y la acción: a 320 px la acción baja de
            renglón y el punto quedaba colgando. La separa el subrayado. */}
        {current ? (
          <button
            type="button"
            onClick={backToProfile}
            className={`shrink-0 font-semibold underline underline-offset-2 ${compu ? "ubicacion-compu-accion" : ""}`}
          >
            Volver a mi zona
          </button>
        ) : disponible ? (
          <Link
            href="/profile"
            data-testid="ubicacion-disponible-ahora"
            className={`shrink-0 font-semibold underline underline-offset-2 ${compu ? "ubicacion-compu-accion" : ""}`}
          >
            Disponible ahora{hasta ? ` hasta las ${hasta}` : ""}
          </Link>
        ) : (
          <button
            type="button"
            onClick={useHere}
            disabled={loading}
            className={`shrink-0 font-semibold underline underline-offset-2 disabled:opacity-60 ${compu ? "ubicacion-compu-accion" : ""}`}
          >
            {loading ? "Ubicando…" : "Estoy acá"}
          </button>
        )}
      </p>
      {error && (
        <p className="mt-1.5 inline-block rounded-[var(--radius-chip)] bg-card px-2 py-1 text-xs text-danger-text">{error}</p>
      )}
    </div>
  );
}
