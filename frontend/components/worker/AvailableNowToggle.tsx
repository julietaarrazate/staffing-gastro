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
 *
 * ADR-0062: dura 2 horas y, en los últimos minutos, la tarjeta pregunta
 * «¿Seguís disponible?» (lo mismo que el aviso que llega al teléfono). «Sí, 2
 * horas más» es volver a prenderlo: se toma la posición de ese momento.
 */

import { useState } from "react";
import { MapPinIcon } from "@/components/icons";
import { Button, ErrorBanner } from "@/components/ui";
import { formatShiftTime } from "@/lib/datetime";
import { useAvailableNow } from "@/lib/use-available-now";

/** Qué se comparte, para qué y hasta cuándo (ADR-0014 y ADR-0043): la misma
 * posición sirve para que la persona vea los turnos de donde está y para que
 * los comercios de la zona la vean cerca. */
const TEXTO_APAGADO =
  "Compartís tu posición UNA vez (no un seguimiento): ves los turnos cerca de donde estás y los comercios de la zona te ven a la distancia real, no a la de tu domicilio. Se apaga solo a las 2 horas, o cuando quieras; un rato antes te preguntamos si seguís.";

function textoPrendido(until: string | null): string {
  return `Hasta las ${
    until ? formatShiftTime(until) : ""
  }, o hasta que lo apagués, ves los turnos cerca de donde estás y los comercios de la zona te ven a la distancia real. Es una sola posición, no un seguimiento.`;
}

function textoPreguntando(until: string | null): string {
  return `Se apaga a las ${
    until ? formatShiftTime(until) : ""
  }. Si seguís, tomamos tu posición de ahora y dura 2 horas más.`;
}

const SEGUIR = "Sí, 2 horas más";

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
  const { active, until, asking, loading, error, start, stop } = useAvailableNow(token);
  const titulo = asking
    ? "¿Seguís disponible?"
    : active
      ? "Estás disponible ahora"
      : "Avisá que estás disponible ahora";
  const texto = asking ? textoPreguntando(until) : active ? textoPrendido(until) : TEXTO_APAGADO;
  // Lo que se toca contesta: el que gira es el botón que se tocó.
  const [siguiendo, setSiguiendo] = useState(false);
  const seguir = () => {
    setSiguiendo(true);
    void start().finally(() => setSiguiendo(false));
  };
  const cargandoSeguir = loading && siguiendo;
  const cargandoOtro = loading && !siguiendo;

  if (enTarjeta) {
    return (
      <section data-testid="disponible-ahora" aria-label="Disponible ahora" className="tarjeta-compu">
        <div className="tarjeta-compu-cabeza mb-1.5!">
          <h2 className="tarjeta-compu-titulo">{titulo}</h2>
        </div>
        <p className="text-caption text-ink-soft">{texto}</p>

        {error && (
          <div className="mt-3">
            <ErrorBanner message={error} />
          </div>
        )}

        {asking && (
          <button
            type="button"
            onClick={seguir}
            disabled={loading}
            aria-busy={cargandoSeguir}
            className={`boton-compu mt-4 w-full ${quieta ? "boton-compu-sec" : "boton-compu-ambar"} disabled:opacity-60`}
          >
            {cargandoSeguir ? (
              <>
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                <span className="sr-only">Cargando…</span>
              </>
            ) : (
              SEGUIR
            )}
          </button>
        )}
        <button
          type="button"
          onClick={active ? stop : start}
          disabled={loading}
          aria-busy={cargandoOtro}
          className={`boton-compu ${asking ? "mt-2" : "mt-4"} w-full ${active || quieta ? "boton-compu-sec" : "boton-compu-ambar"} disabled:opacity-60`}
        >
          {cargandoOtro ? (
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
          <p className="text-sm font-semibold text-ink">{titulo}</p>
          <p className="mt-0.5 text-xs text-ink-soft">{texto}</p>
        </div>
      </div>

      {error && (
        <div className="mt-2.5">
          <ErrorBanner message={error} />
        </div>
      )}

      {asking && (
        <Button
          variant={quieta ? "surface" : "primary"}
          size="sm"
          fullWidth
          loading={cargandoSeguir}
          disabled={loading}
          onClick={seguir}
          className={quieta ? "boton-quieto mt-3" : "mt-3"}
        >
          {SEGUIR}
        </Button>
      )}
      <Button
        variant={active || quieta ? "surface" : "primary"}
        size="sm"
        fullWidth
        loading={cargandoOtro}
        disabled={loading}
        onClick={active ? stop : start}
        className={`${active || quieta ? "boton-quieto " : ""}${asking ? "mt-2" : "mt-3"}`}
      >
        {active ? "Dejar de compartir" : "Estoy disponible ahora"}
      </Button>
    </div>
  );
}
