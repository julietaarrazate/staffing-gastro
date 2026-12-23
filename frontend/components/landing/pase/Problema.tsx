"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent } from "react";
import { cn } from "@/lib/cn";
import { LIBRES } from "./datos";
import { useEnVista } from "./useEnVista";

const PREGUNTA = "¿Y ahora a quién llamás?";
/** Cuánto hay que bajar, en pantallas, para que el mensaje termine de achicarse. El resto de `--recorrido` (`globals.css`) queda armado. */
const SE_ACHICA = 0.8;
/** Lucía contesta sola la primera vez, así se entiende que las caras se tocan: cuándo entra y cuánto se queda. */
const EJEMPLO = { espera: 1700, dura: 3200 };

/** A qué altura va cada fila, en partes del alto y desde la pregunta: dos arriba y dos abajo. */
const FILAS = { chica: [-0.39, -0.225, 0.225, 0.385], ancha: [-0.4, -0.225, 0.225, 0.4] };
/**
 * El mosaico: qué va en cada lugar, `[columna, fila]`. `chica`, en una pantalla vertical; `ancha`, en una horizontal. Lo
 * que tiene una sola aparece sólo ahí. Una persona de `LIBRES` se toca; una foto o un dibujo, no. El lugar del centro,
 * debajo de la pregunta, es el de Martín. Todas las fotos ya las usa otra parte de la landing.
 */
const LUGARES: { que: string; foto?: string; chica?: [number, number]; ancha: [number, number] }[] = [
  { que: "diego", chica: [-0.5, 0], ancha: [-0.5, 0] },
  { que: "abril", chica: [0.5, 0], ancha: [0.5, 0] },
  { que: "copa", foto: "cierre/dibujo-copa", chica: [-1, 1], ancha: [-1.5, 0] },
  { que: "pizza", foto: "cierre/pizza", ancha: [1.5, 0] },
  { que: "raul", ancha: [-2, 1] },
  { que: "delantal", foto: "cierre/dibujo-delantal", ancha: [-1, 1] },
  { que: "lucia", chica: [0, 1], ancha: [0, 1] },
  { que: "comandas", foto: "cierre/comandas", chica: [-1, 2], ancha: [1, 1] },
  { que: "nahuel", ancha: [2, 1] },
  { que: "parrilla", foto: "cierre/parrilla", chica: [1, 1], ancha: [-2, 2] },
  { que: "sofia", chica: [0.5, 3], ancha: [-1, 2] },
  { que: "campana", foto: "cierre/dibujo-campana", chica: [1, 2], ancha: [1, 2] },
  { que: "brindis", foto: "cierre/brindis", ancha: [2, 2] },
  { que: "vasos", foto: "turnos/vasos", ancha: [-1.5, 3] },
  { que: "julian", chica: [-0.5, 3], ancha: [-0.5, 3] },
  { que: "comanda", foto: "cierre/dibujo-comanda", ancha: [0.5, 3] },
  { que: "coctelera", foto: "turnos/coctelera", ancha: [1.5, 3] },
];

const tramo = (desde: number, hasta: number, x: number) => Math.max(0, Math.min(1, (x - desde) / (hasta - desde)));
const suave = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2);

/** La flecha en tiza: sale de la respuesta y llega al borde de la tarjeta que mira a la pregunta. Por ahí no hay otra en el medio. */
function trazarFlecha(escena: HTMLElement, tarjeta: HTMLElement, respuesta: HTMLElement) {
  const marco = escena.getBoundingClientRect();
  const t = tarjeta.getBoundingClientRect();
  const r = respuesta.getBoundingClientRect();
  const cx = r.left + r.width / 2 - marco.left;
  const cy = r.top + r.height / 2 - marco.top;
  const x = t.left + t.width / 2 - marco.left - cx;
  const y = t.top + t.height / 2 - marco.top - cy;
  const lado = Math.sign(y);
  const hacia = Math.sign(Math.round(x)) || 1;
  const deCostado = Math.abs(x) > r.width / 2 + t.width * 0.2;
  const fin = { x: cx + x, y: cy + y - lado * (t.height / 2 + 9) };
  const ini = deCostado ? { x: cx + hacia * (r.width / 2 + 14), y: cy } : { x: fin.x - hacia * t.width * 0.2, y: cy + lado * (r.height / 2 + 3) };
  const curva = deCostado ? { x: fin.x, y: ini.y } : { x: ini.x - hacia * t.width * 0.08, y: (ini.y + fin.y) / 2 };
  const angulo = Math.atan2(fin.y - curva.y, fin.x - curva.x);
  const punta = (giro: number) => `${(fin.x - 15 * Math.cos(angulo + giro)).toFixed(1)} ${(fin.y - 15 * Math.sin(angulo + giro)).toFixed(1)}`;
  const f = (p: { x: number; y: number }) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  return [`M${f(ini)}Q${f(curva)} ${f(fin)}`, `M${punta(0.6)}L${f(fin)}L${punta(-0.6)}`];
}

/**
 * El problema antes de la solución: el mensaje que le llega al local un viernes a la noche ocupa la pantalla entera. Al
 * bajar se achica hasta ser una tarjeta más, con el nombre de Martín tachado, y alrededor aparece toda la gente que está
 * libre, con la pregunta en el medio. Al tocar una cara, la pregunta se convierte en la respuesta: «Lucía, a 4
 * cuadras», en tiza y con una flecha. Cada persona contesta con un dato distinto (idea de Julieta, 2026-12-23).
 *
 * Con movimiento, la escena queda fija mientras el mensaje se achica: lo mueve el scroll, sin animación propia, y subiendo
 * se deshace. Sin JavaScript, con «reducir movimiento» o en una ventana muy baja no hay nada fijo: el mensaje, y debajo
 * el mosaico ya armado. Eso lo decide `globals.css`, así la página no cambia de alto al cargar.
 */
export default function Problema() {
  const { ref, enVista } = useEnVista<HTMLElement>(0, "0px 0px -55% 0px");
  const escena = useRef<HTMLDivElement>(null);
  const respuesta = useRef<HTMLParagraphElement>(null);
  const [espera, setEspera] = useState(false);
  const [elegida, setElegida] = useState<string | null>(null);
  const [flecha, setFlecha] = useState<string[]>([]);
  // Desde que alguien toca una cara, el ejemplo ya no hace falta.
  const toco = useRef(false);
  const enfocada = useRef<Element | null>(null);
  const persona = LIBRES.find((p) => p.id === elegida);

  useEffect(() => {
    if (ref.current && "IntersectionObserver" in window && ref.current.getBoundingClientRect().top >= window.innerHeight) setEspera(true);
  }, [ref]);

  const dibujarFlecha = useCallback(() => {
    const tarjeta = escena.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    setFlecha(tarjeta && respuesta.current ? trazarFlecha(escena.current!, tarjeta, respuesta.current) : []);
  }, []);

  useLayoutEffect(() => {
    const pista = ref.current!;
    const caja = escena.current!;
    // Si la escena queda fija lo decide `globals.css`: acá sólo se mira.
    const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
    let fija = false;
    let cuadro = 0;
    let antes = -1;
    let ejemplo: "falta" | "corre" | "hecho" = "falta";
    let reloj: ReturnType<typeof setTimeout> | undefined;
    /** Armado y en pantalla: quien pasó de largo todavía no vio el ejemplo. */
    const aLaVista = () => antes === 1 && pista.getBoundingClientRect().bottom >= caja.clientHeight * 0.9;
    const mostrarEjemplo = () => {
      if (ejemplo !== "falta" || toco.current || !aLaVista()) return;
      ejemplo = "corre";
      reloj = setTimeout(() => {
        if (toco.current || !aLaVista()) {
          ejemplo = "falta";
          return;
        }
        setElegida("lucia");
        reloj = setTimeout(() => {
          ejemplo = "hecho";
          if (!toco.current) setElegida(null);
        }, EJEMPLO.dura);
      }, EJEMPLO.espera);
    };
    const pintar = () => {
      cuadro = 0;
      if (!fija) {
        ["--mensaje", "--gente", "--texto", "--hora"].forEach((v) => caja.style.removeProperty(v));
        caja.dataset.paso = "pregunta";
        antes = -1;
        return;
      }
      const q = tramo(0, caja.clientHeight * SE_ACHICA, -pista.getBoundingClientRect().top);
      if (q === antes) return mostrarEjemplo();
      antes = q;
      const poner = (v: string, n: number) => caja.style.setProperty(v, n.toFixed(4));
      poner("--mensaje", suave(tramo(0, 0.86, q)));
      poner("--gente", suave(tramo(0.12, 0.9, q)));
      poner("--texto", 1 - tramo(0.5, 0.74, q));
      poner("--hora", 1 - tramo(0.05, 0.3, q));
      const paso = q > 0.7 ? "pregunta" : "mensaje";
      if (caja.dataset.paso !== paso) {
        caja.dataset.paso = paso;
        if (paso === "mensaje") {
          setElegida(null);
          // Se cortó a la mitad: cuenta como no visto.
          if (ejemplo === "corre") {
            clearTimeout(reloj);
            ejemplo = "falta";
          }
        }
      }
      // Si la tarjeta elegida se movió, la flecha la sigue.
      if (paso === "pregunta" && caja.dataset.elige !== undefined) dibujarFlecha();
      mostrarEjemplo();
    };
    const pedir = () => {
      cuadro ||= requestAnimationFrame(pintar);
    };
    const medir = () => {
      fija = getComputedStyle(caja).position === "sticky";
      antes = -1;
      setElegida(null);
      pintar();
    };
    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    menosMovimiento.addEventListener("change", medir);
    // La flecha está dibujada para una medida: si cambia, se suelta la cara elegida.
    let ancho = caja.clientWidth;
    let alto = caja.clientHeight;
    const ro = new ResizeObserver(() => {
      if (caja.clientWidth === ancho && caja.clientHeight === alto) return;
      ancho = caja.clientWidth;
      alto = caja.clientHeight;
      medir();
    });
    ro.observe(caja);
    return () => {
      cancelAnimationFrame(cuadro);
      clearTimeout(reloj);
      window.removeEventListener("scroll", pedir);
      menosMovimiento.removeEventListener("change", medir);
      ro.disconnect();
    };
  }, [ref, dibujarFlecha]);

  useLayoutEffect(dibujarFlecha, [elegida, dibujarFlecha]);

  /**
   * Con el teclado se puede llegar a una cara antes de que el mosaico esté armado: la página baja hasta ahí. Al tocarla
   * no hace falta, y al volver de otra ventana el navegador le devuelve el foco a la misma: tampoco se mueve nada.
   */
  const alEnfocar = ({ currentTarget: cara }: FocusEvent) => {
    const volvio = enfocada.current === cara;
    enfocada.current = cara;
    if (!volvio && cara.matches(":focus-visible")) bajarAlMosaico();
  };

  const bajarAlMosaico = () => {
    const pista = ref.current!;
    const caja = escena.current!;
    if (getComputedStyle(caja).position !== "sticky") return;
    const falta = caja.clientHeight * SE_ACHICA + pista.getBoundingClientRect().top;
    if (falta > 0) window.scrollBy({ top: Math.ceil(falta), behavior: "instant" });
  };

  return (
    <section ref={ref} id="problema" aria-labelledby="problema-titulo" data-nav="oscuro" className="pase-mosaico relative z-10 w-full bg-pase-fondo text-white">
      <div ref={escena} data-paso="mensaje" data-elige={persona ? "" : undefined} className="pase-mosaico-escena">
        <div data-chat={espera ? (enVista ? "corre" : "espera") : undefined} className="pase-mosaico-mensaje">
          {/* El delantal de Martín, colgado: sigue ahí cuando el mensaje ya es una tarjeta. */}
          <picture className="pase-mosaico-foto">
            {/* El mismo corte que «Pantalla horizontal» en `globals.css`. */}
            <source media="(min-aspect-ratio: 1/1) and (min-width: 30em)" srcSet="/landing/pase/delantal-ancha.webp" />
            <img src="/landing/pase/delantal-alta.webp" alt="" loading="lazy" decoding="async" draggable={false} />
          </picture>
          <p className="pase-mosaico-hora">Viernes, 20:46</p>
          <div className="pase-mosaico-dicho">
            <p>
              <b>Martín, mozo</b> Perdón, <br />
              hoy no llego
            </p>
            <span aria-hidden="true" className="pase-mosaico-puntos">
              <i />
              <i />
              <i />
            </span>
          </div>
        </div>
        <div className="pase-mosaico-gente">
          <div className="pase-mosaico-centro">
            <h2 id="problema-titulo" aria-label={PREGUNTA} className="pase-tiza">
              {PREGUNTA.split(" ").map((palabra, i) => (
                <span key={i}>
                  <span data-palabra style={{ "--i": i } as CSSProperties}>
                    {palabra}
                  </span>{" "}
                </span>
              ))}
            </h2>
            {/* Lo mismo que dice el nombre de cada botón: no hace falta leerlo dos veces. */}
            <p ref={respuesta} key={elegida} aria-hidden="true" className="pase-tiza pase-mosaico-respuesta">
              {persona && (
                <>
                  <span>{persona.nombre},</span> <span>{persona.dato}</span>
                </>
              )}
            </p>
          </div>
          {LUGARES.map(({ que, foto, chica, ancha }) => {
            const quien = LIBRES.find((p) => p.id === que);
            const lugar = {
              "--x": chica?.[0],
              "--y": chica && FILAS.chica[chica[1]],
              "--x-ancha": ancha[0],
              "--y-ancha": FILAS.ancha[ancha[1]],
            } as CSSProperties;
            const clase = cn("pase-mosaico-tarjeta", !chica && "pase-mosaico-solo-ancha", (ancha[1] === 0 || ancha[1] === 3) && "pase-mosaico-de-afuera");
            // eslint-disable-next-line @next/next/no-img-element
            const imagen = <img src={`/landing/pase/${quien?.foto ?? foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />;
            if (!quien)
              return (
                <span key={que} style={lugar} className={cn(clase, foto?.includes("dibujo") && "pase-mosaico-dibujo")}>
                  {imagen}
                </span>
              );
            return (
              <button
                key={que}
                type="button"
                style={lugar}
                aria-label={`${quien.nombre}, ${quien.puesto}, ${quien.dato}`}
                aria-pressed={elegida === que}
                onFocus={alEnfocar}
                onBlur={(e) => {
                  // Si se fue a otra ventana sigue siendo el elemento activo.
                  if (document.activeElement !== e.currentTarget) enfocada.current = null;
                }}
                onClick={() => {
                  // Con el foco en una cara que el mensaje tapa, Enter primero la muestra.
                  if (escena.current?.dataset.paso === "mensaje") bajarAlMosaico();
                  // Tocar a Lucía mientras contesta sola la deja elegida.
                  setElegida(elegida === que && toco.current ? null : que);
                  toco.current = true;
                }}
                className={clase}
              >
                {imagen}
              </button>
            );
          })}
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
          <p aria-hidden="true" className="pase-mosaico-ayuda">
            Tocá una cara
          </p>
        </div>
        <svg key={`flecha-${elegida}`} aria-hidden="true" className="pase-mosaico-flecha">
          {flecha.map((d, i) => (
            <path key={i} pathLength={1} d={d} />
          ))}
        </svg>
      </div>
    </section>
  );
}
