"use client";

import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { MinusIcon, PlusIcon } from "@/components/icons";
import estilos from "./piezas.module.css";

/**
 * Un − o un + biselado en gris, que se hunde al tocarlo: una cantidad, una hora, los
 * años de oficio. `aria-label` obligatorio («Sumar un mozo»). En el tope va
 * `aria-disabled` y no `disabled`, así el foco no se pierde.
 */
export default function BotonPaso({
  signo,
  className,
  ...resto
}: {
  signo: "menos" | "mas";
  "aria-label": string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type">) {
  const Icono = signo === "menos" ? MinusIcon : PlusIcon;
  return (
    <button type="button" className={cn(estilos.paso, className)} {...resto}>
      <span className={estilos.circulo} aria-hidden="true">
        <Icono size={17} strokeWidth={2.8} />
      </span>
    </button>
  );
}
