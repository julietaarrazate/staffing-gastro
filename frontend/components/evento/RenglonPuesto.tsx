"use client";

import { PesosInput } from "@/components/ui";
import { MinusIcon, PlusIcon } from "@/components/icons";
import { unaPersona, type RolEvento } from "@/lib/evento";
import { SKILL_LABELS } from "@/lib/types";

const ENLACE = "flex min-h-11 items-center text-sm font-semibold text-primary-text underline";
const PASO =
  "tecla flex h-11 w-11 shrink-0 items-center justify-center text-ink aria-disabled:opacity-45";

/**
 * Un puesto del evento: la cantidad con − y + y el pago por persona al lado.
 * Su horario propio, si lo tiene, se carga en «Cuándo y dónde».
 */
export default function RenglonPuesto({
  rol,
  grupo,
  lleno,
  puedeOtroGrupo,
  onCambiar,
  onSumar,
  onRestar,
  onOtroGrupo,
}: {
  rol: RolEvento;
  /** 1 si es el único o el primero de su puesto; 2, 3… los siguientes. */
  grupo: number;
  /** El evento llegó al tope de personas. */
  lleno: boolean;
  puedeOtroGrupo: boolean;
  onCambiar: (cambio: Partial<RolEvento>) => void;
  onSumar: () => void;
  onRestar: () => void;
  onOtroGrupo: () => void;
}) {
  const nombre = SKILL_LABELS[rol.position];
  const deGrupo = grupo > 1 ? `, grupo ${grupo}` : "";
  return (
    <li id={`rol-${rol.key}`} data-testid="renglon-puesto" className="tarjeta-suave px-3 py-2.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words text-body font-bold leading-tight text-ink">
            {nombre}
            {grupo > 1 && <span className="font-medium text-ink-soft"> · grupo {grupo}</span>}
          </p>
          <label className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-ink-soft">
            <span aria-hidden="true">$</span>
            <PesosInput
              aria-label={`Pago por persona, ${nombre}${deGrupo}`}
              placeholder="15.000"
              value={rol.payAmount}
              onChange={(monto) => onCambiar({ payAmount: monto })}
              className="campo min-h-11 w-24 min-w-0 rounded-[var(--radius-input)] px-2.5 text-body font-bold text-ink"
            />
            <span>por persona</span>
          </label>
        </div>
        <button type="button" onClick={onRestar} aria-label={`Sacar ${unaPersona(rol.position)}${deGrupo}`} className={PASO}>
          <MinusIcon size={18} />
        </button>
        <span className="min-w-7 text-center text-xl font-extrabold tabular-nums text-ink" aria-live="polite">
          <span data-testid="cantidad">{rol.count}</span>
        </span>
        <button
          type="button"
          onClick={onSumar}
          aria-disabled={lleno || undefined}
          aria-label={`Sumar ${unaPersona(rol.position)}${deGrupo}`}
          className={PASO}
        >
          <PlusIcon size={18} />
        </button>
      </div>
      {puedeOtroGrupo && (
        <div className="flex justify-end">
          <button type="button" onClick={onOtroGrupo} aria-label={`Otro grupo de ${nombre}`} className={ENLACE}>
            Otro grupo
          </button>
        </div>
      )}
    </li>
  );
}
