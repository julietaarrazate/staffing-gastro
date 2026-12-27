"use client";

// El taco de hojas con anillas: la hoja del mes, las flechas y la hoja que se
// pasa (con las flechas o con el dedo). Lo usan «Vencimientos» y el día de un
// evento; qué se dibuja en cada mes lo pone quien lo usa.
//
// La hoja que se pasa NO es de React: son tiras copiadas del mes (`cloneNode`)
// que un guion mueve a mano cuadro por cuadro, igual que en el modelo que
// aprobó Julieta (2026-12-26).

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { pasaLaHoja, rumboDelGesto } from "@/lib/gesto-hoja";
import { DIAS_DE_LA_SEMANA, mesMas, nombreDelMes } from "@/lib/servicios";
import estilos from "./almanaque.module.css";

function Flecha({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

/** «Diciembre 2026», las flechas y los días de la semana. */
export function CabezaDelMes({ mes, desde, hasta, alPasar }: { mes: string; desde: string; hasta: string; alPasar?: (paso: 1 | -1) => void }) {
  const nombre = nombreDelMes(mes);
  return (
    <>
      <div className={estilos.cabeza}>
        <h3>
          {nombre.charAt(0).toUpperCase() + nombre.slice(1)} <span>{mes.slice(0, 4)}</span>
        </h3>
        <div className={estilos.flechas}>
          <button type="button" aria-label="Mes anterior" disabled={mes <= desde} onClick={() => alPasar?.(-1)}>
            <Flecha d="M15 5l-7 7 7 7" />
          </button>
          <button type="button" aria-label="Mes siguiente" disabled={mes >= hasta} onClick={() => alPasar?.(1)}>
            <Flecha d="M9 5l7 7-7 7" />
          </button>
        </div>
      </div>
      {/* Cada día que se toca dice su día de la semana en su nombre: esta fila es sólo para quien mira. */}
      <div className={estilos.semana} aria-hidden="true">
        {DIAS_DE_LA_SEMANA.map((dia) => (
          <span key={dia}>{dia.slice(0, 3).toLowerCase()}</span>
        ))}
      </div>
    </>
  );
}

// ── Pasar de mes ───────────────────────────────────────────────────────────
// La hoja se despega por la punta de abajo, se arquea hacia uno, pasa por
// encima de las anillas y cae para atrás. Son tiras encadenadas: cada una gira
// un poco más que la de arriba, y las de abajo salen primero. Al principio las
// tiras van un poco en diagonal (SESGO), para que se levante primero una
// punta, y se enderezan antes de llegar a las anillas.
//
// Cada tira lleva UNA sola cara: se calcula a mano qué lado ve quien mira y se
// le prende el dorso (`deEspaldas`). Con dos caras y `backface-visibility`,
// Chromium recorta el dorso en pantallas angostas. No cambiar.
const ALTO = 14; // el alto de cada tira
const MARGEN = 3 * ALTO;
const DURA = 1350;
const RETRASO = 0.85;
const LADEO = 3;
const SESGO = -7;
const LEJOS = 1500; // el `perspective` de `.mes`
const OJO = 0.38; // el `perspective-origin` de `.mes` (38 % de su alto)
const RAD = Math.PI / 180;

const suave = (x: number) => x * x * (3 - 2 * x);
const entre = (x: number) => Math.max(0, Math.min(1, x));
/** Negativo aclara, positivo oscurece. */
const tono = (x: number) => (x < 0 ? `rgb(255 255 255 / ${(-x).toFixed(3)})` : `rgb(0 0 0 / ${x.toFixed(3)})`);

type HojaQueVuela = {
  raiz: HTMLDivElement;
  tiras: HTMLDivElement[];
  hojas: HTMLDivElement[];
  luces: HTMLSpanElement[];
  alto: number;
  ojo: number;
  final: number;
};

/** Arma las tiras copiando el molde del mes (la hoja quieta, del mismo ancho que la de verdad). */
function armarHojaQueVuela(molde: HTMLElement, altoDelTaco: number): HojaQueVuela {
  const W = molde.offsetWidth;
  const H = molde.offsetHeight;
  const n = 3 + Math.ceil((H + MARGEN) / ALTO);
  const ancho = W + 2 * MARGEN;
  const raiz = document.createElement("div");
  raiz.className = estilos.vuela;
  // Es una copia para mirar: ni se lee ni se toca.
  raiz.setAttribute("aria-hidden", "true");
  raiz.inert = true;
  raiz.dataset.testid = "hoja-que-vuela";
  raiz.style.cssText = `left:${-MARGEN}px;top:${-MARGEN}px;width:${ancho}px;height:${n * ALTO}px;transform-origin:${MARGEN + W / 2}px ${MARGEN}px`;
  const tiras: HTMLDivElement[] = [];
  const hojas: HTMLDivElement[] = [];
  const luces: HTMLSpanElement[] = [];
  let padre: HTMLElement = raiz;
  for (let i = 0; i < n; i++) {
    const tira = document.createElement("div");
    tira.className = estilos.tira;
    tira.style.height = `${ALTO}px`;
    tira.style.top = `${i ? ALTO : 0}px`;
    const borde = MARGEN - i * ALTO; // dónde cae el borde de arriba de la hoja, visto desde esta tira
    // Cada tira es una ventana a la hoja entera. Lleva el mes, el dorso en tomate
    // (que se prende cuando la tira queda de espaldas) y su luz.
    const cara = document.createElement("div");
    cara.className = estilos.cara;
    const hoja = document.createElement("div");
    hoja.className = estilos.pagina;
    hoja.style.cssText = `left:${MARGEN}px;top:${borde}px;width:${W}px;height:${H}px`;
    for (const hijo of Array.from(molde.childNodes)) hoja.appendChild(hijo.cloneNode(true));
    const dorso = document.createElement("span");
    dorso.className = estilos.dorsoHoja;
    const luz = document.createElement("span");
    luz.className = estilos.luz;
    luz.style.cssText = `left:${-MARGEN}px;top:${-borde}px;width:${ancho}px;height:${ALTO + 0.8}px;transform-origin:${MARGEN + W / 2}px ${borde}px`;
    hoja.append(dorso, luz);
    cara.appendChild(hoja);
    tira.appendChild(cara);
    padre.appendChild(tira);
    tiras.push(tira);
    hojas.push(hoja);
    luces.push(luz);
    padre = tira;
  }
  // La hoja termina de canto para quien mira: ese ángulo sale de dónde está el
  // ojo (`perspective` y `perspective-origin` de `.mes`).
  const ojo = altoDelTaco * OJO;
  return { raiz, tiras, hojas, luces, alto: H, ojo, final: 180 + (Math.atan2(LEJOS, ojo) * 180) / Math.PI };
}

/** Un cuadro del giro. `p`: 0 = la hoja en su lugar; 1 = ya pasó para atrás. */
function ponerCuadro(v: HojaQueVuela, sombra: HTMLElement, p: number) {
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const sesgo = SESGO * (1 - suave(entre(e / 0.36)));
  // Cuánto giró cada tira.
  const giros = v.tiras.map((_, i) =>
    i < 3 ? 0 : v.final * suave(entre(e * (1 + RETRASO) - RETRASO * (1 - entre(((i - 2) * ALTO) / v.alto))))
  );
  const frente = (g: number) => {
    const c = Math.cos(g * RAD);
    return c > 0 ? 0.44 * (1 - c) : 0.44;
  };
  const dorso = (g: number) => 0.62 * (1 + Math.cos(g * RAD)) - 0.2 * Math.pow(Math.max(0, Math.cos((g - 160) * RAD)), 12);
  // Por dónde va la hoja: `y` hacia abajo, `z` hacia quien mira, desde las anillas.
  let y = 0;
  let z = 0;
  let bajo = 0;
  v.tiras.forEach((tira, i) => {
    const g = giros[i];
    const antes = i ? giros[i - 1] : g;
    const despues = i < v.tiras.length - 1 ? giros[i + 1] : g;
    const gira = g - (i ? antes : 0);
    tira.style.transform = gira > 0.01 ? `rotateX(${gira.toFixed(2)}deg)` : "none";
    const c = Math.cos(g * RAD);
    const sn = Math.sin(g * RAD);
    // ¿Quien mira ve el dorso de esta tira?
    const deEspaldas = i >= 3 && -sn * (v.ojo - (y + (ALTO * c) / 2)) + c * (LEJOS - (z + (ALTO * sn) / 2)) < 0;
    if (i >= 3) {
      y += ALTO * c;
      z += ALTO * sn;
      if (y > bajo) bajo = y;
    }
    const luz = deEspaldas ? dorso : frente;
    v.hojas[i].classList.toggle(estilos.deEspaldas, deEspaldas);
    // La hoja queda derecha aunque las tiras vayan en diagonal.
    v.hojas[i].style.transform = `rotate(${(-sesgo).toFixed(3)}deg)`;
    v.luces[i].style.transform = `rotate(${sesgo.toFixed(3)}deg)`;
    v.luces[i].style.background = `linear-gradient(${tono(luz((g + antes) / 2))}, ${tono(luz((g + despues) / 2))})`;
  });
  v.raiz.style.transform = `rotateY(${(-LADEO * Math.sin(Math.PI * e)).toFixed(2)}deg) rotateZ(${sesgo.toFixed(3)}deg)`;
  sombra.style.transform = `rotate(${sesgo.toFixed(3)}deg) translateY(${(bajo - 5).toFixed(1)}px)`;
  sombra.style.opacity = (entre(e * 8) * entre(bajo / (v.alto * 0.2))).toFixed(3);
}

/** Para que la hoja siga al dedo parejo: el inverso del suavizado de `ponerCuadro`. */
const delDedo = (f: number) => (f < 0.5 ? Math.sqrt(f / 2) : 1 - Math.sqrt((1 - f) / 2));

/** El dedo (o el mouse) apoyado en la hoja. Se muta en el lugar: no dibuja nada solo. */
type Gesto = {
  id: number;
  x0: number;
  y0: number;
  /** Última posición, hora y velocidad (px/ms), para reconocer el latigazo. */
  x: number;
  t: number;
  v: number;
  ancho: number;
  /** `null` hasta que se sabe que va de costado. */
  paso: 1 | -1 | null;
  /** Cuánto del giro lleva hecho, de 0 a 1, en la medida de `ponerCuadro`. */
  giro: number;
  /** `null` mientras sigue apoyado; después, si la hoja pasa o vuelve. */
  pasa: boolean | null;
  /** Las pone la hoja que vuela cuando ya está armada. */
  mover?: () => void;
  soltar?: () => void;
};

/** La página está agrandada con dos dedos. */
const agrandada = () => (window.visualViewport?.scale ?? 1) > 1.01;

const sinMovimiento = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Qué mes se ve y cómo se pasa al otro. `desde` y `hasta` son meses
 * (`2026-12`); `alDespegar` avisa que la hoja empezó a pasarse.
 */
export function usePasarHoja({ inicial, desde, hasta, alDespegar }: { inicial: string; desde: string; hasta: string; alDespegar?: () => void }) {
  // El mes de la hoja de abajo y el del rótulo: el rótulo cambia a mitad del giro.
  const [mes, setMes] = useState(inicial);
  const [mesDelRotulo, setMesDelRotulo] = useState(mes);
  const [cambiando, setCambiando] = useState(false);
  // La hoja que está volando: qué mes lleva dibujado, de cuál sale y a cuál se
  // va, y el dedo que la lleva (`null` si salió de una flecha).
  const [vuelo, setVuelo] = useState<{ paso: 1 | -1; mes: string; origen: string; destino: string; gesto: Gesto | null } | null>(null);

  const pasando = useRef(false);
  const gestoRef = useRef<Gesto | null>(null);
  // Un arrastre no es un toque: el clic que el navegador manda al soltar se descarta.
  const huboArrastre = useRef(false);
  const mesRef = useRef<HTMLDivElement>(null);
  const paginaRef = useRef<HTMLDivElement>(null);
  const moldeRef = useRef<HTMLDivElement>(null);
  const sombraRef = useRef<HTMLDivElement>(null);

  const destinoDe = (paso: 1 | -1) => {
    const destino = mesMas(mes, paso);
    return pasando.current || destino < desde || destino > hasta ? null : destino;
  };

  /** Echa a volar la hoja: sola (flecha) o llevada por el dedo (`gesto`). */
  function despegar(paso: 1 | -1, destino: string, gesto: Gesto | null) {
    pasando.current = true;
    // Para adelante se enrolla la hoja de ahora (y abajo ya está la nueva);
    // para atrás se desenrolla la anterior sobre la de ahora.
    setVuelo({ paso, mes: paso > 0 ? mes : destino, origen: mes, destino, gesto });
    if (paso > 0) setMes(destino);
  }

  function pasar(paso: 1 | -1) {
    const destino = destinoDe(paso);
    if (destino === null) return;
    alDespegar?.();
    if (sinMovimiento()) {
      setMes(destino);
      setMesDelRotulo(destino);
      return;
    }
    setCambiando(true);
    despegar(paso, destino, null);
  }

  // ── Con el dedo: a la izquierda, el mes que sigue; a la derecha, el anterior.
  // De costado porque hacia arriba es como se baja la página.
  // Con la página agrandada con dos dedos, correr el dedo de costado es mover la vista.
  useEffect(() => {
    const vista = window.visualViewport;
    const elMes = mesRef.current;
    if (!vista || !elMes) return;
    const ajustar = () => {
      elMes.style.touchAction = agrandada() ? "auto" : "";
    };
    ajustar();
    vista.addEventListener("resize", ajustar);
    return () => vista.removeEventListener("resize", ajustar);
  }, []);

  function alApoyar(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    huboArrastre.current = false;
    if (agrandada()) return;
    // Ni en la tarjeta del día ni en las flechas: apretar una flecha y correrse unos
    // píxeles sigue siendo apretarla.
    if (pasando.current || (e.target as Element).closest(`.${estilos.desplegado}, .${estilos.flechas}`)) return;
    const { clientX: x, clientY: y, timeStamp: t, pointerId: id } = e;
    gestoRef.current = { id, x0: x, y0: y, x, t, v: 0, ancho: e.currentTarget.offsetWidth, paso: null, giro: 0, pasa: null };
  }

  function alMover(e: PointerEvent<HTMLDivElement>) {
    const g = gestoRef.current;
    if (!g || e.pointerId !== g.id) return;
    // El mouse se soltó afuera antes de arrancar.
    if (e.buttons === 0) return alSoltar(e);
    const dx = e.clientX - g.x0;
    if (g.paso === null) {
      const rumbo = rumboDelGesto(dx, e.clientY - g.y0);
      if (rumbo === null) return;
      if (rumbo === "vertical") {
        gestoRef.current = null;
        return;
      }
      huboArrastre.current = true;
      const paso = dx < 0 ? 1 : -1;
      const destino = destinoDe(paso);
      if (destino === null) {
        gestoRef.current = null;
        return;
      }
      g.paso = paso;
      e.currentTarget.setPointerCapture(e.pointerId);
      alDespegar?.();
      // Con «reducir movimiento» no hay hoja que siga al dedo: se decide al soltar.
      if (!sinMovimiento()) despegar(paso, destino, g);
    }
    if (e.timeStamp > g.t) g.v = (e.clientX - g.x) / (e.timeStamp - g.t);
    g.x = e.clientX;
    g.t = e.timeStamp;
    g.giro = delDedo(entre((-g.paso * dx) / g.ancho));
    g.mover?.();
  }

  function alSoltar(e: PointerEvent<HTMLDivElement>) {
    const g = gestoRef.current;
    if (!g || e.pointerId !== g.id) return;
    gestoRef.current = null;
    if (g.paso === null) return;
    // Si el dedo se quedó quieto antes de levantarse, no hay latigazo. Un gesto
    // que el navegador se queda (`pointercancel`) nunca pasa la hoja.
    const velocidad = e.timeStamp - g.t > 100 ? 0 : -g.paso * g.v;
    g.pasa = e.type !== "pointercancel" && pasaLaHoja(-g.paso * (g.x - g.x0), velocidad, g.ancho);
    if (sinMovimiento()) {
      if (g.pasa) pasar(g.paso);
      return;
    }
    g.soltar?.();
  }

  useLayoutEffect(() => {
    const elMes = mesRef.current;
    const molde = moldeRef.current;
    const sombra = sombraRef.current;
    if (!vuelo || !elMes || !molde || !sombra) return;
    const { gesto } = vuelo;
    const adelante = vuelo.paso > 0;
    // El taco se mide con el mes que había al tocar la flecha, como en el modelo:
    // para adelante la hoja de abajo ya es la nueva, así que se le cambia su alto
    // por el de la que vuela (dos meses pueden tener distinta cantidad de semanas).
    const altoDelTaco = adelante
      ? elMes.offsetHeight - (paginaRef.current?.offsetHeight ?? 0) + molde.offsetHeight
      : elMes.offsetHeight;
    const hoja = armarHojaQueVuela(molde, altoDelTaco);
    // `giro`: 0 = todavía no se pasó nada; 1 = ya está el mes de destino.
    const poner = (giro: number) => ponerCuadro(hoja, sombra, adelante ? giro : 1 - giro);
    poner(gesto?.giro ?? 0);
    elMes.appendChild(hoja.raiz);
    let reloj = 0;
    let pedido = 0;
    const volar = (desdeGiro: number, hastaGiro: number, dura: number) => {
      const llega = hastaGiro === 1 ? vuelo.destino : vuelo.origen;
      const alRotulo = () => {
        setMesDelRotulo(llega);
        setCambiando(false);
      };
      reloj = window.setTimeout(alRotulo, Math.min(470, dura));
      const arranque = performance.now();
      pedido = requestAnimationFrame(function cuadro() {
        const x = entre((performance.now() - arranque) / dura);
        poner(desdeGiro + (hastaGiro - desdeGiro) * x);
        if (x < 1) {
          pedido = requestAnimationFrame(cuadro);
          return;
        }
        // Llegó: la hoja de abajo pasa a ser la del mes que queda en el mismo cuadro
        // en que se saca la que voló (la limpieza de este efecto), sin parpadeo.
        flushSync(() => {
          setMes(llega);
          alRotulo();
          setVuelo(null);
        });
      });
    };
    if (!gesto) volar(0, 1, DURA);
    else {
      gesto.mover = () => poner(gesto.giro);
      gesto.soltar = () => {
        const hasta = gesto.pasa ? 1 : 0;
        if (gesto.pasa) setCambiando(true);
        volar(gesto.giro, hasta, Math.max(250, DURA * Math.abs(hasta - gesto.giro)));
      };
      // Se soltó antes de que la hoja estuviera armada (un latigazo).
      if (gesto.pasa !== null) gesto.soltar();
    }
    return () => {
      cancelAnimationFrame(pedido);
      window.clearTimeout(reloj);
      if (gesto) gesto.mover = gesto.soltar = undefined;
      hoja.raiz.remove();
      sombra.style.opacity = "0";
      pasando.current = false;
    };
  }, [vuelo]);

  return {
    mes,
    mesDelRotulo,
    cambiando,
    vuelo,
    pasar,
    enElAire: () => pasando.current,
    mesRef,
    paginaRef,
    moldeRef,
    sombraRef,
    gestos: {
      onPointerDown: alApoyar,
      onPointerMove: alMover,
      onPointerUp: alSoltar,
      onPointerCancel: alSoltar,
      onClickCapture: (e: MouseEvent<HTMLDivElement>) => {
        // `detail` 0: el «clic» del teclado, que no viene de un arrastre.
        if (!huboArrastre.current || e.detail === 0) return;
        huboArrastre.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    },
  };
}

/** El taco dibujado. `children` es la hoja del mes; `molde`, la misma, quieta. */
export function Taco({
  taco,
  etiqueta,
  molde,
  children,
}: {
  taco: ReturnType<typeof usePasarHoja>;
  etiqueta: string;
  molde: (mes: string) => ReactNode;
  children: (mes: string) => ReactNode;
}) {
  const { mes, vuelo, mesRef, paginaRef, moldeRef, sombraRef, gestos } = taco;
  return (
    <section className={estilos.almanaque} aria-label={etiqueta}>
      <div className={estilos.mes} ref={mesRef} {...gestos}>
        <div className={estilos.anillas} aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} />
          ))}
        </div>
        <div className={estilos.pagina} ref={paginaRef} data-mes={mes}>
          {children(mes)}
        </div>
        <div className={estilos.recorte} aria-hidden="true">
          <div className={estilos.sombraCaida} ref={sombraRef} />
        </div>
        <div className={estilos.velo} aria-hidden="true" />
        {/* El molde de la hoja que vuela: de acá se copian las tiras. */}
        <div className={cn(estilos.pagina, estilos.molde)} ref={moldeRef} aria-hidden="true" inert>
          {vuelo && molde(vuelo.mes)}
        </div>
      </div>
    </section>
  );
}
