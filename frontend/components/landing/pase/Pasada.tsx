"use client";

import Image from "next/image";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { PEDIDO, PERFILES, TURNOS, distancia } from "./datos";
import { Tilde } from "./iconos";

type Perfil = (typeof PERFILES)[number];
type Turno = (typeof TURNOS)[number];

/** Lo que cada tarjeta gira, fijo: ninguna queda derecha y ninguna se mueve sola. */
const GIROS = [1.7, -2.8, 2.1, -2.9, 0.7, -1.8, 2.4, -0.6, -2.2, 1.3];
/** Cuánto crece una tarjeta al pasar por el centro. */
const CRECE = 0.36;

function Persona({ de }: { de: Perfil }) {
  return (
    <div className="pase-mini">
      <span className="pase-mini-cab">
        <span className="pase-mini-foto">
          <Image src={`/landing/${de.foto}.webp`} alt="" fill sizes="96px" className="object-cover" />
        </span>
        <b>{de.nombre}</b>
      </span>
      <small>
        {de.puesto} · {de.nota ? `${de.nota} en ${de.turnos} turnos` : "primer turno"}
      </small>
      <span className="pase-mini-dato">{distancia(de.metros)}</span>
    </div>
  );
}

function Publicado({ de }: { de: Turno }) {
  return (
    <div className="pase-mini">
      <b>{de.puesto}</b>
      <small>
        {de.local}
        <br />
        {de.cuando}
      </small>
      <span className="pase-mini-pago pase-letra-comanda">{de.pago}</span>
      <span className="pase-mini-dato">{distancia(de.metros)}</span>
    </div>
  );
}

const Pin = () => (
  <svg viewBox="0 0 24 32" aria-hidden>
    <path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.6 12 32 12 32s12-11.4 12-20.1C24 5.3 18.6 0 12 0Zm0 16.4a4.6 4.6 0 1 1 0-9.2 4.6 4.6 0 0 1 0 9.2Z" />
  </svg>
);

/** El lado de quien busca personal, en diez tarjetas: lo que pide, quién se postula y cómo termina. */
const DEL_LOCAL: { que: ReactNode; clase?: string }[] = [
  { que: <p className="pase-mini-dicho pase-tiza">«{PEDIDO.split(",")[0]}»</p> },
  {
    que: (
      <div className="pase-mini pase-mini-comanda pase-letra-comanda">
        <span>Comanda · Tu bar</span>
        <b>Mozo</b>
        <small>
          Hoy, de 21 a 2 h
          <br />
          $70.000
        </small>
      </div>
    ),
  },
  { que: <Persona de={PERFILES[0]} /> },
  {
    que: (
      <div className="pase-mini pase-mini-medio">
        <span className="pase-mini-tilde">
          <Tilde />
        </span>
        <b>Identidad verificada</b>
      </div>
    ),
  },
  { que: <Persona de={PERFILES[1]} /> },
  {
    que: (
      <div className="pase-mini-pin">
        <Pin />
        <span>{distancia(PERFILES[2].metros)}</span>
      </div>
    ),
    clase: "pase-cara-mapa",
  },
  { que: <Persona de={PERFILES[2]} /> },
  {
    que: (
      <div className="pase-mini pase-mini-medio">
        <span className="pase-mini-nota">{PERFILES[0].nota}</span>
        <small>en {PERFILES[0].turnos} turnos</small>
      </div>
    ),
  },
  { que: <Persona de={PERFILES[3]} /> },
  { que: <span className="pase-mini-sello">¡Oído!</span> },
];

/**
 * La fila de tarjetas que pasa por detrás de la frase de `DosLados`
 * (2026-12-21, pedido de Abril: el efecto de la portada de antiwebslop.com en
 * lugar de los dos planos del barrio). Con el scroll la fila cruza de derecha
 * a izquierda; cada tarjeta, al acercarse al centro, sube o baja (una y una)
 * y crece, así la fila se abre alrededor de la frase y se vuelve a cerrar.
 *
 * Cada tarjeta tiene dos caras: de un lado, lo que ve el local (el pedido, la
 * comanda, quién se postula); del otro, un turno publicado. La pastilla de
 * `DosLados` las da vuelta (`data-pase-lados`). Es decoración: el mismo
 * contenido está escrito como lista en cada lado, para el lector de pantalla
 * y para quien entra sin JavaScript.
 *
 * Las medidas se toman una vez (y al cambiar el tamaño) y en cada cuadro sólo
 * se escriben `transform` y dos variables. Con «reducir movimiento» no hay
 * recorrido: las tarjetas quedan quietas, en grilla, debajo de la frase.
 */
export default function Pasada() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fila = ref.current;
    const pista = fila?.closest<HTMLElement>(".pase-pasada");
    const centro = pista?.querySelector<HTMLElement>(".pase-pasada-centro");
    if (!fila || !pista || !centro) return;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)");
    const lugares = Array.from(fila.children) as HTMLElement[];
    const m = { lado: 0, paso: 0, ancho: 0, llano: 0, radio: 0, pico: 0, crece: CRECE };
    let cuadro = 0;

    const pintar = () => {
      cuadro = 0;
      if (quieto.matches) return;
      const r = pista.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (r.bottom < -vh || r.top > 2 * vh) return;
      // Empieza a entrar medio alto de pantalla antes de que la escena quede fija y termina cuando se suelta.
      const avance = Math.min(1, Math.max(0, (0.5 * vh - r.top) / (r.height - 0.5 * vh)));
      const x = vw + (0.2 * vw - m.ancho - vw) * avance;
      fila.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      lugares.forEach((l, i) => {
        const d = Math.abs(x + i * m.paso + m.lado / 2 - vw / 2);
        const k = d < m.llano ? 1 : d < m.radio ? Math.cos((Math.PI * (d - m.llano)) / (2 * (m.radio - m.llano))) ** 2 : 0;
        l.style.setProperty("--y", `${((i % 2 ? 1 : -1) * m.pico * k).toFixed(1)}px`);
        l.style.setProperty("--s", (1 + m.crece * k).toFixed(3));
      });
    };
    const medir = () => {
      if (quieto.matches) {
        fila.style.transform = "";
        lugares.forEach((l) => {
          l.style.removeProperty("--y");
          l.style.removeProperty("--s");
        });
        return;
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const medio = centro.offsetHeight / 2;
      m.lado = lugares[0].offsetWidth;
      m.paso = m.lado + (parseFloat(getComputedStyle(fila).columnGap) || 0);
      m.ancho = lugares.length * m.paso - (m.paso - m.lado);
      // Mientras pasa por el ancho de la frase, la tarjeta va arriba o abajo del todo: si no, la pisa.
      m.llano = centro.offsetWidth / 2 + 40;
      m.radio = Math.max(m.llano + 300, Math.min(760, vw * 0.52));
      // Crece lo que entra entre la frase y el borde de la pantalla (arriba está el encabezado).
      m.crece = Math.max(0, Math.min(CRECE, (vh / 2 - medio - 64) / m.lado - 1));
      const media = (m.lado * (1 + m.crece)) / 2;
      m.pico = Math.max(medio + media + 28, Math.min(vh * 0.32, vh / 2 - media - 8));
      pintar();
    };
    const pedir = () => {
      if (!cuadro) cuadro = requestAnimationFrame(pintar);
    };

    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", medir);
    quieto.addEventListener("change", medir);
    const ro = new ResizeObserver(medir);
    ro.observe(centro);
    return () => {
      cancelAnimationFrame(cuadro);
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", medir);
      quieto.removeEventListener("change", medir);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={ref} aria-hidden className="pase-pasada-fila">
      {DEL_LOCAL.map((c, i) => (
        <div key={i} className="pase-lugar" style={{ "--giro": `${GIROS[i]}deg`, "--espera": `${i * 45}ms` } as CSSProperties}>
          <div className="pase-cuerpo">
            <div className={cn("pase-cara pase-cara-local", c.clase)}>{c.que}</div>
            <div className="pase-cara pase-cara-trabajo">
              <Publicado de={TURNOS[i]} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
