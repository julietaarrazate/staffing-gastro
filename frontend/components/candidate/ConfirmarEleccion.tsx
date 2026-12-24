"use client";

import { Button, Modal } from "@/components/ui";
import { confirmarEleccion } from "@/lib/applicants";
import { firstNameOf } from "@/lib/shift-next-step";

/** La persona sobre la que se pregunta «¿Elegís a Ana?». */
export interface PersonaPorElegir {
  id: string;
  nombre: string;
  foto: string | null;
  /** Se ofreció para ya (carril urgente): el turno queda confirmado al
   *  aceptarla. `null`: no se sabe, porque los postulantes no cargaron. */
  puedeIrYa: boolean | null;
}

/**
 * «¿Elegís a Ana?»: la pregunta antes de asignar (ADR-0053). Dice cuánto tiene
 * la persona para contestar y qué pasa si no contesta. Los textos son de
 * `confirmarEleccion`; qué se hace al decir que sí, de Candidatos.
 */
export default function ConfirmarEleccion({
  persona,
  startAt,
  bloqueado,
  onVolver,
  onElegir,
}: {
  /** `null`: cerrado. */
  persona: PersonaPorElegir | null;
  startAt: string | null;
  /** El instante de la guarda (`useTapGuard`): el segundo toque de un doble
   *  toque no elige a nadie ni cierra la pregunta. */
  bloqueado: boolean;
  onVolver: () => void;
  onElegir: (persona: PersonaPorElegir) => void;
}) {
  const copy =
    persona && startAt
      ? confirmarEleccion({
          nombre: firstNameOf(persona.nombre) ?? persona.nombre,
          puedeIrYa: persona.puedeIrYa,
          startAt,
        })
      : null;
  return (
    <Modal
      open={copy !== null}
      onClose={() => {
        if (!bloqueado) onVolver();
      }}
      title={copy?.titulo}
    >
      <p className="text-sm text-ink-soft">{copy?.cuerpo}</p>
      {/* Con un nombre largo o la letra grande, los botones van uno debajo del otro. */}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="surface" size="sm" onClick={onVolver}>
          Volver
        </Button>
        <Button size="sm" disabled={bloqueado} onClick={() => persona && onElegir(persona)}>
          {copy?.si}
        </Button>
      </div>
    </Modal>
  );
}
