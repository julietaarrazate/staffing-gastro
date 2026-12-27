"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { avisarAbierta, gastarLaApertura, vaLaApertura } from "./estadoApertura";
import { FOTOS_DE_OFICIO } from "./datos";

/** Las que caen antes que la portada: cuánto se inclina y cuánto se corre cada una. */
const PILA = [
  { foto: "cocinero", giro: -6, corre: -14 },
  { foto: "barista", giro: 5, corre: 16 },
  { foto: "bartender", giro: -3, corre: -8 },
  { foto: "bachero", giro: 4, corre: 10 },
];

/* Los tiempos, en milisegundos desde que cae la primera foto. */
const CADA = 200;
const CAE = 460;
const ABRE = 1420;
const CRECE = 720;
const TOTAL = ABRE + CRECE;
/** Cuándo empieza a entrar el texto: con la foto ya casi a pantalla completa. */
const ENTRA_EL_TEXTO = 1850;
/** Si las fotos no llegaron en este tiempo desde que empezó la carga, no hay apertura: se muestra la página. */
const TARDE = 2600;

/** A qué altura está la cara en la foto horizontal de la portada (la vertical lo dice `alta.y`). */
const CARA_EN_LA_ANCHA = 0.36;
const SALE = "cubic-bezier(0.16, 1, 0.3, 1)";

/** Lo que hace quien no quiere esperar. `scroll` cubre también la barra lateral, que no avisa con `pointerdown`. */
const GESTOS = ["wheel", "scroll", "pointerdown", "keydown"] as const;
function alPrimerGesto(cortar: () => void) {
  const alGesto = (e: Event) => {
    if (e.type === "pointerdown") tragarElToque();
    cortar();
  };
  GESTOS.forEach((g) => window.addEventListener(g, alGesto, { passive: true }));
  return () => GESTOS.forEach((g) => window.removeEventListener(g, alGesto));
}

/**
 * El toque que corta la apertura no aprieta nada. Con el dedo, el clic llega al
 * levantarlo y cae en lo que haya ahí en ese momento: un botón que al apoyarlo no se veía.
 */
function tragarElToque() {
  const tragar = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const alLevantar = () => setTimeout(() => window.removeEventListener("click", tragar, true), 300);
  window.addEventListener("click", tragar, { capture: true, once: true });
  window.addEventListener("pointerup", alLevantar, { once: true });
  window.addEventListener("pointercancel", alLevantar, { once: true });
}

/**
 * La portada empieza como la última foto de la pila: es el fondo del inicio
 * (`Fondo`), el mismo, recortado a una tarjeta alrededor de la cara y corrido
 * al medio de la pantalla. Cae como las otras y después el recorte se abre
 * hasta el tamaño de la pantalla: no hay una foto que reemplace a otra.
 */
function animarPortada(fondo: HTMLElement, img: HTMLImageElement, tarjeta: HTMLElement) {
  const portada = FOTOS_DE_OFICIO[0];
  const alta = img.naturalHeight > img.naturalWidth;
  const escala = Math.max(img.offsetWidth / img.naturalWidth, img.offsetHeight / img.naturalHeight);
  const corrida = parseFloat(getComputedStyle(img).objectPosition) || 0;
  const caraX = corrida + (alta ? portada.alta.x : portada.ancha.x) * img.naturalWidth * escala;
  const caraY = (alta ? portada.alta.y : CARA_EN_LA_ANCHA) * img.naturalHeight * escala;

  const w = tarjeta.offsetWidth;
  const h = tarjeta.offsetHeight;
  // Entera adentro de la foto: en un celular acostado o una tablet, centrada en la cara se salía por un borde.
  const izquierda = Math.max(0, Math.min(fondo.offsetWidth - w, caraX - w / 2));
  const arriba = Math.max(0, Math.min(fondo.offsetHeight - h, caraY - h * 0.45));
  const medioX = izquierda + w / 2;
  const clipPath = `inset(${arriba}px ${fondo.offsetWidth - izquierda - w}px ${fondo.offsetHeight - arriba - h}px ${izquierda}px round 14px)`;
  const transformOrigin = `${medioX}px ${arriba + h / 2}px`;
  const dx = window.innerWidth / 2 - medioX;
  const dy = window.innerHeight / 2 - (arriba + h / 2);
  const abajo = { clipPath, transformOrigin, transform: `translate(${dx}px, ${dy + window.innerHeight * 0.9}px) rotate(-5deg)` };
  const enLaPila = { clipPath, transformOrigin, transform: `translate(${dx}px, ${dy}px) rotate(-1.5deg)` };
  const turno = PILA.length * CADA;

  return [
    fondo.animate(
      [
        { ...abajo, offset: 0 },
        { ...abajo, offset: turno / TOTAL, easing: SALE },
        { ...enLaPila, offset: (turno + CAE) / TOTAL },
        { ...enLaPila, offset: ABRE / TOTAL, easing: "cubic-bezier(0.7, 0, 0.2, 1)" },
        { clipPath: "inset(0px 0px 0px 0px round 0px)", transformOrigin, transform: "translate(0px, 0px) rotate(0deg)", offset: 1 },
      ],
      { duration: TOTAL }
    ),
    img.animate(
      [
        { filter: "brightness(1)", offset: 0 },
        { filter: "brightness(1)", offset: ABRE / TOTAL },
        { filter: `brightness(${portada.brillo})`, offset: 1 },
      ],
      { duration: TOTAL }
    ),
  ];
}

/** Cortada por quien mira: el texto entra ya, sin sus esperas (`:root[data-pase-cortada]`). */
const marcarCortada = () => document.documentElement.setAttribute("data-pase-cortada", "");

/**
 * La apertura (Julieta, 2026-12-22): sobre papel caen los cinco oficios, uno
 * sobre otro, y la última foto crece hasta ser la portada. Reemplaza al círculo
 * negro de la plantilla. La idea de que la carga termine siendo la portada
 * sale de las referencias de Anti Web Slop; las fotos y el papel son nuestros.
 *
 * Sale cada vez que se abre o se recarga la página (`aperturaScript.ts`), y no
 * al volver desde otra pantalla de Oído. El telón de papel sale puesto en el HTML del servidor,
 * para que la página no se vea un instante y después se tape; si el navegador
 * tarda en arrancar, o no tiene JavaScript, se va solo a los 3 segundos
 * (`.pase-apertura` en globals.css). Con «reducir movimiento» no hay.
 *
 * Nunca hace esperar: si quien mira baja, toca o usa el teclado, termina ahí,
 * también mientras cargan las fotos. Ese primer toque no aprieta nada: lo que
 * hay debajo todavía no se veía.
 */
export default function Apertura() {
  const pila = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<"telon" | "abriendo" | "yendose" | "listo">("telon");

  // Antes de dibujar: si no va, el telón no llega a verse al volver a «/» desde otra pantalla.
  useLayoutEffect(() => {
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const va = !quieto && vaLaApertura();
    if (va && performance.now() < TARDE) return;
    gastarLaApertura();
    avisarAbierta();
    setEstado(va ? "yendose" : "listo");
  }, []);

  // El telón espera a que las cinco fotos estén listas para dibujarse.
  useEffect(() => {
    if (estado !== "telon") return;
    let vigente = true;
    const irse = () => {
      if (!vigente) return;
      vigente = false;
      gastarLaApertura();
      avisarAbierta();
      setEstado("yendose");
    };
    const portada = document.querySelector<HTMLImageElement>("[data-pase-fondo] img");
    const fotos = [...(pila.current?.querySelectorAll("img") ?? []), ...(portada ? [portada] : [])];
    const limite = setTimeout(irse, Math.max(0, TARDE - performance.now()));
    const soltar = alPrimerGesto(() => {
      marcarCortada();
      irse();
    });
    Promise.all(fotos.map((f) => f.decode())).then(() => {
      // Si ya bajó o la pestaña está atrás, no hay a quién mostrársela.
      if (!portada || document.hidden || window.scrollY > 0) return irse();
      if (!vigente) return;
      vigente = false;
      clearTimeout(limite);
      setEstado("abriendo");
    }, irse);
    return () => {
      vigente = false;
      clearTimeout(limite);
      soltar();
    };
  }, [estado]);

  useLayoutEffect(() => {
    if (estado !== "abriendo") return;
    const raiz = document.documentElement;
    const fondo = document.querySelector<HTMLElement>("[data-pase-fondo]");
    const img = fondo?.querySelector("img");
    if (!fondo || !img || !pila.current) return setEstado("listo");

    gastarLaApertura();
    raiz.setAttribute("data-pase-abriendo", "");
    const animaciones = animarPortada(fondo, img, pila.current);
    const mostrarTexto = () => {
      raiz.removeAttribute("data-pase-abriendo");
      avisarAbierta();
    };
    const terminar = () => {
      mostrarTexto();
      setEstado("listo");
    };
    const texto = setTimeout(mostrarTexto, ENTRA_EL_TEXTO);
    const fin = setTimeout(terminar, TOTAL);
    const ancho = window.innerWidth;
    const alGirar = () => window.innerWidth !== ancho && terminar();
    const soltar = alPrimerGesto(() => {
      marcarCortada();
      terminar();
    });
    window.addEventListener("resize", alGirar);
    return () => {
      clearTimeout(texto);
      clearTimeout(fin);
      animaciones.forEach((a) => a.cancel());
      raiz.removeAttribute("data-pase-abriendo");
      soltar();
      window.removeEventListener("resize", alGirar);
    };
  }, [estado]);

  useEffect(() => {
    if (estado !== "yendose") return;
    const espera = setTimeout(() => setEstado("listo"), 400);
    return () => clearTimeout(espera);
  }, [estado]);

  useEffect(() => () => document.documentElement.removeAttribute("data-pase-cortada"), []);

  if (estado === "listo") return null;
  return (
    <div aria-hidden data-estado={estado} className="pase-apertura">
      <div ref={pila} className="pase-apertura-pila">
        {PILA.map(({ foto, giro, corre }, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- ya viene chica y en webp, como las del fondo
          <img
            key={foto}
            src={`/landing/pase/apertura/${foto}.webp`}
            alt=""
            width={420}
            height={560}
            style={{ "--giro": `${giro}deg`, "--corre": `${corre}px`, "--t": `${(i * CADA) / 1000}s` } as CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}
