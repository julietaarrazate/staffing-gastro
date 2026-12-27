"use client";

// El almanaque de vencimientos de «Servicios»: un taco de hojas blancas con
// anillas sobre negro, con las fichas de cada servicio en el día en que
// vence, y abajo los próximos. Es el modelo que aprobó Julieta (2026-12-26)
// pasado a la app; los estilos van al lado, en el `.module.css`.
//
// React arma los datos y la estructura. La hoja que se pasa NO es de React:
// son tiras copiadas del mes (`cloneNode`) que un guion mueve a mano cuadro
// por cuadro, igual que en el modelo. Qué día vence cada cosa lo manda el
// backend (`fechas`); acá no se calcula ninguna repetición.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button, EmptyState } from "@/components/ui";
import { CalendarIcon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { pasaLaHoja, rumboDelGesto } from "@/lib/gesto-hoja";
import { useEscapeLayer } from "@/lib/use-escape-layer";
import {
  DIAS_DE_LA_SEMANA,
  cadaCuanto,
  cuandoVence,
  diaCorto,
  diaLargo,
  enCentavos,
  grillaDelMes,
  mesDe,
  mesMas,
  nombreDelDia,
  nombreDelMes,
  proximosPorMes,
  resumenDelMes,
  textoImporte,
  textoTotales,
  totalesPorMoneda,
  vencimientosDelMes,
  type ResumenDelMes,
  type Vencimiento,
} from "@/lib/servicios";
import { DibujoDeServicio, marcaDe } from "./iconos-servicios";
import estilos from "./AlmanaqueVencimientos.module.css";

/** Nombre del servicio → su clave del catálogo, para saber qué ícono lleva. */
export type ClavesDeServicios = Record<string, string>;

const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const importeDe = (v: Vencimiento) => {
  const centavos = enCentavos(v.importe);
  return centavos === null ? null : textoImporte(centavos, v.moneda);
};

/** El ícono de un servicio. El tamaño lo pone quien la usa. */
export function Ficha({ servicio, claves, z, className }: { servicio: string; claves: ClavesDeServicios; z?: number; className?: string }) {
  const marca = marcaDe(claves[servicio]);
  return (
    <span
      aria-hidden="true"
      className={cn(estilos.ficha, marca.arriba === "#ffffff" && estilos.clara, className)}
      style={{ "--a1": marca.arriba, "--a2": marca.abajo, color: marca.tinta, zIndex: z } as CSSProperties}
    >
      <DibujoDeServicio marca={marca} nombre={servicio} />
    </span>
  );
}

function Tilde({ className }: { className?: string }) {
  return (
    <svg className={className} data-tilde="" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Flecha({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

/**
 * La hoja de un mes: la cabecera con las flechas, los días de la semana y la
 * grilla. Se dibuja dos veces: la de verdad y, mientras se pasa de mes, el
 * molde quieto del que se copian las tiras (sin `alPasar` ni `alTocarDia`).
 */
function HojaDelMes({
  mes,
  hoy,
  desde,
  hasta,
  vencimientos,
  claves,
  elegido = null,
  deAbajo = false,
  alPasar,
  alTocarDia,
  children,
}: {
  mes: string;
  hoy: string;
  desde: string;
  hasta: string;
  vencimientos: Vencimiento[];
  claves: ClavesDeServicios;
  elegido?: string | null;
  deAbajo?: boolean;
  alPasar?: (paso: 1 | -1) => void;
  alTocarDia?: (fecha: string, boton: HTMLElement) => void;
  children?: ReactNode;
}) {
  const porDia = vencimientosDelMes(vencimientos, mes);
  return (
    <>
      <div className={estilos.cabeza}>
        <h3>
          {mayuscula(nombreDelMes(mes))} <span>{mes.slice(0, 4)}</span>
        </h3>
        <div className={estilos.flechas}>
          <button type="button" aria-label="Mes anterior" disabled={mes <= mesDe(desde)} onClick={() => alPasar?.(-1)}>
            <Flecha d="M15 5l-7 7 7 7" />
          </button>
          <button type="button" aria-label="Mes siguiente" disabled={mes >= mesDe(hasta)} onClick={() => alPasar?.(1)}>
            <Flecha d="M9 5l7 7-7 7" />
          </button>
        </div>
      </div>
      {/* Cada día con vencimientos dice su día de la semana en su nombre: esta fila es sólo para quien mira. */}
      <div className={estilos.semana} aria-hidden="true">
        {DIAS_DE_LA_SEMANA.map((dia) => (
          <span key={dia}>{dia.slice(0, 3).toLowerCase()}</span>
        ))}
      </div>
      <div className={estilos.dias}>
        {grillaDelMes(mes).map((celda, i) => {
          const delDia = celda.fuera ? [] : (porDia[celda.fecha] ?? []);
          const pasado = !celda.fuera && celda.fecha < hoy;
          // Lo que no se repite y ya pasó no se da por pagado (la app no sabe
          // si se pagó): su día no va apagado ni con tilde.
          const vencido = pasado && delDia.some((v) => v.repite === "no");
          const esHoy = !celda.fuera && celda.fecha === hoy;
          const abierto = elegido === celda.fecha;
          const clases = cn(
            estilos.dia,
            celda.fuera && estilos.fuera,
            pasado && estilos.pasado,
            esHoy && estilos.hoy,
            pasado && delDia.length > 0 && !vencido && estilos.pagado,
            abierto && estilos.elegido,
            abierto && deAbajo && estilos.deAbajo
          );
          if (delDia.length === 0) {
            return (
              // Los días de otro mes sólo completan la semana: no se leen.
              <div key={i} className={clases} aria-hidden={celda.fuera || undefined} aria-current={esHoy ? "date" : undefined}>
                <span className={estilos.n}>{celda.dia}</span>
                {esHoy && <span className="sr-only"> (hoy)</span>}
              </div>
            );
          }
          return (
            <button
              key={i}
              type="button"
              className={clases}
              data-fecha={celda.fecha}
              aria-label={`${nombreDelDia(celda.fecha, delDia.length)}${esHoy ? ", hoy" : vencido ? ", ya venció" : pasado ? ", ya pasó" : ""}`}
              aria-expanded={abierto}
              aria-current={esHoy ? "date" : undefined}
              onClick={(e) => alTocarDia?.(celda.fecha, e.currentTarget)}
            >
              <span className={estilos.n}>{celda.dia}</span>
              <span className={estilos.pila}>
                {delDia.slice(0, 2).map((v, j) => (
                  <Ficha key={v.id} servicio={v.servicio} claves={claves} z={3 - j} />
                ))}
                <span className={estilos.num}>{celda.dia}</span>
                {pasado && !vencido && <Tilde className={estilos.tilde} />}
              </span>
            </button>
          );
        })}
        {children}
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

/** Lo que dice arriba del taco: cuántos vencimientos tiene el mes que se ve. */
function Rotulo({ mes, resumen }: { mes: string; resumen: ResumenDelMes }) {
  const { cuando, cuantos, sinImporte, totales } = resumen;
  const nombre = nombreDelMes(mes);
  if (cuantos === 0) {
    const verbo = cuando === "pasado" ? "no tuviste" : cuando === "este" ? "no te queda" : "no tenés";
    return (
      <p className={estilos.rotulo}>
        En {nombre} {verbo} <b>ningún vencimiento</b>
      </p>
    );
  }
  const verbo = cuando === "pasado" ? "tuviste" : cuando === "este" ? (cuantos === 1 ? "te queda" : "te quedan") : "tenés";
  return (
    <p className={estilos.rotulo}>
      En {nombre} {verbo} <b>{cuantos === 1 ? "1 vencimiento" : `${cuantos} vencimientos`}</b>
      {totales.length > 0 && sinImporte > 0 && ` (${sinImporte} sin importe)`}
      {/* En el celular el total está arriba, al lado del título: el «por» no va. */}
      {totales.length > 0 && <span className={estilos.por}> por</span>}
    </p>
  );
}

/** El total del mes, **un número por moneda**: pesos y dólares nunca se suman. */
function Montos({ resumen }: { resumen: ResumenDelMes }) {
  const { cuantos, totales } = resumen;
  return (
    <div className={cn(estilos.montos, totales.length > 1 && estilos.dos)}>
      {totales.map((total) => (
        <div key={total.moneda} className={estilos.monto} data-moneda={total.moneda}>
          <b>{textoImporte(total.centavos, total.moneda)}</b>
          <span>{total.moneda === "USD" ? "en dólares" : "en pesos"}</span>
        </div>
      ))}
      {totales.length === 0 && (
        <div className={estilos.monto}>
          <b>{cuantos === 0 ? "Nada" : "Sin importe"}</b>
          <span>{cuantos === 0 ? "para pagar" : cuantos === 1 ? "es un recordatorio" : "son recordatorios"}</span>
        </div>
      )}
    </div>
  );
}

type Tarjeta = { fecha: string; abajo: boolean; ox: number; top: number | null; bottom: number | null };

/**
 * El bloque negro: cuánto hay que pagar en el mes que se ve y el taco del
 * almanaque. Tocar un día con fichas despliega su tarjeta; tocar un renglón
 * abre ese vencimiento para editarlo (`alEditar`).
 */
export default function AlmanaqueVencimientos({
  hoy,
  desde,
  hasta,
  vencimientos,
  claves,
  alEditar,
}: {
  /** El día de hoy en Argentina, como lo manda el backend (no el reloj del navegador). */
  hoy: string;
  /** El almanaque se mueve sólo entre estos dos días. */
  desde: string;
  hasta: string;
  vencimientos: Vencimiento[];
  claves: ClavesDeServicios;
  alEditar: (vencimiento: Vencimiento) => void;
}) {
  // El mes de la hoja de abajo y el del rótulo: el rótulo cambia a mitad del giro.
  const [mes, setMes] = useState(() => mesDe(hoy));
  const [mesDelRotulo, setMesDelRotulo] = useState(mes);
  const [cambiando, setCambiando] = useState(false);
  // La hoja que está volando: qué mes lleva dibujado, de cuál sale y a cuál se
  // va, y el dedo que la lleva (`null` si salió de una flecha).
  const [vuelo, setVuelo] = useState<{ paso: 1 | -1; mes: string; origen: string; destino: string; gesto: Gesto | null } | null>(null);
  // El día desplegado. `tarjeta` guarda el último, para que no se vacíe mientras se cierra.
  const [abierto, setAbierto] = useState<string | null>(null);
  const [tarjeta, setTarjeta] = useState<Tarjeta | null>(null);
  const [entra, setEntra] = useState(false);

  const pasando = useRef(false);
  const gestoRef = useRef<Gesto | null>(null);
  // Un arrastre no es un toque: el clic que el navegador manda al soltar se descarta.
  const huboArrastre = useRef(false);
  const mesRef = useRef<HTMLDivElement>(null);
  const paginaRef = useRef<HTMLDivElement>(null);
  const moldeRef = useRef<HTMLDivElement>(null);
  const sombraRef = useRef<HTMLDivElement>(null);
  const tarjetaRef = useRef<HTMLDivElement>(null);

  function cerrar() {
    if (abierto === null) return;
    // Si el foco estaba adentro de la tarjeta, vuelve al día que la abrió.
    if (tarjetaRef.current?.contains(document.activeElement)) {
      mesRef.current?.querySelector<HTMLElement>(`[data-fecha="${abierto}"]`)?.focus({ preventScroll: true });
    }
    setAbierto(null);
    setEntra(false);
  }

  function tocarDia(fecha: string, boton: HTMLElement) {
    // Mientras la hoja está en el aire, los días de abajo son del mes que se
    // va: una tarjeta abierta ahí quedaría colgada sobre el mes nuevo.
    if (pasando.current) return;
    if (abierto === fecha) {
      cerrar();
      return;
    }
    const dias = boton.parentElement;
    if (!dias) return;
    // En las dos primeras filas la tarjeta sale para abajo; en las demás, para arriba.
    const abajo = boton.offsetTop < boton.offsetHeight * 2;
    setTarjeta({
      fecha,
      abajo,
      ox: boton.offsetLeft + boton.offsetWidth / 2,
      top: abajo ? boton.offsetTop + boton.offsetHeight + 3 : null,
      bottom: abajo ? null : dias.offsetHeight - boton.offsetTop + 3,
    });
    setAbierto(fecha);
    setEntra(false);
  }

  // La tarjeta entra desde el día: primero queda cerrada en su lugar nuevo y
  // recién después se abre, para que la transición salga de ahí.
  useLayoutEffect(() => {
    if (abierto === null) return;
    void tarjetaRef.current?.offsetWidth;
    setEntra(true);
    tarjetaRef.current?.focus({ preventScroll: true });
  }, [abierto]);

  // Se cierra con Escape (sólo si no hay un diálogo encima) y tocando afuera.
  useEscapeLayer(abierto !== null, cerrar, 31);
  useEffect(() => {
    if (abierto === null) return;
    const alTocar = (e: MouseEvent) => {
      const donde = e.target instanceof Element ? e.target : null;
      if (donde?.closest(`[data-fecha], .${estilos.desplegado}`)) return;
      setAbierto(null);
      setEntra(false);
    };
    document.addEventListener("click", alTocar);
    return () => document.removeEventListener("click", alTocar);
  }, [abierto]);

  const destinoDe = (paso: 1 | -1) => {
    const destino = mesMas(mes, paso);
    return pasando.current || destino < mesDe(desde) || destino > mesDe(hasta) ? null : destino;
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
    cerrar();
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
      cerrar();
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

  const resumen = resumenDelMes(vencimientos, mesDelRotulo, hoy);
  // Lo que no se repite y ya venció no entra en «te quedan»: se dice aparte,
  // para que «Nada para pagar» no tape algo que sigue sin resolver.
  const vencidos = vencimientos.filter((v) => v.repite === "no" && v.proximo < hoy).length;
  const delDia = tarjeta ? (vencimientosDelMes(vencimientos, mesDe(tarjeta.fecha))[tarjeta.fecha] ?? []) : [];
  const yaPaso = tarjeta !== null && tarjeta.fecha < hoy;
  const comunes = { hoy, desde, hasta, vencimientos, claves };

  return (
    <div className={cn(estilos.negro, abierto !== null && estilos.conAbierto, cambiando && estilos.cambiando)}>
      <div className={estilos.veloPantalla} aria-hidden="true" />
      <h2 className={estilos.tiza}>Vencimientos</h2>
      <div aria-live="polite">
        <Rotulo mes={mesDelRotulo} resumen={resumen} />
        <Montos resumen={resumen} />
        {resumen.cuando === "este" && vencidos > 0 && (
          <p className={cn(estilos.rotulo, estilos.vencidos)}>
            Además hay <b>{vencidos === 1 ? "1 que ya venció" : `${vencidos} que ya vencieron`}</b>: {vencidos === 1 ? "está" : "están"} abajo, en «Próximos».
          </p>
        )}
      </div>

      <section className={estilos.almanaque} aria-label="Almanaque de vencimientos">
        <div
          className={estilos.mes}
          ref={mesRef}
          onPointerDown={alApoyar}
          onPointerMove={alMover}
          onPointerUp={alSoltar}
          onPointerCancel={alSoltar}
          onClickCapture={(e) => {
            // `detail` 0: el «clic» del teclado, que no viene de un arrastre.
            if (!huboArrastre.current || e.detail === 0) return;
            huboArrastre.current = false;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div className={estilos.anillas} aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i} />
            ))}
          </div>
          <div className={estilos.pagina} ref={paginaRef} data-mes={mes}>
            <HojaDelMes {...comunes} mes={mes} elegido={abierto} deAbajo={tarjeta?.abajo} alPasar={pasar} alTocarDia={tocarDia}>
              <div
                ref={tarjetaRef}
                role="dialog"
                aria-label={tarjeta ? diaLargo(tarjeta.fecha) : undefined}
                aria-hidden={abierto === null || undefined}
                inert={abierto === null}
                tabIndex={-1}
                className={cn(estilos.desplegado, tarjeta?.abajo && estilos.abajo, entra && estilos.abierto)}
                style={
                  tarjeta
                    ? ({
                        "--ox": `${tarjeta.ox}px`,
                        top: tarjeta.top === null ? "auto" : `${tarjeta.top}px`,
                        bottom: tarjeta.bottom === null ? "auto" : `${tarjeta.bottom}px`,
                      } as CSSProperties)
                    : undefined
                }
              >
                {tarjeta && (
                  <>
                    <div className={estilos.despCabeza}>
                      <span>{diaLargo(tarjeta.fecha)}</span>
                      <span>{textoTotales(totalesPorMoneda(delDia))}</span>
                    </div>
                    {delDia.map((v, i) => (
                      <button
                        key={v.id}
                        type="button"
                        className={cn(estilos.renglon, yaPaso && v.repite !== "no" && estilos.yaPaso)}
                        style={{ "--i": i } as CSSProperties}
                        onClick={() => {
                          cerrar();
                          alEditar(v);
                        }}
                      >
                        <Ficha servicio={v.servicio} claves={claves} />
                        <span className={estilos.que}>
                          <b>
                            <span className="sr-only">Editar: </span>
                            {v.servicio}
                          </b>
                          <span className={estilos.linea}>
                            {[v.concepto, cadaCuanto(v.repite)].filter(Boolean).join(" · ")}
                            {yaPaso &&
                              (v.repite === "no" ? (
                                " · ya venció"
                              ) : (
                                <>
                                  {" · "}
                                  <Tilde />
                                  ya pasó
                                </>
                              ))}
                          </span>
                        </span>
                        {importeDe(v) && <span className={estilos.precio}>{importeDe(v)}</span>}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </HojaDelMes>
          </div>
          <div className={estilos.recorte} aria-hidden="true">
            <div className={estilos.sombraCaida} ref={sombraRef} />
          </div>
          <div className={estilos.velo} aria-hidden="true" />
          {/* El molde de la hoja que vuela: de acá se copian las tiras. */}
          <div className={cn(estilos.pagina, estilos.molde)} ref={moldeRef} aria-hidden="true" inert>
            {vuelo && <HojaDelMes {...comunes} mes={vuelo.mes} />}
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * «Próximos»: cada vencimiento en su próxima fecha, agrupados por mes, y la
 * acción de la pantalla. Tocar un renglón abre ese vencimiento para editarlo.
 */
export function ProximosVencimientos({
  hoy,
  vencimientos,
  claves,
  alEditar,
  alCargar,
}: {
  hoy: string;
  vencimientos: Vencimiento[];
  claves: ClavesDeServicios;
  alEditar: (vencimiento: Vencimiento) => void;
  alCargar: () => void;
}) {
  return (
    <div className={estilos.proximos}>
      <div className={estilos.proximosCabeza}>
        <h2>Próximos</h2>
        {vencimientos.length > 0 && <p>Llega un mail 30 y 7 días antes de cada fecha; de lo mensual, sólo 7 días antes.</p>}
      </div>
      {vencimientos.length === 0 && (
        <EmptyState
          icon={<CalendarIcon size={22} />}
          title="Todavía no hay vencimientos"
          queHacer="Cargá el dominio, una renovación anual o lo que se paga todos los meses. Llega un mail 30 y 7 días antes."
        />
      )}
      {proximosPorMes(vencimientos, hoy).map((grupo) => (
        <section key={grupo.mes} aria-label={grupo.titulo}>
          <h3 className={estilos.grupo}>{grupo.titulo}</h3>
          <ul>
            {grupo.vencimientos.map((v) => {
              // Lo que no se repite y ya pasó sigue en la lista hasta que se borra, y
              // sigue llamando la atención («Venció hace 3 días», semáforo en rojo):
              // la app no sabe si se pagó, así que no lo da por hecho con un tilde.
              return (
                <li key={v.id}>
                  <button type="button" className={estilos.proximo} onClick={() => alEditar(v)}>
                    <Ficha servicio={v.servicio} claves={claves} />
                    <span className={estilos.que}>
                      <b>
                        <span className="sr-only">Editar: </span>
                        {v.servicio}
                      </b>
                      <span className={estilos.linea}>{[v.concepto, cadaCuanto(v.repite)].filter(Boolean).join(" · ")}</span>
                      <span className={cn(estilos.linea, estilos.fecha)}>
                        {/* En el teléfono se ve la corta; la larga queda para quien no la ve. */}
                        <span className={estilos.larga}>{diaLargo(v.proximo)}</span>
                        <span className={estilos.corta} aria-hidden="true">
                          {diaCorto(v.proximo)}
                        </span>
                        {/* El apuro va con palabras: el fondo oscuro sólo lo subraya. */}
                        <span className={cn(estilos.cuando, v.semaforo !== "rojo" && estilos.lejos)} data-semaforo={v.semaforo}>
                          {cuandoVence(v.dias)}
                        </span>
                      </span>
                      {v.nota && <span className={estilos.linea}>{v.nota}</span>}
                    </span>
                    {importeDe(v) && <span className={estilos.precio}>{importeDe(v)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <Button fullWidth className={estilos.accion} onClick={alCargar}>
        Cargar un vencimiento
      </Button>
    </div>
  );
}
