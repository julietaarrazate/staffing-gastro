"use client";

import type { MouseEvent } from "react";
import { BotonPaso } from "@/components/ui";
import { MoonIcon } from "@/components/icons";
import { FRANJAS, correrEntrada, correrHora, diaCompleto, esHora, franjaDe, sumarDias, type Cuando } from "@/lib/cuando";
import estilos from "./horas.module.css";

/** En la compu un campo transparente no abre solo su selector. */
function abrirSelector(e: MouseEvent<HTMLInputElement>) {
  try {
    e.currentTarget.showPicker();
  } catch {
    // Sin `showPicker` (o ya abierto) queda el comportamiento del teléfono.
  }
}

/**
 * «Entra» y «Sale»: la hora grande (tocarla abre el reloj del teléfono) con − y
 * + de media hora, y los horarios de siempre. Si sale antes de lo que entra,
 * termina al día siguiente, y se dice.
 */
export default function Horas({
  valor,
  onCambiar,
  id,
  nombre,
  errores = [],
}: {
  valor: Cuando;
  onCambiar: (valor: Cuando) => void;
  /** Prefijo de los ids de las partes (`-entra`, `-sale`). */
  id: string;
  /** El puesto, cuando no es el horario de todo el evento. */
  nombre?: string;
  /** Qué está mal, ya en castellano. */
  errores?: (string | null)[];
}) {
  const { dia, entra, sale } = valor;
  const para = nombre ? `, ${nombre}` : "";
  const extremo = (cual: "entra" | "sale", rotulo: string, verbo: string) => {
    const hora = valor[cual];
    // Sin hora todavía, el primer toque parte de la noche (o de cuatro horas
    // después de entrar): queda a la vista y se sigue corrigiendo.
    const base = cual === "entra" ? "20:00" : entra ? correrHora(entra, 240) : "00:00";
    const correr = (minutos: number) => {
      if (!hora) onCambiar({ ...valor, [cual]: base });
      else if (cual === "entra") onCambiar(correrEntrada(valor, minutos));
      else onCambiar({ ...valor, sale: correrHora(hora, minutos) });
    };
    return (
      <div id={`${id}-${cual}`} className={estilos.extremo}>
        <p className="text-sm font-semibold text-ink-soft">{rotulo}</p>
        <div className={estilos.hora}>
          <span aria-live="polite">{hora || "--:--"}</span>
          <input
            type="time"
            aria-label={nombre ? `${rotulo} este puesto` : rotulo}
            value={hora}
            onChange={(e) => {
              const elegida = e.target.value.slice(0, 5);
              if (esHora(elegida)) onCambiar({ ...valor, [cual]: elegida });
            }}
            onClick={abrirSelector}
            className={estilos.encima}
          />
        </div>
        <div className="flex justify-center gap-2">
          <BotonPaso signo="menos" aria-label={`${verbo} media hora antes${para}`} onClick={() => correr(-30)} />
          <BotonPaso signo="mas" aria-label={`${verbo} media hora después${para}`} onClick={() => correr(30)} />
        </div>
      </div>
    );
  };
  return (
    <div>
      <div className={estilos.horas}>
        {extremo("entra", "Entra", "Entrar")}
        {extremo("sale", "Sale", "Salir")}
      </div>
      <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-sm font-semibold text-ink-soft empty:hidden" aria-live="polite">
        {!!entra && !!sale && sale < entra && (
          <span className="inline-flex items-center gap-1.5" data-testid="termina-otro-dia">
            <MoonIcon size={14} className="shrink-0" />
            {dia ? `Termina el ${diaCompleto(sumarDias(dia, 1))}` : "Termina al día siguiente"}
          </span>
        )}
      </p>
      {errores.filter(Boolean).map((error) => (
        <p key={error} role="alert" className="mt-2 text-center text-sm font-semibold text-danger-text">
          {error}
        </p>
      ))}
      <div role="group" aria-label={`Horarios de siempre${para}`} className="mt-4 grid grid-cols-4 gap-1.5">
        {FRANJAS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={franjaDe(entra, sale) === f.id}
            onClick={() => onCambiar({ ...valor, entra: f.entra, sale: f.sale })}
            className="flex min-h-[48px] min-w-0 flex-col items-center justify-center rounded-[var(--radius-relieve)] bg-card px-0.5 text-center text-caption font-bold leading-tight text-ink ring-1 ring-line transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 aria-pressed:bg-ink aria-pressed:text-card aria-pressed:ring-ink"
          >
            {f.nombre}
            <span className="text-label font-semibold">
              {Number(f.entra.slice(0, 2))} a {Number(f.sale.slice(0, 2))}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
