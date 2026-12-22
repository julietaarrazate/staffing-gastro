"use client";

import Image from "next/image";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { PEDIDO, PERFILES, TURNOS, distancia } from "./datos";
import { Tilde } from "./iconos";

type Perfil = (typeof PERFILES)[number];
type Turno = (typeof TURNOS)[number];

/** Hasta cuánto crece una tarjeta al pasar por el centro. */
const CRECE = 1.42;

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
 * La fila de tarjetas que pasa alrededor de la frase de `DosLados`
 * (2026-12-21, pedido de Abril: el efecto de la portada de antiwebslop.com en
 * lugar de los dos planos del barrio; 2026-12-22, pedido de Julieta: las
 * tarjetas derechas, más llenas y a distancia fija de la frase, como en esa
 * portada). Con el scroll la fila cruza de derecha a izquierda; cada tarjeta,
 * al acercarse al centro, sube o baja (una y una) y crece. El borde que mira a
 * la frase queda siempre a `hueco` de ella: la tarjeta crece hacia afuera.
 *
 * Cada tarjeta tiene dos caras: de un lado, lo que ve el local (el pedido, la
 * comanda, quién se postula); del otro, un turno publicado. La pastilla de
 * `DosLados` las da vuelta en el lugar (`data-pase-lados`), sin mover el
 * scroll. Es decoración: el mismo contenido está escrito como lista en cada
 * lado, para el lector de pantalla y para quien entra sin JavaScript.
 *
 * Las medidas se toman una vez (y al cambiar el tamaño) y en cada cuadro sólo
 * se escriben `transform`. La fila sigue al scroll con un poco de inercia,
 * así la rueda del mouse no la hace saltar. Con «reducir movimiento», o en
 * una pantalla muy baja (un celular acostado), no hay recorrido: las tarjetas
 * quedan quietas, en grilla, debajo de la frase (la misma condición está en `globals.css`).
 */
export default function Pasada() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fila = ref.current;
    const pista = fila?.closest<HTMLElement>(".pase-pasada");
    const escena = pista?.querySelector<HTMLElement>(".pase-pasada-fijo");
    const centro = pista?.querySelector<HTMLElement>(".pase-pasada-centro");
    if (!fila || !pista || !escena || !centro) return;
    // La misma condición que fija la escena en `globals.css`.
    const conRecorrido = window.matchMedia("(prefers-reduced-motion: no-preference) and (min-height: 520px)");
    const cuerpos = Array.from(fila.querySelectorAll<HTMLElement>(".pase-cuerpo"));
    const ultima = cuerpos.length - 1;
    const m = { lado: 0, paso: 0, ancho: 0, largo: 0, borde: 0, carril: 0, crece: 1, alcance: 0, llano: 0, radio: 0 };
    let cuadro = 0;
    let antes = 0;
    /** Qué tarjeta (con decimales) está en el centro de la pantalla. */
    let actual: number | null = null;

    // Antes y después de quedar fija, la fila anda más lento: así la sección no entra ni se va vacía.
    const deseada = () => {
      const s = -pista.getBoundingClientRect().top;
      const bajado = s < 0 ? s * 0.2 : s > m.largo ? m.largo + (s - m.largo) * 0.2 : s;
      return m.borde + ((ultima - 2 * m.borde) * bajado) / m.largo;
    };
    const pintar = (n: number) => {
      fila.style.transform = `translate3d(${(m.ancho / 2 - m.lado / 2 - n * m.paso).toFixed(1)}px, 0, 0)`;
      cuerpos.forEach((c, i) => {
        const d = Math.abs(i - n) * m.paso;
        const cerca = d < m.alcance ? Math.cos((Math.PI * d) / (2 * m.alcance)) ** 2 : 0;
        const s = 1 + (m.crece - 1) * cerca;
        // Mientras pasa por el ancho de la frase va pegada a su carril; más afuera vuelve a la línea del medio.
        const q = Math.min(1, Math.max(0, (d - m.llano) / (m.radio - m.llano)));
        const y = (i % 2 ? 1 : -1) * (m.carril + (m.lado * s) / 2) * (1 - q * q * (3 - 2 * q));
        c.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${s.toFixed(4)})`;
      });
    };
    const andar = (ahora: number) => {
      const meta = deseada();
      const pasaron = Math.min(50, Math.max(0, ahora - antes) || 16);
      antes = ahora;
      actual = actual === null || Math.abs(meta - actual) > 5 ? meta : actual + (meta - actual) * (1 - Math.exp(-pasaron / 70));
      if (Math.abs(meta - actual) < 0.002) actual = meta;
      pintar(actual);
      cuadro = actual === meta ? 0 : requestAnimationFrame(andar);
    };
    const pedir = () => {
      if (cuadro || !conRecorrido.matches) return;
      const r = pista.getBoundingClientRect();
      if (r.top > 1.2 * window.innerHeight || r.bottom < -0.2 * window.innerHeight) return;
      antes = performance.now();
      cuadro = requestAnimationFrame(andar);
    };
    const medir = () => {
      if (!conRecorrido.matches) {
        cancelAnimationFrame(cuadro);
        cuadro = 0;
        [fila, ...cuerpos].forEach((el) => el.style.removeProperty("transform"));
        return;
      }
      const alto = escena.clientHeight;
      const medio = centro.offsetHeight / 2;
      const hueco = window.innerWidth <= 860 ? 28 : 34;
      m.ancho = escena.clientWidth;
      m.lado = cuerpos[0].offsetWidth;
      m.paso = m.lado + (parseFloat(getComputedStyle(fila).columnGap) || 0);
      m.largo = pista.offsetHeight - alto;
      m.borde = Math.min(2, m.ancho / m.paso / 4);
      m.carril = medio + hueco;
      // Crece lo que entra entre la frase y el borde de la pantalla (arriba está el encabezado). `offsetTop` es el centro de la frase.
      const eje = centro.offsetTop;
      m.crece = Math.max(0.78, Math.min(CRECE, (eje - m.carril - 76) / m.lado, (alto - eje - m.carril - 16) / m.lado));
      m.alcance = Math.max(m.ancho * 0.42, m.lado * 1.7);
      m.llano = centro.offsetWidth / 2 + m.lado * 0.45;
      m.radio = m.llano + m.lado * 2;
      actual = deseada();
      pintar(actual);
    };

    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    conRecorrido.addEventListener("change", medir);
    const ro = new ResizeObserver(medir);
    ro.observe(escena);
    ro.observe(centro);
    return () => {
      cancelAnimationFrame(cuadro);
      window.removeEventListener("scroll", pedir);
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
