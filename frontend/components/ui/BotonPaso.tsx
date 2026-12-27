"use client";

import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { MinusIcon, PlusIcon } from "@/components/icons";
import estilos from "./piezas.module.css";

/**
 * Un − o un + con relieve, que se hunde al tocarlo: una cantidad, una hora, los
 * años de oficio. `aria-label` obligatorio («Sumar un mozo»). En el tope va
 * `aria-disabled` y no `disabled`, así el foco no se pierde.
 */
export default function BotonPaso({
  signo,
  sobreNegro = false,
  className,
  ...resto
}: {
  signo: "menos" | "mas";
  /** Adentro de un `BloqueNegro`: blanco y más grande. */
  sobreNegro?: boolean;
  "aria-label": string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type">) {
  const Icono = signo === "menos" ? MinusIcon : PlusIcon;
  return (
    <button type="button" className={cn(estilos.paso, sobreNegro && estilos.sobreNegro, className)} {...resto}>
      <span className={estilos.circulo} aria-hidden="true">
        <Icono size={sobreNegro ? 20 : 17} strokeWidth={2.8} />
      </span>
    </button>
  );
}
