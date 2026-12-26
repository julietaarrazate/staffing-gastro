"use client";

import { useState } from "react";
import { PUESTOS_A_LA_VISTA, quedaLugar, type RolEvento } from "@/lib/evento";
import { SKILL_LABELS, WORKER_SKILLS, type WorkerSkill } from "@/lib/types";
import { cn } from "@/lib/cn";

/**
 * Los puestos del evento, para tocar: cada toque suma una persona. A la vista
 * los más pedidos y los que ya se sumaron; el resto, con «Ver todos».
 */
export default function ElegirPuestos({
  roles,
  onTocar,
}: {
  roles: RolEvento[];
  onTocar: (position: WorkerSkill) => void;
}) {
  const [todos, setTodos] = useState(false);
  const sumados = (skill: WorkerSkill) =>
    roles.reduce((suma, r) => (r.position === skill ? suma + r.count : suma), 0);
  const aLaVista = todos
    ? WORKER_SKILLS
    : WORKER_SKILLS.filter((s) => PUESTOS_A_LA_VISTA.includes(s) || sumados(s) > 0).sort(
        // Los de siempre en su orden, así no se mueven al tocarlos.
        (a, b) => posicion(a) - posicion(b)
      );
  const lleno = !quedaLugar(roles);
  return (
    <div role="group" aria-label="Tocá un puesto para sumarlo">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5 lg:gap-3">
        {aLaVista.map((skill) => {
          const cuantos = sumados(skill);
          return (
            <button
              key={skill}
              id={`chip-${skill}`}
              type="button"
              // `aria-disabled` y no `disabled`: el foco no se pierde al llegar al tope.
              aria-disabled={lleno || undefined}
              data-sumado={cuantos > 0 || undefined}
              onClick={() => onTocar(skill)}
              className={cn(
                "tecla inline-flex min-h-12 items-center justify-center gap-1.5 px-2 py-2 text-center text-sm font-semibold leading-tight text-ink aria-disabled:opacity-55",
                cuantos > 0 && "[background:var(--color-ink)]! font-bold text-card!"
              )}
            >
              {SKILL_LABELS[skill]}
              {cuantos > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-card px-1 text-xs font-bold text-ink"
                  >
                    {cuantos}
                  </span>
                  <span className="sr-only">, {cuantos} en el evento</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      <button
        id="ver-todos-los-puestos"
        type="button"
        aria-expanded={todos}
        onClick={() => setTodos((v) => !v)}
        className="mx-auto mt-1 flex min-h-11 items-center px-2 text-sm font-semibold text-primary-text underline"
      >
        {todos ? "Ver menos puestos" : "Ver todos los puestos"}
      </button>
    </div>
  );
}

function posicion(skill: WorkerSkill): number {
  const i = PUESTOS_A_LA_VISTA.indexOf(skill);
  return i < 0 ? PUESTOS_A_LA_VISTA.length + WORKER_SKILLS.indexOf(skill) : i;
}
