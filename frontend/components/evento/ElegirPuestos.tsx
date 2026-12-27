"use client";

import { useState } from "react";
import { PUESTOS_A_LA_VISTA, quedaLugar, type RolEvento } from "@/lib/evento";
import { SKILL_LABELS, WORKER_SKILLS, type WorkerSkill } from "@/lib/types";
import { SKILL_ACCENT, tonoOficio } from "@/lib/skill-style";
import { CuadroOficio } from "@/components/ui";
import { cn } from "@/lib/cn";
import estilos from "./evento.module.css";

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
      <p aria-hidden="true" className="mb-1.5 px-1 text-[0.7rem] font-extrabold uppercase tracking-widest text-ink-soft">
        Tocá un puesto para sumarlo
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(5.5rem,40vw),1fr))] gap-2 lg:gap-3">
        {aLaVista.map((skill) => {
          const cuantos = sumados(skill);
          const { Icon } = SKILL_ACCENT[skill];
          return (
            <button
              key={skill}
              id={`chip-${skill}`}
              type="button"
              // `aria-disabled` y no `disabled`: el foco no se pierde al llegar al tope.
              aria-disabled={lleno || undefined}
              data-sumado={cuantos > 0 || undefined}
              data-oficio={skill}
              onClick={() => onTocar(skill)}
              className={cn(estilos.ficha, "text-[clamp(0.72rem,3.4vw,0.8125rem)]!", cuantos > 0 && tonoOficio(skill))}
            >
              {cuantos > 0 ? <Icon size={30} aria-hidden /> : <CuadroOficio position={skill} />}
              <span className="max-w-full">{SKILL_LABELS[skill]}</span>
              {cuantos > 0 && (
                <>
                  <span aria-hidden="true" className={estilos.globo}>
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
        aria-label={todos ? "Ver menos puestos" : "Ver todos los puestos"}
        onClick={() => setTodos((v) => !v)}
        className="mx-auto mt-0.5 flex min-h-11 items-center px-3 text-sm font-bold text-ink underline underline-offset-4"
      >
        {todos ? "Ver menos" : "Ver todos"}
      </button>
    </div>
  );
}

function posicion(skill: WorkerSkill): number {
  const i = PUESTOS_A_LA_VISTA.indexOf(skill);
  return i < 0 ? PUESTOS_A_LA_VISTA.length + WORKER_SKILLS.indexOf(skill) : i;
}
