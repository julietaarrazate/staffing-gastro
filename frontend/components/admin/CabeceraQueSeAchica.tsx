"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useEsCelular } from "@/lib/use-es-compu";
import estilos from "./cabecera.module.css";

/** Una cifra del bloque. `null` = todavía no se sabe: nunca un cero. */
export type CifraDelBloque = { valor: ReactNode | null; rotulo: string };

/**
 * En el celular, cuando el bloque negro termina de irse para arriba, queda una
 * tira finita pegada a la barra: el nombre y el dato, nada más. Al subir vuelve
 * el bloque entero. Es dibujo (`aria-hidden`): lo que dice ya está en el bloque.
 */
export default function CabeceraQueSeAchica({
  titulo,
  cifras,
  children,
}: {
  titulo: string;
  cifras: CifraDelBloque[];
  children: ReactNode;
}) {
  const celular = useEsCelular();
  const bloque = useRef<HTMLDivElement>(null);
  const tira = useRef<HTMLDivElement>(null);
  const [chica, setChica] = useState(false);

  useEffect(() => {
    if (!celular || !bloque.current || !tira.current || typeof IntersectionObserver === "undefined") return;
    // La tira tapa justo lo último del bloque: negro sobre negro, no se ve el cambio.
    const { top, height } = getComputedStyle(tira.current);
    const borde = Math.round((parseFloat(top) || 0) + (parseFloat(height) || 0));
    const mira = new IntersectionObserver(
      ([e]) => setChica(!e.isIntersecting && e.boundingClientRect.bottom <= borde),
      { rootMargin: `-${borde}px 0px 0px 0px` },
    );
    mira.observe(bloque.current);
    return () => {
      mira.disconnect();
      setChica(false);
    };
  }, [celular]);

  return (
    <div ref={bloque}>
      {children}
      {celular && (
        <div ref={tira} aria-hidden="true" data-testid="cabecera-chica" data-vista={chica} className={estilos.tira}>
          <span className={estilos.nombre}>{titulo}</span>
          <span className={estilos.datos}>
            {cifras
              .filter((c) => c.valor !== null)
              .slice(0, 2)
              .map((c) => (
                <span key={c.rotulo}>
                  <b>{c.valor}</b> {c.rotulo.toLowerCase()}
                </span>
              ))}
          </span>
        </div>
      )}
    </div>
  );
}
