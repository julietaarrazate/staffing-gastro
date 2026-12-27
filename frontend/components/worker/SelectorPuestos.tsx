import { CheckIcon } from "@/components/icons";
import { SKILL_LABELS, WORKER_SKILLS, type WorkerSkill } from "@/lib/types";

/**
 * Los puestos que la persona sabe hacer, para tocar: el mismo selector en la
 * bienvenida y en «Editar perfil». Se tocan, así que llevan la esquina de
 * botón; el elegido se distingue además por el tilde.
 */
export default function SelectorPuestos({
  elegidos,
  onAlternar,
  etiqueta,
}: {
  elegidos: readonly WorkerSkill[];
  onAlternar: (puesto: WorkerSkill) => void;
  /** Nombre del grupo para los lectores de pantalla. */
  etiqueta: string;
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex flex-wrap gap-2">
      {WORKER_SKILLS.map((puesto) => {
        const elegido = elegidos.includes(puesto);
        return (
          <button
            key={puesto}
            type="button"
            aria-pressed={elegido}
            onClick={() => onAlternar(puesto)}
            className={`chip-suave chip-filtro chip-puesto${elegido ? " chip-elegido" : ""}`}
          >
            {elegido && <CheckIcon size={15} />}
            {SKILL_LABELS[puesto]}
          </button>
        );
      })}
    </div>
  );
}
