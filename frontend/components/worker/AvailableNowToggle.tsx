"use client";

/**
 * Control de "Disponible ahora" (ADR-0014): el trabajador comparte dónde
 * está buscando en este momento, para que la distancia que ve el comercio
 * (mapa y postulaciones) no dependa de su domicilio, y para que su Inicio y
 * su Mapa le muestren los turnos de ese lugar (ADR-0043).
 *
 * Mismo criterio explícito y reversible que `EnRouteToggle` ("va en
 * camino"): el texto dice qué se comparte y hasta cuándo, nunca "compartir
 * ubicación" a secas. Diferencia real con "va en camino": esto es UNA
 * captura, no un seguimiento — se lo dice también en el texto, porque es la
 * pregunta que le importa a quien está por tocar el botón.
 */

import { MapPinIcon } from "@/components/icons";
import { Button, ErrorBanner } from "@/components/ui";
import { formatShiftTime } from "@/lib/datetime";
import { useAvailableNow } from "@/lib/use-available-now";

/** Qué se comparte, para qué y hasta cuándo (ADR-0014 y ADR-0043): la misma
 * posición sirve para que la persona vea los turnos de donde está y para que
 * los comercios de la zona la vean cerca. */
const TEXTO_APAGADO =
  "Compartís tu posición UNA vez (no un seguimiento): ves los turnos cerca de donde estás y los comercios de la zona te ven a la distancia real, no a la de tu domicilio. Se apaga solo a las 4 horas, o cuando quieras.";

function textoPrendido(until: string | null): string {
  return `Hasta las ${
    until ? formatShiftTime(until) : ""
  }, o hasta que lo apagués, ves los turnos cerca de donde estás y los comercios de la zona te ven a la distancia real. Es una sola posición, no un seguimiento.`;
}

export default function AvailableNowToggle({
  token,
  quieta = false,
  enTarjeta = false,
}: {
  token: string | null;
  /** La acción de la pantalla es otra (un solo ámbar por pantalla): el botón
   * va quieto, con el relleno de la hoja y la letra azul. */
  quieta?: boolean;
  /** ADR-0033 (Mi perfil en la compu): una `.tarjeta-compu` con el mismo texto
   * y los mismos estados; el botón es `.boton-compu` (ámbar sólo si es la acción). */
  enTarjeta?: boolean;
}) {
  const { active, until, loading, error, start, stop } = useAvailableNow(token);

  if (enTarjeta) {
    return (
      <section data-testid="disponible-ahora" aria-label="Disponible ahora" className="tarjeta-compu">
        <div className="tarjeta-compu-cabeza mb-1.5!">
          <h2 className="tarjeta-compu-titulo">
            {active ? "Estás disponible ahora" : "Avisá que estás disponible ahora"}
          </h2>
        </div>
        <p className="text-caption text-ink-soft">
          {active
            ? textoPrendido(until)
            : TEXTO_APAGADO}
        </p>

        {error && (
          <div className="mt-3">
            <ErrorBanner message={error} />
          </div>
        )}

        <button
          type="button"
          onClick={active ? stop : start}
          disabled={loading}
          aria-busy={loading}
          className={`boton-compu mt-4 w-full ${active || quieta ? "boton-compu-sec" : "boton-compu-ambar"} disabled:opacity-60`}
        >
          {loading ? (
            <>
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              <span className="sr-only">Cargando…</span>
            </>
          ) : active ? (
            "Dejar de compartir"
          ) : (
            "Estoy disponible ahora"
          )}
        </button>
      </section>
    );
  }

  return (
    // `caja-suave`, `disponible-activo` y `boton-quieto`: los ganchos de la
        // dirección suave (ADR-0028), que sólo pesan adentro de `.estilo-suave`.
    <div className="caja-suave rounded-[var(--radius-card)] bg-surface p-3.5 ring-1 ring-line">
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
            active ? "disponible-activo bg-primary text-night" : "bg-card text-ink-mute"
          }`}
        >
          <MapPinIcon size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">
            {active ? "Estás disponible ahora" : "Avisá que estás disponible ahora"}
          </p>
          <p className="mt-0.5 text-xs text-ink-soft">
            {active
              ? textoPrendido(until)
              : TEXTO_APAGADO}
          </p>
        </div>
      </div>

      {error && (
        <div className="mt-2.5">
          <ErrorBanner message={error} />
        </div>
      )}

      <Button
        variant={active || quieta ? "surface" : "primary"}
        size="sm"
        fullWidth
        loading={loading}
        onClick={active ? stop : start}
        className={active || quieta ? "boton-quieto mt-3" : "mt-3"}
      >
        {active ? "Dejar de compartir" : "Estoy disponible ahora"}
      </Button>
    </div>
  );
}
