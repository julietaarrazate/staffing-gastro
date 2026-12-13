"use client";

import { useEffect, useState } from "react";
import { PUESTOS } from "./datos";

const SIGNOS = "abcdefghijklmnopqrstuvwxyz";

/** `texto` armándose letra por letra desde letras al azar. Con «reducir movimiento» no se mezcla. */
function useMezcla(texto: string, duracion = 700) {
  const [salida, setSalida] = useState(texto);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSalida(texto);
      return;
    }
    let raf = 0;
    const inicio = performance.now();
    const paso = (ahora: number) => {
      const t = Math.min((ahora - inicio) / duracion, 1);
      const fijas = Math.floor(t * texto.length);
      let s = texto.slice(0, fijas);
      for (let i = fijas; i < texto.length; i++) {
        s += SIGNOS[Math.floor(Math.random() * SIGNOS.length)];
      }
      setSalida(s);
      if (t < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [texto, duracion]);

  return salida;
}

/**
 * El puesto del título («mozo», «bartender»…): da una vuelta entera y se
 * queda en el primero. Con «reducir movimiento» no cambia.
 *
 * La palabra de verdad (invisible) guarda el ancho y las letras que se
 * mezclan van encima: así el título y el subrayado se mueven una sola vez,
 * cuando cambia la palabra, y no en cada cuadro. Las letras mezcladas se
 * dibujan con CSS (`.pase-mezcla`), para que el texto de la página no tenga
 * la palabra dos veces ni letras al azar. El lector de pantalla lee la
 * lista entera una vez (`sr-only` en el título), no cada cambio.
 */
export default function PuestoQueCambia() {
  const [i, setI] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // En la compu espera a que la comanda de «mozo», que está al lado, reciba
    // el sello; en el celular la comanda va más abajo y arranca antes.
    const espera = window.matchMedia("(min-width: 640px)").matches ? 5500 : 2500;
    let n = 0;
    let vuelta: ReturnType<typeof setInterval> | undefined;
    const arranque = setTimeout(() => {
      vuelta = setInterval(() => {
        n += 1;
        setI(n % PUESTOS.length);
        if (n >= PUESTOS.length) clearInterval(vuelta);
      }, 2600);
    }, espera);
    return () => {
      clearTimeout(arranque);
      clearInterval(vuelta);
    };
  }, []);

  const mezclado = useMezcla(PUESTOS[i]);
  return (
    <span aria-hidden className="relative inline-block">
      <span className="invisible">{PUESTOS[i]}</span>
      <span data-texto={mezclado} className="pase-mezcla absolute left-0 top-0 whitespace-nowrap" />
      {/* El subrayado: un trazo a mano, en tomate. */}
      <svg viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-[0.14em] -left-[3%] h-[0.16em] w-[106%] overflow-visible">
        <path d="M3 7 C 38 3, 74 9, 112 5 S 172 4, 197 7" fill="none" stroke="var(--color-pase-tomate)" strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </span>
  );
}
