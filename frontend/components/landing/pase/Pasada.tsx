"use client";

import Image from "next/image";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { PEDIDO, PERFILES, TURNOS } from "./datos";
import type { Lado } from "./estadoLado";
import { Tilde } from "./iconos";

type Perfil = (typeof PERFILES)[number];
type Turno = (typeof TURNOS)[number];

/** Hasta cuánto crece una tarjeta al pasar por el centro. Es también el tamaño en que está dibujada (`globals.css`). */
const CRECE = 1.42;
/** El aire entre la frase y la tarjeta que le pasa justo por encima. En una pantalla baja, se achica antes que la tarjeta. */
const AIRE = 28;
const AIRE_BAJA = 14;
/** La parte de la bandeja, arriba y abajo, que está vacía: puede pasar por detrás del encabezado o del borde sin que se corte el contenido. */
const BORDE = 0.23;
/** Las palabras sí se rozan, como en la referencia: hasta cuántos píxeles se les mete una tarjeta por detrás. */
const ROCE = 9;
/** Desde que se fue la última de un lado hasta que asoma la primera del otro, en pasos: queda sola la frase nueva, ya en su color (el mismo valor que en `globals.css`). */
const HUECO = 1;
/** Entre la frase y los botones, al final (el mismo valor que en `globals.css`). */
const BAJO_LA_FRASE = 28;
/** La ola: vale 1 en el centro y baja suave hasta 0 en `alcance`. Con más `punta`, la cresta es más ancha. */
const ola = (d: number, alcance: number, punta = 1) => (d >= alcance ? 0 : Math.cos((Math.PI / 2) * (d / alcance) ** punta) ** 2);

/** Una persona: la cara ocupa casi media tarjeta. Se alternan el lado y el fondo. */
const Persona = ({ de, className }: { de: Perfil; className?: string }) => (
  <div className={cn("pase-mini pase-mini-persona", className)}>
    <span className="pase-mini-foto">
      <Image src={`/landing/${de.foto}.webp`} alt="" fill sizes="128px" className="object-cover" />
    </span>
    <span className="pase-mini-texto">
      <b>{de.nombre}</b>
      <small>{de.puesto}</small>
      <small>{de.turnos ? `${de.turnos} turnos` : "Primer turno"}</small>
    </span>
  </div>
);

/** Una foto a sangre, apagada abajo para que se lea lo que lleva encima. */
const Foto = ({ de, children }: { de: string; children: ReactNode }) => (
  <div className="pase-mini pase-mini-llena">
    <Image src={`/landing/pase/turnos/${de}.webp`} alt="" fill sizes="220px" className="object-cover" />
    {children}
  </div>
);

/** Un dato solo, enorme, y abajo qué es. */
const Grande = ({ que, pie, className }: { que: string; pie: string; className?: string }) => (
  <div className={cn("pase-mini pase-mini-medio", className)}>
    <span className="pase-mini-nota">{que}</span>
    <small>{pie}</small>
  </div>
);

const Listo = ({ que, className }: { que: string; className?: string }) => (
  <div className={cn("pase-mini pase-mini-medio", className)}>
    <span className="pase-mini-tilde">
      <Tilde />
    </span>
    <b>{que}</b>
  </div>
);

/** Un turno publicado: con foto, el puesto y el pago; sin foto, el pago en grande. */
const Publicado = ({ de }: { de: Turno }) =>
  de.ve === "negro" || de.ve === "blanco" ? (
    <div className={cn("pase-mini pase-mini-turno", de.ve === "negro" && "pase-mini-negro")}>
      <b>{de.puesto}</b>
      <span className="pase-mini-pago">{de.pago}</span>
    </div>
  ) : (
    <Foto de={de.ve}>
      <b>{de.puesto}</b>
      <small>{de.pago}</small>
    </Foto>
  );

/** Las siete tarjetas de cada lado. Las del local cuentan un pedido de punta a punta; las otras son turnos publicados. */
const TARJETAS: Record<Lado, ReactNode[]> = {
  local: [
    <Foto key="dicho" de="botellas">
      <span className="pase-mini-dicho pase-tiza">«{PEDIDO.split(",")[0]}»</span>
    </Foto>,
    <div key="comanda" className="pase-mini pase-mini-comanda pase-letra-comanda">
      <span>Comanda</span>
      <b>Mozo</b>
      <small>Hoy, de 21 a 2 h</small>
    </div>,
    <Persona key="lucia" de={PERFILES[0]} />,
    <Listo key="identidad" que="Identidad verificada" />,
    <Persona key="diego" de={PERFILES[1]} className="pase-mini-negro pase-mini-al-reves" />,
    <Grande key="postulados" que={String(PERFILES.length)} pie="se postularon" className="pase-mini-negro" />,
    <div key="oido" className="pase-mini pase-mini-sello">
      <span>¡Oído!</span>
    </div>,
  ],
  trabajo: TURNOS.map((t, i) => <Publicado key={i} de={t} />),
};

/** Es decoración: lo mismo está escrito como lista en cada lado, para el lector de pantalla. */
export function Fila({ de }: { de: Lado }) {
  return (
    <div aria-hidden className="pase-pasada-fila">
      {TARJETAS[de].map((que, i) => (
        <div key={i} className="pase-lugar">
          <div className="pase-cuerpo">
            <div className="pase-cara">{que}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Las tarjetas que pasan alrededor de la frase de `DosLados`, con el
 * efecto de la portada de antiwebslop.com (2026-12-21, pedido de Abril;
 * 2026-12-22, pedido de Julieta: igual al de esa portada, medido cuadro por
 * cuadro). La frase llega sola; recién ahí entra la primera tarjeta por la
 * derecha, a la altura de la frase. Cada una sube o baja (una y una) en arco,
 * crece al pasar por el centro y vuelve a la línea del medio antes de irse por
 * la izquierda. Pasan todas y la frase queda sola otra vez.
 *
 * Son catorce: primero las siete del lado `primero`; cuando se fue la última
 * cambian la frase y el color (`alCambiar`), y recién ahí vuelven las siete del
 * otro, de izquierda a derecha. Los dos lados se ven sin tocar nada (Julieta,
 * 2026-12-23) y nunca juntos: en fila, los turnos entraban cuando la frase
 * todavía hablaba del local (Julieta, 2026-12-24).
 *
 * El arco es el de la referencia, y las tarjetas rozan las puntas de la frase
 * por detrás igual que ahí. Si se le meten de más, o si dos vecinas se tocan,
 * se le ensancha la cresta lo justo; el de arriba y el de abajo, por separado.
 * En un celular no hay lugar para un arco: van en dos carriles, arriba y abajo.
 *
 * Las medidas se toman una vez (y al cambiar el tamaño) y en cada cuadro sólo
 * se escriben `transform`. La fila va pegada al scroll, sin inercia: avanza
 * `--ritmo` píxeles por cada uno que se baja. No hay recorrido con «reducir
 * movimiento», en una pantalla muy baja (un celular acostado) ni cuando la letra
 * es tan grande que no entran la frase, las tarjetas y los botones: ahí van los
 * dos lados quietos, uno debajo del otro y cada uno en su color. Lo decide
 * `decidir` y lo dice `data-recorrido`, que es lo que mira `globals.css`.
 */
export function usePasada(ref: RefObject<HTMLDivElement | null>, primero: Lado, alCambiar: (cual: Lado) => void) {
  const ordenar = useRef<(cual: Lado) => void>(null);
  const primeroAhora = useRef(primero);

  useLayoutEffect(() => {
    const pista = ref.current;
    const escena = pista?.querySelector<HTMLElement>(".pase-pasada-fijo");
    const boton = pista?.querySelector<HTMLElement>(".pase-pasada-boton");
    if (!pista || !escena || !boton) return;
    const conRecorrido = window.matchMedia("(prefers-reduced-motion: no-preference) and (min-height: 520px)");
    const frases = Array.from(pista.querySelectorAll<HTMLElement>(".pase-pasada-frase"));
    const deLado = (cual: Lado) => Array.from(pista.querySelectorAll<HTMLElement>(`[data-lado="${cual}"] .pase-cuerpo`));
    const grupos = { local: deLado("local"), trabajo: deLado("trabajo") };
    const mitad = grupos.local.length;
    /** En el orden en que pasan. */
    let orden: [Lado, Lado] = ["local", "trabajo"];
    let cuerpos: HTMLElement[] = [];
    let aLaVista: Lado | undefined;
    /** Los dos arcos, el de arriba y el de abajo. */
    const arcos = [-1, 1].map((signo) => ({ signo, alcance: 1, punta: 1 }));
    type Arco = (typeof arcos)[number];
    const m = { ancho: 0, lado: 0, paso: 1, ritmo: 1, dibujo: 1, crece: 1, cerca: 1, carril: 0, cresta: 0, enCarriles: false };
    let cuadro = 0;

    const mostrar = (cual: Lado) => {
      if (cual === aLaVista) return;
      aLaVista = cual;
      alCambiar(cual);
    };
    const tamano = (d: number) => 1 + (m.crece - 1) * ola(d, m.cerca);
    /** A qué distancia de la línea del medio va una tarjeta que está a `d` del centro. */
    const altura = (d: number, a: Arco) => a.signo * (m.enCarriles ? m.carril + (m.lado * tamano(d)) / 2 : m.cresta * ola(d, a.alcance, a.punta));

    const pintar = () => {
      cuadro = 0;
      // Cuánto avanzaron. La primera asoma cuando la frase ya está llegando a su lugar.
      const va = -pista.getBoundingClientRect().top * m.ritmo;
      const entra = m.ancho * 0.36;
      /** A esta distancia del centro, una tarjeta ya no se ve. */
      const afuera = (m.ancho + m.lado) / 2;
      const seFueron = entra + (mitad - 1) * m.paso + afuera;
      const vuelven = seFueron + HUECO * m.paso;
      cuerpos.forEach((c, i) => {
        const x = i < mitad ? entra + i * m.paso - va : va - vuelven - (i - mitad) * m.paso - afuera;
        const d = Math.abs(x);
        c.style.transform = `translate3d(${(m.ancho / 2 + x).toFixed(1)}px, ${altura(d, arcos[i % 2]).toFixed(1)}px, 0) scale(${(tamano(d) / m.dibujo).toFixed(4)})`;
      });
      mostrar(va < seFueron ? orden[0] : orden[1]);
    };
    const pedir = () => {
      if (cuadro || pista.dataset.recorrido !== "si") return;
      const r = pista.getBoundingClientRect();
      if (r.top > 1.2 * window.innerHeight || r.bottom < -0.2 * window.innerHeight) return;
      cuadro = requestAnimationFrame(pintar);
    };
    ordenar.current = (cual) => {
      orden = cual === "local" ? ["local", "trabajo"] : ["trabajo", "local"];
      cuerpos = orden.flatMap((l) => grupos[l]);
      if (pista.dataset.recorrido === "si") pintar();
    };
    const quieta = () => {
      cancelAnimationFrame(cuadro);
      cuadro = 0;
      pista.dataset.recorrido = "no";
      cuerpos.forEach((el) => el.style.removeProperty("transform"));
      // Los botones quedan debajo del segundo, en su color.
      mostrar("trabajo");
    };
    const decidir = () => {
      if (!conRecorrido.matches) return quieta();
      // Se mide como queda con recorrido; si no entra, vuelve a estar quieta antes de que se llegue a ver.
      pista.dataset.recorrido = "si";
      const estilo = getComputedStyle(pista);
      const alto = escena.clientHeight;
      const medio = Math.max(...frases.map((f) => f.offsetHeight)) / 2;
      // `offsetTop` es el centro de la frase. El lugar que hay a cada lado: arriba está el encabezado.
      const eje = frases[0].offsetTop;
      const lugar = Math.min(eje - 72, alto - eje - 2);
      // Las dos frases, renglón por renglón y desde el eje: la tarjeta puede pasar por al lado de uno corto.
      const renglones = frases.flatMap((f) => {
        const caja = f.getBoundingClientRect();
        const x = caja.left + caja.width / 2;
        const y = caja.top + caja.height / 2;
        const texto = document.createRange();
        texto.selectNodeContents(f.querySelector("h2")!);
        return Array.from(texto.getClientRects(), (r) => ({ mitad: Math.max(r.right - x, x - r.left), arriba: r.top - y, abajo: r.bottom - y }));
      });
      const masAncha = Math.max(...renglones.map((r) => r.mitad));
      m.ancho = escena.clientWidth;
      m.lado = cuerpos[0].parentElement!.offsetWidth;
      m.dibujo = cuerpos[0].offsetWidth / m.lado;
      m.paso = m.lado + (parseFloat(getComputedStyle(cuerpos[0].closest(".pase-pasada-fila")!).columnGap) || 0);
      m.ritmo = parseFloat(estilo.getPropertyValue("--ritmo")) || 1.5;
      m.carril = medio + Math.max(AIRE_BAJA, Math.min(AIRE, lugar - medio - m.lado * CRECE));
      m.crece = Math.min(CRECE, (lugar - m.carril) / (m.lado * (1 - BORDE)));
      const botonEntra = medio + BAJO_LA_FRASE + boton.offsetHeight + 16 <= alto - eje && boton.scrollWidth <= m.ancho - 16;
      if (m.crece < 0.78 || !botonEntra) return quieta();
      // Dónde se acomodan los botones al final.
      pista.style.setProperty("--medio", `${medio}px`);
      // Con tope: en un monitor ancho, si empiezan a crecer desde más lejos se rozan antes de separarse.
      m.cerca = Math.min(m.ancho * 0.42, 590);
      const alCentro = (m.lado * m.crece) / 2;
      m.cresta = Math.max(m.carril + alCentro, Math.min(alto * 0.34, 340, lugar - alCentro * (1 - 2 * BORDE)));
      const pisa = (a: Arco) => {
        for (let d = 0; ; d += 4) {
          const mitad = (m.lado * tamano(d)) / 2;
          if (d - mitad > masAncha) return false;
          const y = altura(d, a);
          if (renglones.some((r) => Math.min(r.mitad - (d - mitad), Math.min(y + mitad, r.abajo) - Math.max(y - mitad, r.arriba)) > ROCE)) return true;
        }
      };
      /** Si una tarjeta y la que sigue, que va por el otro arco, se tocan mientras se abren. */
      const seRozan = (a: Arco) => {
        for (let x = 0; x < m.ancho; x += 4) {
          const [d, otra] = [x, Math.abs(x - m.paso)];
          const lado = (m.lado * (tamano(d) + tamano(otra))) / 2;
          if (lado > m.paso && Math.abs(altura(d, a)) + Math.abs(altura(otra, a)) < lado + 2) return true;
        }
        return false;
      };
      m.enCarriles = false;
      for (const a of arcos) {
        let ancha = 0;
        do {
          a.alcance = m.ancho * (0.42 + 0.16 * ancha);
          a.punta = 1 + 3 * ancha;
          ancha += 0.02;
        } while ((pisa(a) || seRozan(a)) && ancha <= 1);
      }
      if (arcos.some(pisa)) {
        m.enCarriles = true;
        m.cerca = m.ancho * 0.67;
      }
      pintar();
    };
    const medir = () => {
      // El alto se sostiene mientras se mide: si no, a quien está más abajo se le corre la página.
      pista.style.minHeight = `${pista.offsetHeight}px`;
      decidir();
      pista.style.minHeight = "";
    };
    // Con recorrido avisa el `ResizeObserver`; quieta, su alto no depende de la pantalla y no se entera.
    const alCambiarElTamano = () => {
      if (pista.dataset.recorrido === "no") medir();
    };

    ordenar.current(primeroAhora.current);
    // Con `/#trabajar`, el navegador ya bajó hasta donde estaba: debajo del otro lado. Al quedar fija, los dos empiezan arriba.
    const ancla = pista.querySelector(".pase-pasada-lado:target");
    const enElAncla = ancla && Math.abs(ancla.getBoundingClientRect().top) < 4;
    medir();
    if (enElAncla && pista.dataset.recorrido === "si") window.scrollBy({ top: pista.getBoundingClientRect().top, behavior: "instant" });
    let vivo = true;
    document.fonts?.ready.then(() => vivo && medir());
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", alCambiarElTamano);
    conRecorrido.addEventListener("change", medir);
    // Las fotos se piden un rato antes de llegar: si esperan a que la tarjeta asome por el costado, entra vacía.
    const seAcerca = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        pista.querySelectorAll("img").forEach((img) => (img.loading = "eager"));
        seAcerca.disconnect();
      },
      { rootMargin: "75% 0px" }
    );
    seAcerca.observe(pista);
    const ro = new ResizeObserver(medir);
    ro.observe(escena);
    frases.forEach((f) => ro.observe(f));
    return () => {
      vivo = false;
      cancelAnimationFrame(cuadro);
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", alCambiarElTamano);
      conRecorrido.removeEventListener("change", medir);
      seAcerca.disconnect();
      ro.disconnect();
    };
  }, [ref, alCambiar]);

  useLayoutEffect(() => {
    primeroAhora.current = primero;
    ordenar.current?.(primero);
  }, [primero]);
}
