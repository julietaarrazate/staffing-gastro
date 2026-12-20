"use client";

import { Modal, Button } from "@/components/ui";
import { SparklesIcon } from "@/components/icons";
import { cn } from "@/lib/cn";

// "Esto es lo que sigue" tras publicar un turno: una pantalla clara de qué
// sigue en el ciclo, con la marca de Oído.
// Reemplaza el cartel de una línea del launch-gate (#88, "Ya estás buscando
// personal..."): esa versión sólo se mostraba UNA vez en la vida de la
// cuenta (localStorage). Esta es más rica (los 4 pasos concretos que
// siguen) y es puramente informativa, no una interrupción molesta — la
// decisión de este PR es mostrarla SIEMPRE que se publica un turno, no sólo
// la primera vez (ver docs/planning/PULIDO_ROADMAP.md / reporte del PR: el criterio
// "una sola vez" tiene sentido para un nudge de producto que puede cansar,
// pero acá cada turno publicado es información nueva y relevante — un
// comercio que publica su turno #12 se beneficia igual de saber qué sigue).
const NEXT_STEPS: { title: string; detail: string; tag?: string }[] = [
  {
    title: "Recibís candidatos",
    tag: "ahora",
    // No afirma que haya gente cerca: puede no haber nadie todavía (auditoría
    // 2026-12-16, P5). Dice lo que Oído hace y dónde se ve el resultado.
    detail: "Les avisamos a quienes trabajan en la zona. Las postulaciones te aparecen en el turno.",
  },
  {
    title: "Elegís al mejor",
    detail: "Comparás reputación y cercanía de cada postulante antes de asignar.",
  },
  {
    title: "Trabaja el turno",
    detail: "El trabajador confirma, llega y marca que llegó y que se fue el día pactado.",
  },
  {
    title: "Se califican",
    detail: "Vos y el trabajador se califican mutuamente al cerrar el turno.",
  },
];

export default function ShiftPublishedNextSteps({
  open,
  onClose,
  onViewShift,
}: {
  open: boolean;
  onClose: () => void;
  onViewShift: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose}>
      <div className="flex flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--suave-campo)] text-primary-text">
          <SparklesIcon size={26} />
        </span>
        <h3 className="mt-3 text-xl font-extrabold tracking-tight text-ink">¡Turno publicado!</h3>
        <p className="mt-1 text-sm text-ink-soft">Ya estamos buscando personal para vos.</p>
      </div>

      <ol className="mt-5 flex flex-col">
        {NEXT_STEPS.map((item, i) => (
          <li key={item.title} className="flex gap-3">
            <div className="flex flex-col items-center">
              {/* El primero, en azul hondo: el único ámbar de la ventana es «Ver mi turno». */}
              <span className="paso-chapa" data-actual={i === 0}>
                {i + 1}
              </span>
              {i < NEXT_STEPS.length - 1 && (
                <span className="my-0.5 w-0.5 flex-1 rounded-full bg-[var(--suave-campo)]" />
              )}
            </div>
            <div className={cn("min-w-0 flex-1 pb-4 pt-0.5 text-left", i === NEXT_STEPS.length - 1 && "pb-1")}>
              <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-ink">
                {item.title}
                {item.tag && (
                  <span className="chip-suave chip-suave-chico">
                    {item.tag}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{item.detail}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-2 flex flex-col gap-2">
        <Button fullWidth onClick={onViewShift}>
          Ver mi turno
        </Button>
        <Button fullWidth variant="ghost" onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </Modal>
  );
}
