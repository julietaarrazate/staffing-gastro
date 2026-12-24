"use client";

import { Button, Modal } from "@/components/ui";

/**
 * «Elegir a otra persona» (ADR-0053): el comercio no espera más a quien eligió
 * y todavía no confirmó. Pregunta antes, porque a la persona se le avisa que el
 * turno ya no es suyo. La usan el panel y Candidatos.
 */
export default function DejarDeEsperar({
  open,
  nombre,
  bloqueado,
  onVolver,
  onConfirmar,
}: {
  open: boolean;
  /** El nombre de pila de quien no confirmó; `null` si no se sabe. */
  nombre: string | null;
  /** El instante de la guarda (`useTapGuard`) o un pedido en curso. */
  bloqueado: boolean;
  onVolver: () => void;
  onConfirmar: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={() => {
        if (!bloqueado) onVolver();
      }}
      title={nombre ? `¿Dejar de esperar a ${nombre}?` : "¿Dejar de esperar a esta persona?"}
    >
      <p className="text-sm text-ink-soft">
        Todavía no confirmó. Le avisamos que el turno ya no es suyo, sin que le afecte la reputación, y quienes se
        habían postulado vuelven a la lista para que elijas.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="surface" size="sm" onClick={onVolver}>
          Volver
        </Button>
        <Button size="sm" disabled={bloqueado} onClick={onConfirmar}>
          Sí, elegir a otra persona
        </Button>
      </div>
    </Modal>
  );
}
