"use client";

import { useEffect, useRef, useState } from "react";
import { FOTO_DEL_PUESTO, PUESTOS } from "./datos";

const SIGNOS = "abcdefghijklmnopqrstuvwxyz";
/** Cuánto se queda cada puesto en el título. */
const CADA_PUESTO = 2600;
/** Con la comanda de papel al lado: se arruga, se cae y sale la que sigue (2,3 s, `escenaDeLaComanda.ts`), y se llega a leer. */
const CADA_PUESTO_CON_PAPEL = 4200;
/** El celular, parado o acostado: el título está solo y va más rápido, para que no parezca quieto. */
const CELULAR = "(max-width: 639.98px), (max-width: 1023.98px) and (max-height: 500px)";
const CADA_PUESTO_EN_CELULAR = 2200;
/** El primero espera menos: se cuenta desde `TITULO_A_LA_VISTA`, cuando «mozo» ya está armándose. */
const PRIMERO_EN_CELULAR = 1600;
/** Cuándo el título ya está a la vista, contado desde que termina la apertura. */
const TITULO_A_LA_VISTA = 1000;
/** Con la comanda al lado: cuánto se deja ver el sello antes del primer cambio. */
const TRAS_EL_SELLO = 1100;
const TRAS_EL_SELLO_EN_PAPEL = 1900;

/** `texto` armándose letra por letra desde letras al azar; si cambia `vez`, se arma de nuevo. Con «reducir movimiento» no se mezcla. */
function useMezcla(texto: string, vez: number, duracion = 700) {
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
  }, [texto, vez, duracion]);

  return salida;
}

/**
 * El puesto del título («mozo», «bartender»…): da una vuelta entera y se
 * queda en el primero. Con «reducir movimiento» no cambia.
 *
 * Cuándo arranca (Abril, 2026-12-13):
 * - Si la comanda del inicio está a la vista al lado del título (compu),
 *   «mozo» la acompaña: el primer cambio llega cuando ya cayó el sello. Si es
 *   de papel, cada puesto dura más.
 * - Si no se ve, no espera nada: «mozo» dura lo mismo que los demás puestos.
 * - En el celular, además, todos duran menos (Julieta, 2026-12-23): con el
 *   ritmo de la compu el título parecía quieto y quien entraba seguía de largo
 *   antes de ver otro oficio. Y «mozo» se arma cuando entra el título: al
 *   cargar la página lo tapa la apertura. Se mira la pantalla y no sólo la
 *   comanda: en una tablet baja también queda abajo, pero al bajar acompaña al
 *   título.
 *
 * Una copia invisible de la palabra, dibujada también por CSS (`.pase-mezcla-ancho`), guarda el
 * ancho y las letras que se mezclan van encima: así el título y el subrayado se mueven una sola vez,
 * cuando cambia la palabra, y no en cada cuadro. Las letras mezcladas se
 * dibujan con CSS (`.pase-mezcla`), para que el texto de la página (lo que
 * lee Google) no tenga la palabra dos veces ni letras al azar. El lector de pantalla lee la
 * lista entera una vez (`sr-only` en el título), no cada cambio.
 */
export default function PuestoQueCambia({
  seVe,
  comandaALaVista,
  comandaSellada,
  comandaDePapel = false,
  alCambiar,
}: {
  /** Terminó la apertura: la página ya se ve. */
  seVe: boolean;
  /** La comanda del inicio se ve junto al título. */
  comandaALaVista: boolean;
  /** Esa comanda ya recibió el sello. */
  comandaSellada: boolean;
  /** Y es de papel: entre un puesto y otro se hace un bollo. */
  comandaDePapel?: boolean;
  /** Avisa qué puesto quedó en el título. */
  alCambiar?: (puesto: string) => void;
}) {
  const [i, setI] = useState(0);
  const [aLaVista, setALaVista] = useState(false);
  const [vez, setVez] = useState(0);
  const raiz = useRef<HTMLSpanElement>(null);
  const relojes = useRef<{ arranco: boolean; dePapel: boolean; sigue?: ReturnType<typeof setTimeout> }>({ arranco: false, dePapel: false });

  useEffect(() => {
    const r = relojes.current;
    if (!seVe || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const espera = setTimeout(() => setALaVista(true), TITULO_A_LA_VISTA);
    return () => {
      clearTimeout(espera);
      clearTimeout(r.sigue);
      r.arranco = false;
    };
  }, [seVe]);

  useEffect(() => {
    const titulo = raiz.current?.closest("h1");
    if (!seVe || !titulo || !window.matchMedia(CELULAR).matches) return;
    const armar = () => setVez((n) => n + 1);
    // Al irse el telón, por si el título ya estaba puesto; y cuando entra, que es
    // más tarde con la apertura y enseguida si alguien la cortó.
    armar();
    const alEntrar = (e: AnimationEvent) => {
      if (e.target === titulo) armar();
    };
    titulo.addEventListener("animationstart", alEntrar);
    return () => titulo.removeEventListener("animationstart", alEntrar);
  }, [seVe]);

  // Si la ventana se agranda con la vuelta empezada, la comanda pasa a ser de papel: desde el puesto que sigue, cada uno dura más.
  useEffect(() => {
    relojes.current.dePapel = comandaDePapel;
  }, [comandaDePapel]);

  // Arranca una sola vez: si después la comanda entra en pantalla (al bajar
  // en una tablet, por ejemplo), la vuelta sigue como venía.
  useEffect(() => {
    const r = relojes.current;
    if (!aLaVista || r.arranco) return;
    if (comandaALaVista && !comandaSellada) return;
    r.arranco = true;
    const solo = !comandaALaVista && window.matchMedia(CELULAR).matches;
    const primero = solo ? PRIMERO_EN_CELULAR : CADA_PUESTO;
    let n = 0;
    const cambiar = () => {
      n += 1;
      setI(n % PUESTOS.length);
      if (n < PUESTOS.length) r.sigue = setTimeout(cambiar, solo ? CADA_PUESTO_EN_CELULAR : r.dePapel ? CADA_PUESTO_CON_PAPEL : CADA_PUESTO);
    };
    r.sigue = setTimeout(cambiar, !comandaALaVista ? primero : r.dePapel ? TRAS_EL_SELLO_EN_PAPEL : TRAS_EL_SELLO);
  }, [aLaVista, comandaALaVista, comandaSellada]);

  // La foto del fondo (`Fondo`) y la comanda de al lado acompañan al puesto.
  useEffect(() => {
    alCambiar?.(PUESTOS[i]);
    document.querySelector("[data-pase-fondo]")?.setAttribute("data-oficio", FOTO_DEL_PUESTO[PUESTOS[i]]);
  }, [i, alCambiar]);

  const mezclado = useMezcla(PUESTOS[i], vez);
  return (
    <span ref={raiz} aria-hidden className="relative inline-block">
      {/* El ancho lo da la palabra dibujada por CSS (`data-texto`), no un texto
          real: si no, el título que lee Google repetía la palabra («…o cocinera mozo»). */}
      <span data-texto={PUESTOS[i]} className="pase-mezcla-ancho invisible whitespace-nowrap" />
      <span data-texto={mezclado} className="pase-mezcla absolute left-0 top-0 whitespace-nowrap" />
      {/* El subrayado: un trazo a mano, en tomate. */}
      <svg viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-[0.09em] -left-[3%] h-[0.16em] w-[106%] overflow-visible">
        <path d="M3 7 C 38 3, 74 9, 112 5 S 172 4, 197 7" fill="none" stroke="var(--color-pase-tomate)" strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </span>
  );
}
