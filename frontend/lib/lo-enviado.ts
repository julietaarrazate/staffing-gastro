"use client";

import { useMemo, useRef } from "react";

/**
 * Lo que queda en el campo después de enviar. Mientras el mensaje viaja la
 * persona puede seguir escribiendo: se quita sólo lo que salió, si el campo
 * todavía empieza con eso. Si lo cambió por el medio no se toca nada: es
 * preferible que vea de más a que pierda lo que escribió.
 *
 * `enviado` es el texto del campo al momento de enviar, sin recortar: lo que
 * viaja puede ir recortado, pero el campo no.
 *
 * Que el campo empiece con lo enviado no alcanza para saber que es lo mismo:
 * quien mandó «No», borró y escribió «Nos vemos a las 8» también empieza así.
 * Por eso las pantallas la usan junto con `useLoEnviado`.
 */
export function sinLoEnviado(actual: string, enviado: string): string {
  if (!actual.startsWith(enviado)) return actual;
  const resto = actual.slice(enviado.length);
  // Lo que sigue tiene que estar separado de lo enviado por un espacio o un
  // salto: «No» + «s vemos a las 8» es un mensaje nuevo pegado de una sola
  // vez («Nos vemos a las 8»), no la continuación de «No».
  const separado = resto === "" || /^\s/.test(resto) || /\s$/.test(enviado);
  return separado ? resto.replace(/^\s+/, "") : actual;
}

/**
 * Sigue el campo mientras un envío viaja: si en algún momento dejó de empezar
 * con lo que salió (la persona borró o cambió ese texto), lo que haya después
 * es otro mensaje y no se le quita nada.
 */
export function useLoEnviado() {
  const enViaje = useRef<string | null>(null);
  const intacto = useRef(true);
  return useMemo(
    () => ({
      /** Sale un envío con este texto en el campo. */
      sale(enviado: string) {
        enViaje.current = enviado;
        intacto.current = true;
      },
      /** El campo cambió (cada tecla). */
      cambia(valor: string) {
        if (enViaje.current !== null && !valor.startsWith(enViaje.current)) intacto.current = false;
      },
      /** El envío terminó: ¿lo que salió nunca dejó de estar al principio del campo? */
      sigueAlPrincipio(): boolean {
        const sigue = enViaje.current !== null && intacto.current;
        enViaje.current = null;
        return sigue;
      },
    }),
    []
  );
}
