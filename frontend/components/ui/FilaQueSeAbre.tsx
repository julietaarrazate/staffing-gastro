"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ChevronDownIcon } from "@/components/icons";
import estilos from "./fila-que-se-abre.module.css";

/**
 * La «fila que se abre»: un renglón que se toca y despliega lo suyo debajo
 * (250 ms, sin rebote; con «reducir movimiento» abre sin animación). Lo de
 * adentro se monta la primera vez que se abre y queda montado; cerrado no se
 * ve ni se puede enfocar.
 */
export default function FilaQueSeAbre({
  abierta,
  onCambiar,
  cabecera,
  children,
  como: Titulo = "div",
  flecha = "redonda",
  claseBoton,
  claseCuerpo,
}: {
  abierta: boolean;
  onCambiar: (abierta: boolean) => void;
  /** Lo que se ve siempre, dentro del botón: sólo contenido de frase. */
  cabecera: ReactNode;
  children: ReactNode;
  /** El botón envuelto en un encabezado, si la fila titula un grupo. */
  como?: "div" | "h2" | "h3";
  /** `redonda`: en un círculo; `chica`: suelta; `no`: sin flecha. */
  flecha?: "redonda" | "chica" | "no";
  claseBoton?: string;
  claseCuerpo?: string;
}) {
  const id = useId();
  const [montada, setMontada] = useState(abierta);
  if (abierta && !montada) setMontada(true);
  return (
    <>
      <Titulo className={estilos.titulo}>
        <button
          type="button"
          aria-expanded={abierta}
          aria-controls={montada ? id : undefined}
          onClick={() => onCambiar(!abierta)}
          className={cn(estilos.boton, claseBoton)}
        >
          {cabecera}
          {flecha !== "no" && (
            <span aria-hidden className={cn(estilos.flecha, flecha === "redonda" && estilos.redonda)} data-abierta={abierta || undefined}>
              <ChevronDownIcon size={flecha === "redonda" ? 18 : 16} />
            </span>
          )}
        </button>
      </Titulo>
      {montada && (
        <div id={id} className={estilos.cuerpo} data-abierta={abierta || undefined} inert={!abierta}>
          <div className={estilos.adentro}>
            <div className={claseCuerpo}>{children}</div>
          </div>
        </div>
      )}
    </>
  );
}
