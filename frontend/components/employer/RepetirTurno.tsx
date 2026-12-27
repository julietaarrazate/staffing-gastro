"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRightIcon, RepeatIcon } from "@/components/icons";
import { hayBorradorTurno } from "@/lib/borrador-turno";
import { formatShiftWhen } from "@/lib/datetime";
import { SKILL_LABELS, type Shift } from "@/lib/types";

/** Publicar de nuevo un turno: el asistente se abre con sus datos y la fecha corrida. */
export function hrefRepetir(shift: Shift): string {
  return `/shifts/new?duplicate=${shift.id}`;
}

// El borrador vive en la pestaña y sólo lo cambia `/shifts/new`: desde el Panel
// no hay nada que escuchar, se lee en cada pintada.
const sinAvisos = () => () => {};

/**
 * Si quedó un turno a medio cargar. «Repetir» abre el asistente con otros datos
 * y lo borra, así que en ese caso se ofrece seguir con ése (2026-12-27). En el
 * servidor no hay `sessionStorage`: es `false`.
 */
export function useHayBorradorTurno(owner: string | null): boolean {
  return useSyncExternalStore(
    sinAvisos,
    () => hayBorradorTurno(owner),
    () => false
  );
}

/**
 * «Repetir» el último turno, debajo de «Nada en esta semana» en el Panel del
 * comercio (Julieta, 2026-12-27): la semana vacía deja de ser un callejón y
 * ofrece lo que casi siempre sigue, pedir lo mismo que la última vez.
 */
export default function RepetirTurno({ shift, borrador }: { shift: Shift; borrador: boolean }) {
  if (borrador) {
    return (
      <div className="turno-fila repetir-turno" data-testid="panel-repetir">
        <div className="min-w-0 flex-1 text-left">
          <p className="text-fila font-bold text-ink [overflow-wrap:anywhere]">Dejaste un turno a medio cargar</p>
        </div>
        <Link href="/shifts/new" className="boton-panel shrink-0" aria-label="Seguir con el turno a medio cargar">
          <ArrowRightIcon size={18} aria-hidden className="tono-tomate shrink-0" />
          Seguir
        </Link>
      </div>
    );
  }
  return (
    <div className="turno-fila repetir-turno" data-testid="panel-repetir">
      <div className="min-w-0 flex-1 text-left">
        <p className="text-fila font-bold text-ink [overflow-wrap:anywhere]">{SKILL_LABELS[shift.position]}, como el último</p>
        <p className="text-caption text-ink-soft">{formatShiftWhen(shift.start_at, shift.end_at)}</p>
      </div>
      <Link href={hrefRepetir(shift)} className="boton-panel shrink-0" aria-label={`Repetir el último turno: ${SKILL_LABELS[shift.position]}`}>
        <RepeatIcon size={18} aria-hidden className="tono-tomate shrink-0" />
        Repetir
      </Link>
    </div>
  );
}
