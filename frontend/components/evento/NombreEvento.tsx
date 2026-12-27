"use client";

import { useEffect, useId, useRef } from "react";
import { BloqueNegro } from "@/components/ui";
import { PencilIcon } from "@/components/icons";
import { LIMITES } from "@/lib/limites";
import estilos from "./evento.module.css";

/** El bloque negro del último paso: el nombre escrito en tiza, que se edita ahí
 *  mismo, y abajo lo que se le pase (el total). */
export default function NombreEvento({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  children?: React.ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Crece con lo escrito: un nombre largo se ve entero.
  useEffect(() => {
    const campo = ref.current;
    if (!campo) return;
    const ajustar = () => {
      campo.style.height = "auto";
      campo.style.height = `${campo.scrollHeight}px`;
    };
    ajustar();
    // La letra de tiza puede llegar después y medir distinto.
    void document.fonts?.ready.then(ajustar);
    window.addEventListener("resize", ajustar);
    return () => window.removeEventListener("resize", ajustar);
  }, [value]);
  return (
    <BloqueNegro
      className={estilos.conNombre}
      titulo={
        <>
          <label htmlFor={id} className="sr-only">
            Nombre del evento
          </label>
          <textarea
            id={id}
            ref={ref}
            rows={1}
            value={value}
            maxLength={LIMITES.nombreEvento}
            placeholder="Ponele nombre"
            enterKeyHint="done"
            onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className={estilos.nombre}
          />
        </>
      }
      accion={
        // Para el dedo y el mouse; con teclado se llega al campo directo.
        <span
          aria-hidden="true"
          onClick={() => ref.current?.focus()}
          className="grid h-[44px] w-[44px] shrink-0 cursor-pointer place-items-center self-start text-white/75"
        >
          <PencilIcon size={20} />
        </span>
      }
    >
      {children}
    </BloqueNegro>
  );
}
