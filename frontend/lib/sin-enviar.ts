"use client";

import { useEffect } from "react";

/**
 * Lo que la persona escribió y todavía no mandó ni guardó. Cada pantalla con
 * un campo así lo declara con `useAlgoSinEnviar`, y quien está por sacarla de
 * esa pantalla sin que ella lo haya pedido ahí mismo (un aviso del teléfono
 * que se toca con la app abierta) pregunta antes con `hayAlgoSinEnviar`.
 *
 * No frena la navegación de adentro de la app: tocar un enlace es una decisión
 * de quien lo toca.
 */
const abiertos = new Set<symbol>();

export function hayAlgoSinEnviar(): boolean {
  return abiertos.size > 0;
}

/** La pantalla tiene algo escrito que se perdería al salir de ella. */
export function useAlgoSinEnviar(hay: boolean): void {
  useEffect(() => {
    if (!hay) return;
    const marca = Symbol("sin enviar");
    abiertos.add(marca);
    return () => {
      abiertos.delete(marca);
    };
  }, [hay]);
}
