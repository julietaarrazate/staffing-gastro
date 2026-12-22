"use client";

import Image from "next/image";
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { PEDIDO, PERFILES, TURNOS, distancia } from "./datos";
import { Tilde } from "./iconos";

type Perfil = (typeof PERFILES)[number];
type Turno = (typeof TURNOS)[number];

/** Hasta cuánto crece una tarjeta al pasar por el centro. Es también el tamaño en que está dibujada (`globals.css`). */
const CRECE = 1.42;
/** El aire entre la frase y la tarjeta que le pasa justo por encima, y el mínimo con las que pasan por sus puntas. */
const AIRE = 28;
const AIRE_PUNTAS = 20;
/** Entre la pastilla y el botón, al final (el mismo valor que en `globals.css`). */
const BAJO_LA_PASTILLA = 28;
/** La ola: vale 1 en el centro y baja suave hasta 0 en `alcance`. Con más `punta`, la cresta es más ancha. */
const ola = (d: number, alcance: number, punta = 1) => (d >= alcance ? 0 : Math.cos((Math.PI / 2) * (d / alcance) ** punta) ** 2);

const Persona = ({ de }: { de: Perfil }) => (
  <div className="pase-mini pase-mini-persona">
    <span className="pase-mini-foto">
      <Image src={`/landing/${de.foto}.webp`} alt="" fill sizes="128px" className="object-cover" />
    </span>
    <span className="pase-mini-texto">
      <b>{de.nombre}</b>
      <small>{de.puesto}</small>
      <small>
        {de.nota ? (
          <>
            {de.nota} en
            <br />
            {de.turnos} turnos
          </>
        ) : (
          "Primer turno"
        )}
      </small>
      <small className="pase-mini-distancia">{distancia(de.metros)}</small>
    </span>
  </div>
);

/** Los turnos van en tres fondos que se alternan: negro, blanco y el riel de comandas. */
const FONDOS = ["pase-mini-negro", "", "pase-mini-riel"];

const Publicado = ({ de, i }: { de: Turno; i: number }) => (
  <div className={cn("pase-mini pase-mini-turno", FONDOS[i % 3], i % 2 === 1 && "pase-mini-riel-dos")}>
    <b>{de.puesto}</b>
    <span className="pase-mini-pago pase-letra-comanda">{de.pago}</span>
    <small>{de.cuando}</small>
    <small className="pase-mini-distancia">{distancia(de.metros)}</small>
  </div>
);

const Pin = () => (
  <svg viewBox="0 0 24 32" aria-hidden>
    <path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.6 12 32 12 32s12-11.4 12-20.1C24 5.3 18.6 0 12 0Zm0 16.4a4.6 4.6 0 1 1 0-9.2 4.6 4.6 0 0 1 0 9.2Z" />
  </svg>
);

/**
 * El lado de quien busca personal, en diez tarjetas. Las pares van arriba de la frase (el pedido y quiénes se
 * postulan) y las impares, abajo (la comanda, lo que se sabe de cada persona y cómo termina).
 */
const DEL_LOCAL: ReactNode[] = [
  <p key="dicho" className="pase-mini pase-mini-riel pase-mini-dicho pase-tiza">«{PEDIDO.split(",")[0]}»</p>,
  <div key="comanda" className="pase-mini pase-mini-comanda pase-letra-comanda">
    <span>Comanda</span>
    <b>Mozo</b>
    <small>
      Hoy, de 21 a 2 h
      <br />
      $70.000
    </small>
  </div>,
  <Persona key="lucia" de={PERFILES[0]} />,
  <div key="identidad" className="pase-mini pase-mini-medio">
    <span className="pase-mini-tilde">
      <Tilde />
    </span>
    <b>Identidad verificada</b>
  </div>,
  <Persona key="diego" de={PERFILES[1]} />,
  <div key="mapa" className="pase-mini pase-mini-mapa">
    <Pin />
    <span>{distancia(PERFILES[2].metros)}</span>
  </div>,
  <Persona key="abril" de={PERFILES[2]} />,
  <div key="nota" className="pase-mini pase-mini-medio">
    <span className="pase-mini-nota">{PERFILES[0].nota}</span>
    <small>en {PERFILES[0].turnos} turnos</small>
  </div>,
  <Persona key="julian" de={PERFILES[3]} />,
  <div key="oido" className="pase-mini pase-mini-sello">
    <span>¡Oído!</span>
  </div>,
];

/**
 * La fila de tarjetas que pasa alrededor de la frase de `DosLados`, con el
 * efecto de la portada de antiwebslop.com (2026-12-21, pedido de Abril;
 * 2026-12-22, pedido de Julieta: igual al de esa portada, medido cuadro por
 * cuadro). La frase llega sola; recién ahí entra la primera tarjeta por la
 * derecha, a la altura de la frase. Cada una sube o baja (una y una) en arco,
 * crece al pasar por el centro y vuelve a la línea del medio antes de irse por
 * la izquierda. Pasan todas y la frase queda sola otra vez.
 *
 * El arco es el de la referencia; si la frase es ancha se le ensancha la
 * cresta lo justo para que ninguna tarjeta la pise. En un celular no hay lugar
 * para un arco: las tarjetas van en dos carriles, arriba y abajo.
 *
 * Cada tarjeta tiene dos caras: de un lado, lo que ve el local (el pedido, la
 * comanda, quién se postula); del otro, un turno publicado. La pastilla de
 * `DosLados` las da vuelta en el lugar (`data-pase-lados`), sin mover el
 * scroll. Es decoración: el mismo contenido está escrito como lista en cada
 * lado, para el lector de pantalla y para quien entra sin JavaScript.
 *
 * Las medidas se toman una vez (y al cambiar el tamaño) y en cada cuadro sólo
 * se escriben `transform`. La fila va pegada al scroll, sin inercia: avanza
 * `--ritmo` píxeles por cada uno que se baja. No hay recorrido con «reducir
 * movimiento», en una pantalla muy baja (un celular acostado) ni cuando la letra
 * es tan grande que no entran la frase, las tarjetas y el botón: ahí las tarjetas
 * quedan quietas, en grilla, debajo de la frase. Lo decide `decidir` y lo dice
 * `data-recorrido`, que es lo que mira `globals.css`.
 */
export default function Pasada() {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const fila = ref.current;
    const pista = fila?.closest<HTMLElement>(".pase-pasada");
    const escena = pista?.querySelector<HTMLElement>(".pase-pasada-fijo");
    const centro = pista?.querySelector<HTMLElement>(".pase-pasada-centro");
    const boton = pista?.querySelector<HTMLElement>(".pase-pasada-boton");
    if (!fila || !pista || !escena || !centro || !boton) return;
    const conRecorrido = window.matchMedia("(prefers-reduced-motion: no-preference) and (min-height: 520px)");
    const cuerpos = Array.from(fila.querySelectorAll<HTMLElement>(".pase-cuerpo"));
    const titulos = Array.from(centro.querySelectorAll("h2"));
    const m = { ancho: 0, lado: 0, paso: 1, ritmo: 1, dibujo: 1, crece: 1, cerca: 1, carril: 0, cresta: 0, alcance: 1, punta: 1, enCarriles: false };
    let cuadro = 0;

    const tamano = (d: number) => 1 + (m.crece - 1) * ola(d, m.cerca);
    /** A qué distancia de la línea del medio va una tarjeta que está a `d` del centro. */
    const altura = (d: number) => (m.enCarriles ? m.carril + (m.lado * tamano(d)) / 2 : m.cresta * ola(d, m.alcance, m.punta));

    const pintar = () => {
      cuadro = 0;
      // La primera tarjeta asoma por la derecha cuando la frase ya está llegando a su lugar.
      const primera = m.ancho * 0.36 + pista.getBoundingClientRect().top * m.ritmo;
      fila.style.transform = `translate3d(${(m.ancho / 2 - m.lado / 2 + primera).toFixed(1)}px, 0, 0)`;
      cuerpos.forEach((c, i) => {
        const d = Math.abs(primera + i * m.paso);
        const y = (i % 2 ? 1 : -1) * altura(d);
        c.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${(tamano(d) / m.dibujo).toFixed(4)})`;
      });
    };
    const pedir = () => {
      if (cuadro || pista.dataset.recorrido !== "si") return;
      const r = pista.getBoundingClientRect();
      if (r.top > 1.2 * window.innerHeight || r.bottom < -0.2 * window.innerHeight) return;
      cuadro = requestAnimationFrame(pintar);
    };
    const quieta = () => {
      cancelAnimationFrame(cuadro);
      cuadro = 0;
      pista.dataset.recorrido = "no";
      [fila, ...cuerpos].forEach((el) => el.style.removeProperty("transform"));
    };
    const decidir = () => {
      if (!conRecorrido.matches) return quieta();
      // Se mide como queda con recorrido; si no entra, vuelve a estar quieta antes de que se llegue a ver.
      pista.dataset.recorrido = "si";
      const estilo = getComputedStyle(fila);
      const alto = escena.clientHeight;
      const medio = centro.offsetHeight / 2;
      // `offsetTop` es el centro de la frase. El lugar que hay a cada lado: arriba está el encabezado.
      const eje = centro.offsetTop;
      const lugar = Math.min(eje - 76, alto - eje - 16);
      // El renglón más largo de las dos frases, no la caja: la tarjeta puede pasar por al lado del texto.
      const texto = Math.max(
        ...titulos.map((h) => {
          const r = document.createRange();
          r.selectNodeContents(h);
          return r.getBoundingClientRect().width / 2;
        })
      );
      m.ancho = escena.clientWidth;
      m.lado = cuerpos[0].parentElement!.offsetWidth;
      m.dibujo = cuerpos[0].offsetWidth / m.lado;
      m.paso = m.lado + (parseFloat(estilo.columnGap) || 0);
      m.ritmo = parseFloat(estilo.getPropertyValue("--ritmo")) || 1.5;
      m.carril = medio + AIRE;
      m.crece = Math.min(CRECE, (lugar - m.carril) / m.lado);
      if (m.crece < 0.78 || medio + BAJO_LA_PASTILLA + boton.offsetHeight + 16 > alto - eje) return quieta();
      // Dónde se acomoda el botón al final.
      pista.style.setProperty("--medio", `${medio}px`);
      // Con tope: en un monitor muy ancho, si empiezan a crecer desde más lejos se rozan antes de separarse.
      m.cerca = Math.min(m.ancho * 0.42, 800);
      const alCentro = (m.lado * m.crece) / 2;
      m.cresta = Math.max(m.carril + alCentro, Math.min(alto * 0.34, 340, lugar - alCentro));
      const pisa = () => {
        for (let d = 0; ; d += 6) {
          const mitad = (m.lado * tamano(d)) / 2;
          if (d - mitad > texto + AIRE_PUNTAS) return false;
          if (altura(d) - mitad < medio + AIRE_PUNTAS) return true;
        }
      };
      m.enCarriles = false;
      let ancha = 0;
      do {
        m.alcance = m.ancho * (0.42 + 0.16 * ancha);
        m.punta = 1 + 3 * ancha;
        ancha += 0.02;
      } while (pisa() && ancha <= 1);
      if (pisa()) {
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
    const alCambiar = () => {
      if (pista.dataset.recorrido === "no") medir();
    };

    medir();
    let vivo = true;
    document.fonts?.ready.then(() => vivo && medir());
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", alCambiar);
    conRecorrido.addEventListener("change", medir);
    const ro = new ResizeObserver(medir);
    ro.observe(escena);
    ro.observe(centro);
    return () => {
      vivo = false;
      cancelAnimationFrame(cuadro);
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", alCambiar);
      conRecorrido.removeEventListener("change", medir);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={ref} aria-hidden className="pase-pasada-fila">
      {DEL_LOCAL.map((que, i) => (
        <div key={i} className="pase-lugar" style={{ "--espera": `${i * 45}ms` } as CSSProperties}>
          <div className="pase-cuerpo">
            <div className="pase-cara pase-cara-local">{que}</div>
            <div className="pase-cara pase-cara-trabajo">
              <Publicado de={TURNOS[i]} i={i} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
