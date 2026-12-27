import { CheckIcon } from "@/components/icons";
import { CuadroOficio } from "@/components/ui/Cuadro";
import { cn } from "@/lib/cn";
import { tonoOficio } from "@/lib/skill-style";
import { SKILL_LABELS, WORKER_SKILLS, type WorkerSkill } from "@/lib/types";
import estilos from "./SelectorPuestos.module.css";

/**
 * Los puestos que la persona sabe hacer, para tocar: el mismo selector en la
 * bienvenida y en «Editar perfil». Se tocan, así que llevan la esquina de
 * botón; el elegido se distingue además por el tilde.
 */
export default function SelectorPuestos({
  elegidos,
  onAlternar,
  etiqueta,
  conOficio = false,
}: {
  elegidos: readonly WorkerSkill[];
  onAlternar: (puesto: WorkerSkill) => void;
  /** Nombre del grupo para los lectores de pantalla. */
  etiqueta: string;
  /** Teclas con el cuadradito del oficio; la elegida, en su tono («Editar perfil»). */
  conOficio?: boolean;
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
            className={
              conOficio
                ? // El mozo va en tinta: negro de día y blanco de noche.
                  cn(estilos.tecla, elegido && cn(estilos.elegida, puesto === "mozo" ? "bg-ink text-card" : tonoOficio(puesto)))
                : `chip-suave chip-filtro chip-puesto${elegido ? " chip-elegido" : ""}`
            }
          >
            {elegido ? (
              <CheckIcon size={conOficio ? 17 : 15} strokeWidth={conOficio ? 3.4 : undefined} />
            ) : (
              conOficio && <CuadroOficio position={puesto} size="xs" />
            )}
            {SKILL_LABELS[puesto]}
          </button>
        );
      })}
    </div>
  );
}
