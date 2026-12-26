"use client";

import ShiftDayHint from "@/components/ShiftDayHint";
import { PesosInput } from "@/components/ui";
import { MinusIcon, PlusIcon } from "@/components/icons";
import { unaPersona, type RolEvento } from "@/lib/evento";
import { SKILL_LABELS } from "@/lib/types";
import { finConDiaResuelto, resolverHorario, terminaAlDiaSiguiente } from "@/lib/turno-horario";

const ENLACE = "flex min-h-11 items-center text-sm font-semibold text-primary-text underline";
const PASO =
  "tecla flex h-11 w-11 shrink-0 items-center justify-center text-ink aria-disabled:opacity-45";

/**
 * Un puesto del evento: la cantidad con − y +, el pago por persona al lado y,
 * si hace falta, su propio horario.
 */
export default function RenglonPuesto({
  rol,
  grupo,
  lleno,
  puedeOtroGrupo,
  inicioDelEvento,
  finDelEvento,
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
  inicioDelEvento: string;
  finDelEvento: string;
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
      {rol.propio && (
        <HorarioPropio
          rol={rol}
          onCambiar={onCambiar}
        />
      )}
      <div className="flex flex-wrap justify-between gap-x-4">
        {rol.propio ? (
          <button type="button" onClick={() => onCambiar({ propio: false, startAt: "", endAt: "" })} className={ENLACE}>
            Usar el horario del evento
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onCambiar({ propio: true, startAt: inicioDelEvento, endAt: finDelEvento })}
            className={ENLACE}
          >
            Otro horario para este puesto
          </button>
        )}
        {puedeOtroGrupo && (
          <button type="button" onClick={onOtroGrupo} aria-label={`Otro grupo de ${nombre}`} className={ENLACE}>
            Otro grupo
          </button>
        )}
      </div>
    </li>
  );
}

/** Horario propio de un puesto: mismas reglas que el del evento (inicio no
 *  pasado, 1 a 16 horas, «de 21 a 02» termina al día siguiente). */
function HorarioPropio({ rol, onCambiar }: { rol: RolEvento; onCambiar: (cambio: Partial<RolEvento>) => void }) {
  const horario = resolverHorario(rol.startAt, rol.endAt);
  return (
    <div className="mt-2.5 flex flex-col gap-3 lg:flex-row" data-testid="horario-propio">
      <label className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-xs font-semibold text-ink-soft">Inicio de este puesto</span>
        <input
          type="datetime-local"
          value={rol.startAt}
          onChange={(e) => onCambiar({ startAt: e.target.value, endAt: finConDiaResuelto(e.target.value, rol.endAt) })}
          aria-invalid={horario.errorInicio ? true : undefined}
          className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
        />
        {horario.errorInicio && (
          <span role="alert" className="text-sm font-semibold text-danger-text">
            {horario.errorInicio}
          </span>
        )}
      </label>
      <label className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-xs font-semibold text-ink-soft">Fin de este puesto</span>
        <input
          type="datetime-local"
          value={rol.endAt}
          onChange={(e) => onCambiar({ endAt: finConDiaResuelto(rol.startAt, e.target.value, rol.endAt) })}
          aria-invalid={horario.errorFin ? true : undefined}
          className="campo min-h-[44px] min-w-0 rounded-[var(--radius-input)] px-3 text-body text-ink"
        />
        {horario.errorFin ? (
          <span role="alert" className="text-sm font-semibold text-danger-text">
            {horario.errorFin}
          </span>
        ) : (
          <ShiftDayHint value={horario.fin} alDiaSiguiente={horario.alDiaSiguiente || terminaAlDiaSiguiente(rol.startAt, horario.fin)} />
        )}
      </label>
    </div>
  );
}
