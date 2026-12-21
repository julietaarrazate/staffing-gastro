"use client";

import { useEffect, useRef } from "react";

/** El problema, contado como una escena: dos oraciones del lado del local y una que da vuelta hacia quien trabaja. */
const ESCENA = [
  "Son las seis de la tarde y se cayó el mozo de la noche.",
  "Llamás a los de siempre, escribís en tres grupos y nadie contesta.",
  "A cuatro cuadras hay alguien libre que no se enteró.",
];

/**
 * El problema antes de la solución (2026-12-21, pedido de Abril; la idea es
 * de quien hizo Anti Web Slop: «antes de contar la solución, contar el
 * dolor»). Va entre el inicio y los dos lados, sobre el mismo negro: un
 * párrafo grande, sin tarjetas ni íconos, que se enciende palabra por palabra
 * mientras se baja. Lo que sigue, las tarjetas de `DosLados`, es la respuesta.
 *
 * Nada queda fijo: el encendido sale de dónde está el párrafo en la pantalla.
 * Las palabras sin encender se leen igual (blanco al 50 % sobre el negro,
 * 5,3:1). Sin JavaScript y con «reducir movimiento» está todo encendido.
 */
export default function Problema() {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const parrafo = ref.current;
    if (!parrafo) return;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)");
    const palabras = Array.from(parrafo.querySelectorAll<HTMLElement>("[data-palabra]"));
    let cuadro = 0;
    let encendidas = -1;

    const pintar = () => {
      cuadro = 0;
      const r = parrafo.getBoundingClientRect();
      const vh = window.innerHeight;
      // Empieza cuando el párrafo asoma por abajo y termina con el párrafo entero todavía arriba de la mitad de la pantalla.
      const avance = quieto.matches ? 1 : Math.min(1, Math.max(0, (0.8 * vh - r.top) / (0.25 * vh + r.height)));
      const cuantas = Math.round(avance * palabras.length);
      if (cuantas === encendidas) return;
      encendidas = cuantas;
      palabras.forEach((p, i) => p.toggleAttribute("data-encendida", i < cuantas));
    };
    const pedir = () => {
      if (!cuadro) cuadro = requestAnimationFrame(pintar);
    };

    parrafo.setAttribute("data-listo", "");
    pintar();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    quieto.addEventListener("change", pedir);
    return () => {
      cancelAnimationFrame(cuadro);
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", pedir);
      quieto.removeEventListener("change", pedir);
    };
  }, []);

  return (
    <section id="problema" aria-labelledby="problema-titulo" data-nav="oscuro" className="relative z-10 w-full bg-pase-fondo px-4 py-24 text-center text-white sm:px-6 sm:py-36 lg:px-10">
      <h2 id="problema-titulo" className="sr-only">
        Cuando se cae alguien
      </h2>
      <p ref={ref} className="pase-problema mx-auto max-w-4xl">
        {ESCENA.map((oracion, n) => (
          <span key={n} className={n === ESCENA.length - 1 ? "pase-problema-vuelta" : undefined}>
            {oracion.split(" ").map((palabra, i) => (
              <span key={i}>
                <span data-palabra>{palabra}</span>{" "}
              </span>
            ))}
          </span>
        ))}
      </p>
    </section>
  );
}
