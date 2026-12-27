import Link from "next/link";
import { RepeatIcon } from "@/components/icons";
import { formatShiftWhen } from "@/lib/datetime";
import { SKILL_LABELS, type Shift } from "@/lib/types";

/** Publicar de nuevo un turno: el asistente se abre con sus datos y la fecha corrida. */
export function hrefRepetir(shift: Shift): string {
  return `/shifts/new?duplicate=${shift.id}`;
}

/**
 * «Repetir» el último turno, debajo de «Nada en esta semana» en el Panel del
 * comercio (Julieta, 2026-12-27): la semana vacía deja de ser un callejón y
 * ofrece lo que casi siempre sigue, pedir lo mismo que la última vez.
 */
export default function RepetirTurno({ shift }: { shift: Shift }) {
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
