// La pastilla y la barra del semáforo de «Servicios». El estado va siempre
// con texto, además del color.

import { cn } from "@/lib/cn";
import { anchoDeBarra, type Medicion, type Semaforo } from "@/lib/servicios";

const PASTILLA: Record<Semaforo, string> = {
  verde: "bg-success-tint text-success-text",
  amarillo: "bg-warning-tint text-warning-text",
  rojo: "bg-danger-tint text-danger-text",
  sin_dato: "bg-surface text-ink-soft",
  a_mano: "bg-surface text-ink-soft",
};

const PUNTO: Record<Semaforo, string> = {
  verde: "bg-success",
  amarillo: "bg-warning",
  rojo: "bg-danger",
  sin_dato: "bg-ink-mute",
  a_mano: "bg-ink-mute",
};

export function PastillaSemaforo({ semaforo, children }: { semaforo: Semaforo; children: string }) {
  return (
    <span
      data-semaforo={semaforo}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold",
        PASTILLA[semaforo]
      )}
    >
      <span aria-hidden className={cn("h-2 w-2 rounded-full", PUNTO[semaforo])} />
      {children}
    </span>
  );
}

export function BarraDeUso({ medicion }: { medicion: Medicion }) {
  const porcentaje = Math.round(medicion.porcentaje);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-ink">{medicion.nombre}</p>
        <p className="text-sm font-bold tabular-nums text-ink">{porcentaje} %</p>
      </div>
      <div
        role="progressbar"
        aria-label={medicion.nombre}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, porcentaje)}
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface ring-1 ring-line"
      >
        <div
          className={cn("h-full rounded-full", PUNTO[medicion.semaforo])}
          style={{ width: `${anchoDeBarra(medicion.porcentaje)}%` }}
        />
      </div>
      <p className="mt-1 text-xs text-ink-soft">{medicion.detalle}</p>
      {medicion.semaforo !== "verde" && (
        <p className="mt-0.5 text-xs text-ink-soft">Si llega al tope, {medicion.al_tope}.</p>
      )}
    </div>
  );
}
