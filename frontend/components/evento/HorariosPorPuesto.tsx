"use client";

import { CuandoCorto } from "@/components/turno/CuandoEs";
import { CuadroOficio } from "@/components/ui";
import { armarCuando, partesDe } from "@/lib/cuando";
import { avisoDelPuesto, igualAlEvento, type RolEvento } from "@/lib/evento";
import { SKILL_LABELS } from "@/lib/types";
import { resolverHorario } from "@/lib/turno-horario";
import { cn } from "@/lib/cn";
import estilos from "./evento.module.css";

/**
 * Debajo del horario del evento: un renglón por puesto y, para el que entra a
 * otra hora, sus horas (arrancan con las del evento).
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
    <ul aria-label="Horario de cada puesto" className={cn(estilos.tarjeta, "divide-y divide-line px-3")}>
      {lineas.map((rol) => {
        const grupo = roles.slice(0, roles.indexOf(rol) + 1).filter((r) => r.position === rol.position).length;
        const deGrupo = grupo > 1 ? `, grupo ${grupo}` : "";
        const nombre = `${SKILL_LABELS[rol.position]}${grupo > 1 ? ` · grupo ${grupo}` : ""}`;
        const para = `${SKILL_LABELS[rol.position]}${deGrupo}`;
        const aviso = rol.propio ? avisoDelPuesto(rol.startAt, rol.endAt, inicioDelEvento, finDelEvento) : null;
        return (
          <li key={rol.key} id={`horario-${rol.key}`} data-testid="horario-puesto" className="py-0.5">
            <div className="flex flex-wrap items-center gap-x-2">
              <CuadroOficio position={rol.position} size="xs" />
              <span className="min-w-[min(7rem,100%)] flex-1 text-[0.8125rem] text-ink">
                <b>
                  {nombre} ({rol.count})
                </b>{" "}
                · {rol.propio ? "horario propio" : "mismo horario"}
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
                className="ml-auto min-h-11 max-w-[8rem] text-right text-xs font-bold leading-tight text-ink underline underline-offset-4"
              >
                {rol.propio ? "Usar el del evento" : "Otro horario"}
              </button>
            </div>
            {rol.propio && (
              <HorarioPropio
                rol={rol}
                nombre={para}
                diaDelEvento={inicioDelEvento.slice(0, 10)}
                onCambiar={(cambio) => {
                  const { startAt, endAt } = { ...rol, ...cambio };
                  const sigueAlEvento = igualAlEvento(startAt, endAt, inicioDelEvento, finDelEvento);
                  onCambiar(rol.key, { ...cambio, sigueAlEvento });
                }}
              />
            )}
            {aviso && (
              <p data-testid="otro-dia" className="mb-2 rounded-[10px] bg-warning-tint px-2.5 py-1.5 text-sm font-bold text-warning-text">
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
  diaDelEvento,
  onCambiar,
}: {
  rol: RolEvento;
  nombre: string;
  diaDelEvento: string;
  onCambiar: (cambio: Partial<RolEvento>) => void;
}) {
  const horario = resolverHorario(rol.startAt, rol.endAt);
  const partes = partesDe(rol.startAt, rol.endAt);
  return (
    <div role="group" aria-label={`Horario de ${nombre}`} className="pb-2" data-testid="horario-propio">
      <CuandoCorto
        id={`horario-${rol.key}`}
        nombre={nombre}
        valor={{ ...partes, dia: partes.dia || diaDelEvento }}
        onCambiar={(valor) => {
          const { inicio, fin } = armarCuando(valor);
          onCambiar({ startAt: inicio, endAt: fin });
        }}
      />
      {[horario.errorInicio, horario.errorFin].filter(Boolean).map((error) => (
        <p key={error} role="alert" className="mt-1 text-sm font-semibold text-danger-text">
          {error}
        </p>
      ))}
    </div>
  );
}
