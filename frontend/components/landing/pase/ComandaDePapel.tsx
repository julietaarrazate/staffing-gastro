"use client";

import { useEffect, useRef, type RefObject } from "react";
import { crearEscenaDeLaComanda, type EscenaDeLaComanda } from "./escenaDeLaComanda";

/**
 * El papel de la comanda, en la compu: se arruga y se cae como uno de verdad. Es sólo el dibujo, encima de `lugar`; lo
 * que dice está en `Comandera`, que la baja recién cuando hace falta y, si `alFallar`, muestra la suya.
 */
export default function ComandaDePapel({
  lugar,
  puesto,
  sellada,
  alImprimir,
  alFallar,
}: {
  lugar: RefObject<HTMLDivElement | null>;
  /** `null` hasta que se terminó de escribir el primer pedido. */
  puesto: string | null;
  sellada: boolean;
  alImprimir: (si: boolean) => void;
  alFallar: () => void;
}) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const escena = useRef<EscenaDeLaComanda>(null);

  useEffect(() => {
    let suya: EscenaDeLaComanda | null = null;
    try {
      suya = crearEscenaDeLaComanda(lienzo.current!, lugar.current!, { imprime: alImprimir, falla: alFallar });
    } catch {
      // Es un adorno: si algo no anda, la página sigue con la comanda de siempre.
    }
    if (!suya) return alFallar();
    escena.current = suya;
    const { terminar } = suya;
    return terminar;
  }, [lugar, alImprimir, alFallar]);

  useEffect(() => {
    escena.current?.mostrar({ puesto, sellada });
  }, [puesto, sellada]);

  return <canvas ref={lienzo} aria-hidden className="pase-comanda-lienzo" />;
}
