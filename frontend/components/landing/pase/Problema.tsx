"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent } from "react";
import { cn } from "@/lib/cn";
import { CAMINOS, LIBRES } from "./datos";
import MapaEnVivo, { type Manejo, type Paso } from "./MapaEnVivo";
import { acercar } from "./rastroDelCierre";
import { useEnVista } from "./useEnVista";

/**
 * La escena, en pantallas que hay que bajar. Cada mensaje queda quieto para leerlo antes de que empiece lo que sigue
 * (Julieta, 2026-12-24): el de Martín; se achica y aparece la gente; la pregunta; su tarjeta crece hasta ser
 * `MapaEnVivo`; y el mapa, fijo mientras pasan los tres pasos. Con la pantalla en la que se ve, es `--recorrido`
 * (`globals.css`): si cambia algo acá, cambia ahí.
 */
const SE_LEE = 0.4;
const SE_ACHICA = 0.7;
const SE_PREGUNTA = 0.8;
const SE_ABRE = 0.85;
const SE_CUENTA = 1.6;
const ARMADO = SE_LEE + SE_ACHICA;
const CRECE = ARMADO + SE_PREGUNTA;
const ABIERTA = CRECE + SE_ABRE;
const FIN = ABIERTA + SE_CUENTA;
/** Con el mapa abierto, dónde empiezan el segundo paso y el tercero, que es el más largo: así se llega a ver «Llega». */
const PASOS = [0.45, 0.95];
/** Con el teclado se va un poco después de cada llegada, con la escena ya quieta. */
const APENAS = 0.04;

/** A qué altura va cada fila, en partes del alto y desde la pregunta: dos arriba y dos abajo. */
const FILAS = { chica: [-0.39, -0.225, 0.225, 0.385], ancha: [-0.4, -0.225, 0.225, 0.4] };
type Lugar = { chica?: [number, number]; ancha: [number, number] };
/**
 * El mosaico: qué foto o dibujo va en cada lugar, `[columna, fila]`. `chica`, en una pantalla vertical; `ancha`, en una
 * horizontal. Lo que tiene una sola aparece sólo ahí. El lugar del centro, debajo de la pregunta, es el de Martín. Todas
 * las fotos ya las usa otra parte de la landing.
 */
const LUGARES: ({ foto: string } & Lugar)[] = [
  { foto: "cierre/bartender", chica: [0.5, 0], ancha: [0.5, 0] },
  { foto: "cierre/dibujo-copa", chica: [-1, 1], ancha: [-1.5, 0] },
  { foto: "cierre/pizza", ancha: [1.5, 0] },
  { foto: "cierre/cocinero", ancha: [-2, 1] },
  { foto: "cierre/dibujo-delantal", ancha: [-1, 1] },
  { foto: "cierre/comandas", chica: [-1, 2], ancha: [1, 1] },
  { foto: "cierre/bachero", ancha: [2, 1] },
  { foto: "cierre/parrilla", chica: [1, 1], ancha: [-2, 2] },
  { foto: "cierre/barista", chica: [0.5, 3], ancha: [-1, 2] },
  { foto: "cierre/dibujo-campana", chica: [1, 2], ancha: [1, 2] },
  { foto: "cierre/brindis", ancha: [2, 2] },
  { foto: "turnos/vasos", ancha: [-1.5, 3] },
  { foto: "cierre/dibujo-comanda", ancha: [0.5, 3] },
  { foto: "turnos/coctelera", ancha: [1.5, 3] },
];
/** Los lugares de Lucía, Julián y Diego (`LIBRES`), los tres que después vienen: se pueden tocar. */
const DE_CADA_UNO: Lugar[] = [
  { chica: [0, 1], ancha: [0, 1] },
  { chica: [-0.5, 3], ancha: [-0.5, 3] },
  { chica: [-0.5, 0], ancha: [-0.5, 0] },
];
const enSuLugar = ({ chica, ancha }: Lugar) =>
  ({
    "--x": chica?.[0],
    "--y": chica && FILAS.chica[chica[1]],
    "--x-ancha": ancha[0],
    "--y-ancha": FILAS.ancha[ancha[1]],
  }) as CSSProperties;
const claseDe = ({ chica, ancha }: Lugar) =>
  cn("pase-mosaico-tarjeta", !chica && "pase-mosaico-solo-ancha", (ancha[1] === 0 || ancha[1] === 3) && "pase-mosaico-de-afuera");
const ESTILO_DE_CADA_UNO = DE_CADA_UNO.map(enSuLugar);

const tramo = (desde: number, hasta: number, x: number) => Math.max(0, Math.min(1, (x - desde) / (hasta - desde)));
const suave = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2);

/**
 * El problema y cómo se resuelve, en una sola escena. El mensaje que le llega al local un viernes a la noche ocupa la
 * pantalla entera; al bajar se achica hasta ser una tarjeta más, con el nombre de Martín tachado, y alrededor aparece la
 * gente que está libre, con la pregunta en el medio (Julieta, 2026-12-23). Después esa misma tarjeta crece hasta ser la
 * pantalla donde se cuenta cómo funciona Oído, un mapa en vivo (`MapaEnVivo`), y tres de esas personas vuelan a su esquina. Nadie tiene que
 * adivinar nada: alcanza con bajar. Tocar a una de las tres lleva hasta ahí, con esa persona elegida.
 *
 * Con movimiento, la escena queda fija y la mueve el scroll, que la escena sigue con una inercia corta, la misma del
 * cierre; subiendo se deshace. El scroll nunca se frena ni salta solo. Sin JavaScript, con «reducir movimiento» o en una
 * ventana muy baja no hay nada fijo: el mensaje, debajo el mosaico ya armado y debajo `MapaEnVivo`. Eso lo decide
 * `globals.css`, así la página no cambia de alto al cargar.
 */
export default function Problema() {
  const { ref, enVista } = useEnVista<HTMLElement>(0, "0px 0px -55% 0px");
  const escena = useRef<HTMLDivElement>(null);
  const mapa = useRef<Manejo>(null);
  const enfocado = useRef<Element | null>(null);
  const [espera, setEspera] = useState(false);
  const [fija, setFija] = useState(false);
  const [abierta, setAbierta] = useState(false);
  const [tapa, setTapa] = useState(false);
  const [paso, setPaso] = useState<Paso>(0);
  /** Pone la escena donde está la página, sin la inercia. */
  const alinear = useRef(() => {});

  useEffect(() => {
    if (ref.current && "IntersectionObserver" in window && ref.current.getBoundingClientRect().top >= window.innerHeight) setEspera(true);
  }, [ref]);

  useLayoutEffect(() => {
    const pista = ref.current!;
    const caja = escena.current!;
    // Si la escena queda fija lo decide `globals.css`: acá sólo se mira.
    const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
    let quedaFija = false;
    let cuadro = 0;
    /** Lo que muestra la escena, que viene un poco atrás de la página; `null`, todavía nada. */
    let bajado: number | null = null;
    let antes = 0;
    const VARIABLES = ["--mensaje", "--gente", "--texto", "--hora", "--asienta", "--apaga", "--ve", ...LIBRES.map((_, i) => `--k${i}`)];
    const pintar = (ahora: number) => {
      cuadro = 0;
      if (!quedaFija) {
        VARIABLES.forEach((v) => caja.style.removeProperty(v));
        caja.dataset.paso = "pregunta";
        bajado = null;
        return;
      }
      const { top, bottom } = pista.getBoundingClientRect();
      const meta = tramo(0, FIN, -top / caja.clientHeight) * FIN;
      const venia = bajado;
      // Fuera de la pantalla no hay nada que suavizar.
      if (bajado === null || top >= window.innerHeight || bottom <= 0) bajado = meta;
      else bajado += (meta - bajado) * acercar(0.16, antes ? ahora - antes : 1000 / 60);
      if (Math.abs(meta - bajado) < 0.0005) bajado = meta;
      antes = bajado === meta ? 0 : ahora;
      if (antes) pedir();
      if (bajado === venia) return;
      const q = tramo(SE_LEE, ARMADO, bajado);
      const m = tramo(CRECE, ABIERTA, bajado);
      const crece = suave(tramo(0, 0.8, m));
      const poner = (v: string, n: number) => caja.style.setProperty(v, n.toFixed(4));
      // El mismo `--mensaje` que achicó la tarjeta la agranda, y con ella el recorte de `MapaEnVivo`.
      poner("--mensaje", m ? 1 - crece : suave(tramo(0, 0.86, q)));
      poner("--gente", suave(tramo(0.12, 0.9, q)));
      poner("--texto", 1 - tramo(0.5, 0.74, q));
      poner("--hora", 1 - tramo(0.05, 0.3, q));
      // Las fotos terminan de acomodarse antes de que la tarjeta crezca: las tres que vuelan salen sin saltar.
      poner("--asienta", 1.08 - 0.08 * tramo(ARMADO, CRECE - 0.1, bajado));
      poner("--apaga", 1 - tramo(0.04, 0.3, m));
      poner("--ve", tramo(0.74, 0.94, m));
      LIBRES.forEach((_, i) => poner(`--k${i}`, suave(tramo(0.1 + 0.07 * i, 0.86 + 0.07 * i, m))));
      caja.dataset.paso = m === 1 ? "mapa" : m ? "pasa" : q > 0.7 ? "pregunta" : "mensaje";
      setAbierta(m === 1);
      setTapa(crece > 0.92);
      setPaso(bajado < ABIERTA + PASOS[0] ? 0 : bajado < ABIERTA + PASOS[1] ? 1 : 2);
    };
    const pedir = () => {
      cuadro ||= requestAnimationFrame(pintar);
    };
    const medir = () => {
      quedaFija = getComputedStyle(caja).position === "sticky";
      setFija(quedaFija);
      alinear.current();
    };
    alinear.current = () => {
      cancelAnimationFrame(cuadro);
      bajado = null;
      pintar(performance.now());
    };
    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    menosMovimiento.addEventListener("change", medir);
    const ro = new ResizeObserver(medir);
    ro.observe(caja);
    return () => {
      cancelAnimationFrame(cuadro);
      window.removeEventListener("scroll", pedir);
      menosMovimiento.removeEventListener("change", medir);
      ro.disconnect();
    };
  }, [ref]);

  /** Lleva la escena a ese punto, en pantallas. Si no es fija, no hay nada que mover. */
  const llevarA = (pantallas: number, comportamiento: ScrollBehavior = "instant") => {
    const pista = ref.current!.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: Math.ceil(pista + escena.current!.clientHeight * pantallas), behavior: comportamiento });
    if (comportamiento === "instant") alinear.current();
  };

  /**
   * Con el teclado se puede llegar a algo que la escena todavía no muestra, o que ya pasó: la página va hasta ahí. Al
   * tocar no hace falta, y al volver de otra ventana el navegador le devuelve el foco a lo mismo: tampoco se mueve nada.
   */
  const alEnfocar = (ev: FocusEvent, paso: string, pantallas: number) => {
    const volvio = enfocado.current === ev.target;
    enfocado.current = ev.target;
    if (volvio || !fija || !ev.target.matches(":focus-visible")) return;
    const { target } = ev;
    const corregir = () => {
      if (document.activeElement === target && escena.current?.dataset.paso !== paso) llevarA(pantallas);
    };
    corregir();
    // Subiendo con el teclado, el navegador corre la página por su cuenta para mostrar el botón y puede dejar la escena a
    // mitad de camino: se vuelve a mirar cuando ya se pintó donde quedó.
    requestAnimationFrame(() => requestAnimationFrame(corregir));
  };
  const alSoltar = (ev: FocusEvent) => {
    // Si se fue a otra ventana sigue siendo el elemento activo.
    if (document.activeElement !== ev.target) enfocado.current = null;
  };

  const tocar = (ev: MouseEvent, i: number) => {
    const caja = escena.current!;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Sin puntero (`detail` en 0) es el teclado: el salto es directo y el foco sigue en la misma persona.
    const conTeclado = ev.detail === 0;
    const comportamiento = conTeclado || quieto ? "instant" : "smooth";
    mapa.current?.tocar(i);
    if (fija) llevarA(ABIERTA + APENAS, comportamiento);
    else caja.querySelector(".pase-mapa")!.scrollIntoView({ block: "start", behavior: comportamiento });
    if (conTeclado) caja.querySelectorAll<HTMLElement>(".pase-mapa-cara")[i].focus({ preventScroll: true });
  };

  return (
    <section ref={ref} id="problema" aria-labelledby="problema-titulo" data-nav="oscuro" onBlur={alSoltar} className="pase-mosaico relative z-10 w-full bg-pase-fondo text-white">
      <div ref={escena} data-paso="mensaje" className="pase-mosaico-escena">
        <div data-chat={espera ? (enVista ? "corre" : "espera") : undefined} className="pase-mosaico-mensaje">
          {/* El delantal de Martín, colgado: sigue ahí cuando el mensaje ya es una tarjeta. */}
          <picture className="pase-mosaico-foto">
            {/* El mismo corte que «Pantalla horizontal» en `globals.css`. */}
            <source media="(min-aspect-ratio: 1/1) and (min-width: 30em)" srcSet="/landing/pase/delantal-ancha.webp" />
            <img src="/landing/pase/delantal-alta.webp" alt="" loading="lazy" decoding="async" draggable={false} />
          </picture>
          <p className="pase-mosaico-hora">Viernes, 20:46</p>
          <div className="pase-mosaico-dicho">
            <p className="pase-mosaico-globo">
              <b>Martín, mozo</b> Perdón, <br />
              hoy no llego
            </p>
            <span aria-hidden="true" className="pase-mosaico-globo pase-mosaico-puntos">
              <i />
              <i />
              <i />
            </span>
          </div>
        </div>
        <div className="pase-mosaico-gente">
          <div className="pase-mosaico-centro">
            <h2 id="problema-titulo" className="pase-tiza">
              ¿Y ahora a quién llamás?
            </h2>
          </div>
          {LUGARES.map(({ foto, ...lugar }) => (
            <span key={foto} style={enSuLugar(lugar)} className={cn(claseDe(lugar), foto.includes("dibujo") && "pase-mosaico-dibujo")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/landing/pase/${foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
            </span>
          ))}
          {LIBRES.map((p, i) => (
            <button
              key={p.nombre}
              type="button"
              style={ESTILO_DE_CADA_UNO[i]}
              aria-label={`${p.nombre}, ${p.nota} de puntaje, a ${CAMINOS[i].minutos} minutos. Ver cómo llega`}
              onFocus={(ev) => alEnfocar(ev, "pregunta", ARMADO + APENAS)}
              onClick={(ev) => tocar(ev, i)}
              className={claseDe(DE_CADA_UNO[i])}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/landing/pase/${p.foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
            </button>
          ))}
          <span aria-hidden="true" className="pase-mosaico-tarjeta pase-mosaico-ausente pase-tiza">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/landing/pase/delantal-alta.webp" alt="" loading="lazy" decoding="async" draggable={false} />
            <span>
              Martín
              <svg viewBox="0 0 100 20" preserveAspectRatio="none">
                <path pathLength={1} d="M2 13C30 5 62 16 98 6" />
              </svg>
            </span>
          </span>
        </div>
        <MapaEnVivo ref={mapa} fija={fija} abierta={abierta} tapa={tapa} toca={paso} lugares={ESTILO_DE_CADA_UNO} alEnfocar={(ev) => alEnfocar(ev, "mapa", ABIERTA + APENAS)} />
      </div>
    </section>
  );
}
