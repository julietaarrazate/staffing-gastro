"use client";

import type { ReactNode } from "react";
import { FilaQueSeAbre } from "@/components/ui";
import { formatPayCompact } from "@/lib/pay";
import { diaCortoArgentina } from "@/lib/semana";
import { rotuloDeEstado } from "@/lib/llegada-avisada";
import { SKILL_LABELS, type Shift } from "@/lib/types";

/**
 * Los cancelados y los que quedaron sin cubrir de la semana, en un renglón
 * «Cancelados N» al final de la lista, cerrado (2027-01-01). Abierto, un
 * renglón gris por turno; tocar uno muestra su tarjeta de siempre, con sus
 * acciones. Sin turnos no dibuja nada.
 */
export default function CanceladosPanel({
  turnos,
  abierto,
  onAbierto,
  turnoAbierto,
  onTurno,
  tarjeta,
}: {
  turnos: Shift[];
  abierto: boolean;
  onAbierto: (abierto: boolean) => void;
  /** El turno cuya tarjeta está a la vista. */
  turnoAbierto: string | null;
  onTurno: (id: string | null) => void;
  tarjeta: (shift: Shift) => ReactNode;
}) {
  if (turnos.length === 0) return null;
  return (
    <section data-testid="panel-cancelados" data-family="cancelado" className="mt-6 min-w-0 scroll-mt-4">
      <FilaQueSeAbre
        abierta={abierto}
        onCambiar={onAbierto}
        como="h2"
        claseBoton="turno-fila flex-wrap justify-between px-4 py-2.5 lg:border lg:border-line"
        cabecera={
          <span className="titulo-seccion min-w-0 [overflow-wrap:anywhere]">
            Cancelados
            <span className="ml-1.5 text-sm font-semibold text-ink-soft">{turnos.length}</span>
          </span>
        }
      >
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
        <ul role="list" className="flex flex-col gap-2 pt-2">
          {turnos.map((s) => {
            const dia = diaCortoArgentina(s.start_at);
            const abiertaEsta = turnoAbierto === s.id;
            return (
              <li
                key={s.id}
                data-testid="cancelado-renglon"
                data-shift-id={abiertaEsta ? undefined : s.id}
                className="min-w-0"
              >
                <FilaQueSeAbre
                  abierta={abiertaEsta}
                  onCambiar={(v) => onTurno(v ? s.id : null)}
                  flecha="no"
                  claseBoton="turno-fila turno-apagado flex-wrap gap-x-3 gap-y-0.5 px-4 py-2.5 lg:border lg:border-line"
                  claseCuerpo="pt-2"
                  cabecera={
                    <>
                      <span className="shrink-0 text-sm font-bold text-ink">
                        {dia.corto} {dia.numero}
                      </span>
                      <span className="min-w-0 flex-1 text-sm font-bold text-ink [overflow-wrap:anywhere]">
                        {SKILL_LABELS[s.position]}
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-ink-soft">{rotuloDeEstado(s, "comercio")}</span>
                      <span className="shrink-0 text-sm font-extrabold text-ink">{formatPayCompact(s)}</span>
                    </>
                  }
                >
                  {tarjeta(s)}
                </FilaQueSeAbre>
              </li>
            );
          })}
        </ul>
      </FilaQueSeAbre>
    </section>
  );
}
