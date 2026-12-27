"use client";

import { BotonPaso, CuadroOficio, PesosInput } from "@/components/ui";
import { unaPersona, type RolEvento } from "@/lib/evento";
import { formatearPesos } from "@/lib/pesos";
import { SKILL_LABELS } from "@/lib/types";
import { cn } from "@/lib/cn";
import estilos from "./evento.module.css";

/**
 * Un puesto del pedido: la cantidad con − y + y el pago por persona como una
 * cifra que se toca. Su horario propio, si lo tiene, se carga en «Cuándo y
 * dónde».
 */
export default function RenglonPuesto({
  rol,
  grupo,
  lleno,
  puedeOtroGrupo,
  onCambiar,
  onSumar,
  onRestar,
  onOtroGrupo,
}: {
  rol: RolEvento;
  /** 1 si es el único o el primero de su puesto; 2, 3… los siguientes. */
  grupo: number;
  /** El evento llegó al tope de personas. */
  lleno: boolean;
  puedeOtroGrupo: boolean;
  onCambiar: (cambio: Partial<RolEvento>) => void;
  onSumar: () => void;
  onRestar: () => void;
  onOtroGrupo: () => void;
}) {
  const nombre = SKILL_LABELS[rol.position];
  const deGrupo = grupo > 1 ? `, grupo ${grupo}` : "";
  return (
    <li id={`rol-${rol.key}`} data-testid="renglon-puesto" className={cn(estilos.tarjeta, "flex flex-wrap items-center gap-x-2 px-2.5 py-1.5")}>
      <CuadroOficio position={rol.position} size="md" />
      <div className="min-w-[min(7rem,100%)] flex-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <p className="break-words text-[0.9rem] font-extrabold leading-tight text-ink">
            {nombre}
            {grupo > 1 && <span className="font-medium text-ink-soft"> · grupo {grupo}</span>}
          </p>
          {puedeOtroGrupo && (
            <button
              type="button"
              onClick={onOtroGrupo}
              aria-label={`Otro grupo de ${nombre}`}
              className="-my-3 flex min-h-11 items-center text-[0.7rem] font-bold text-ink-soft"
            >
              + Otro grupo
            </button>
          )}
        </div>
        <label className="flex min-h-11 flex-wrap items-center gap-x-1 text-ink">
          <span aria-hidden="true" className={estilos.pago}>
            $
          </span>
          {/* El campo mide lo que mide su cifra: la copia invisible le da el ancho. */}
          <span className="inline-grid min-h-11 max-w-full items-center">
            <span aria-hidden="true" className={cn(estilos.pago, "invisible col-start-1 row-start-1 min-w-[4ch] whitespace-pre")}>
              {formatearPesos(rol.payAmount) || "15.000"}
            </span>
            <PesosInput
              aria-label={`Pago por persona, ${nombre}${deGrupo}`}
              placeholder="15.000"
              value={rol.payAmount}
              onChange={(monto) => onCambiar({ payAmount: monto })}
              className={cn(
                estilos.pago,
                estilos.editable,
                "col-start-1 row-start-1 h-8 w-0 min-w-full self-center text-ink placeholder:font-semibold placeholder:text-ink-soft"
              )}
            />
          </span>
          <span className="text-[0.7rem] font-semibold text-ink-soft">c/u</span>
        </label>
      </div>
      <div className="ml-auto flex items-center">
        <BotonPaso signo="menos" onClick={onRestar} aria-label={`Sacar ${unaPersona(rol.position)}${deGrupo}`} />
        <span data-testid="cantidad" className="min-w-7 text-center text-[1.6rem] font-black tabular-nums text-ink">
          {rol.count}
        </span>
        <BotonPaso
          signo="mas"
          onClick={onSumar}
          aria-disabled={lleno || undefined}
          aria-label={`Sumar ${unaPersona(rol.position)}${deGrupo}`}
        />
      </div>
    </li>
  );
}
