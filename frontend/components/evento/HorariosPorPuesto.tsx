"use client";

import ShiftDayHint from "@/components/ShiftDayHint";
import { avisoDelPuesto, igualAlEvento, type RolEvento } from "@/lib/evento";
import { SKILL_LABELS } from "@/lib/types";
import { finConDiaResuelto, resolverHorario, terminaAlDiaSiguiente } from "@/lib/turno-horario";

/**
 * Debajo del horario del evento: una línea por renglón de puesto y, para el que
 * entra a otra hora, sus dos campos (cargados con el horario del evento).
 */
export default function HorariosPorPuesto({
  roles,
  inicioDelEvento,
  finDelEvento,
  onCambiar,
}: {
  roles: RolEvento[];
  inicioDelEvento: string;
  finDelEvento: string;
  onCambiar: (key: string, cambio: Partial<RolEvento>) => void;
}) {
  const evento = resolverHorario(inicioDelEvento, finDelEvento);
  // Sin un horario válido del evento no hay qué copiar: sólo quedan los que ya
  // tienen uno propio (los trae el asistente).
  const lineas = roles.filter((r) => evento.valido || r.propio);
  if (lineas.length === 0) return null;
  return (
    <ul aria-label="Horario de cada puesto" className="divide-y divide-line">
      {lineas.map((rol) => {
        const grupo = roles.slice(0, roles.indexOf(rol) + 1).filter((r) => r.position === rol.position).length;
        const deGrupo = grupo > 1 ? `, grupo ${grupo}` : "";
        const nombre = `${SKILL_LABELS[rol.position]}${grupo > 1 ? ` · grupo ${grupo}` : ""}`;
        const para = `${SKILL_LABELS[rol.position]}${deGrupo}`;
        const aviso = rol.propio ? avisoDelPuesto(rol.startAt, rol.endAt, inicioDelEvento, finDelEvento) : null;
        return (
          <li key={rol.key} id={`horario-${rol.key}`} data-testid="horario-puesto" className="py-1">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-sm font-semibold text-ink">
                {nombre} ({rol.count}) · {rol.propio ? "horario propio" : "mismo horario"}
              </span>
              <button
                type="button"
                onClick={() =>
                  onCambiar(
                    rol.key,
                    rol.propio
                      ? { propio: false, startAt: "", endAt: "", sigueAlEvento: false }
                      : { propio: true, startAt: inicioDelEvento, endAt: evento.fin, sigueAlEvento: true }
                  )
                }
                aria-label={rol.propio ? `Usar el horario del evento para ${para}` : `Otro horario para ${para}`}
                className="min-h-11 shrink-0 text-sm font-semibold text-primary-text underline"
              >
                {rol.propio ? "Usar el del evento" : "Otro horario"}
              </button>
            </div>
            {rol.propio && (
              <HorarioPropio
                rol={rol}
                nombre={para}
                onCambiar={(cambio) => {
                  const { startAt, endAt } = { ...rol, ...cambio };
                  const sigueAlEvento = igualAlEvento(startAt, endAt, inicioDelEvento, finDelEvento);
                  onCambiar(rol.key, { ...cambio, sigueAlEvento });
                }}
              />
            )}
            {aviso && (
              <p data-testid="otro-dia" className="mt-1 pb-1 text-sm font-bold text-warning-text">
                {aviso}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Horario propio de un puesto: mismas reglas que el del evento (inicio no
 *  pasado, 1 a 16 horas, «de 21 a 02» termina al día siguiente). */
function HorarioPropio({
  rol,
  nombre,
  onCambiar,
}: {
  rol: RolEvento;
  nombre: string;
  onCambiar: (cambio: Partial<RolEvento>) => void;
}) {
  const horario = resolverHorario(rol.startAt, rol.endAt);
  return (
    <div
      role="group"
      aria-label={`Horario de ${nombre}`}
      className="mt-1 flex flex-col gap-3 pb-1 lg:flex-row"
      data-testid="horario-propio"
    >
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
