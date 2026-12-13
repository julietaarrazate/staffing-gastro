"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import Reveal from "./Reveal";

/**
 * PRECIOS. Responde "¿cuánto sale?" una vez que se entendió qué hace.
 *
 * Desde el 2026-12-12 la sección no muestra montos: los planes para
 * comercios se anuncian más adelante (decisión de Julieta). Queda lo que ya
 * está definido: Oído no cobra comisión por turno y es gratis para quien
 * trabaja. El botón lleva al alta de comercio, sin plan: la cuenta del local
 * es la forma de enterarse cuando abran los planes. "Mi plan", dentro de la
 * app, no cambió.
 *
 * La forma sigue siendo la carta de un bodegón (2026-11-18,
 * docs/design-system/direccion-relieve.md): una hoja de papel con doble
 * filete azul hondo, cada renglón como un plato (el nombre en brocha, lo que
 * cuesta y lo que trae) y, al lado, una pizarra que la tiza escribe la
 * primera vez que entra en pantalla. Los platos ya no se eligen: son texto.
 * El óvalo a mano rodea el renglón de los planes, que es la novedad.
 *
 * `data-nosnippet` se queda: la descripción del resultado de Google es la de
 * la portada (`app/page.tsx`), no un recorte de esta sección.
 */

type Plato = { nombre: string; precio: string; detalle: string; destacado?: boolean };

const PLATOS: Plato[] = [
  { nombre: "Comisión por turno", precio: "$0", detalle: "A quien trabaja le pagás directo, como acuerden" },
  { nombre: "Para quien trabaja", precio: "Gratis", detalle: "Se anota, arma su perfil y le llegan los turnos de sus puestos" },
  {
    nombre: "Planes para el local",
    precio: "Pronto",
    detalle: "Creá la cuenta de tu local y te avisamos cuando abran",
    destacado: true,
  },
];

/** El óvalo a mano que rodea el precio del plato destacado. */
function Ovalo() {
  return (
    <svg aria-hidden className="landing-ovalo" viewBox="0 0 100 60" preserveAspectRatio="none">
      <path d="M52 5C80 3 97 14 96 31C95 49 72 57 46 56C19 55 3 45 4 28C5 11 28 4 60 7" />
    </svg>
  );
}

const demora = (segundos: number) => ({ "--t": `${segundos.toFixed(2)}s` }) as CSSProperties;

export default function Precios() {
  // La pizarra sale escrita y quieta del servidor. La tiza la escribe la
  // primera vez que entra en pantalla.
  const [escribe, setEscribe] = useState(false);
  const pizarra = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = pizarra.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        setEscribe(true);
      },
      { threshold: 0.5 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      id="precios"
      aria-labelledby="precios-titulo"
      data-tone="light"
      data-nosnippet=""
      className="landing-sec landing-plano scroll-mt-[var(--lht)]"
    >
      <h2 id="precios-titulo" className="landing-h2 max-w-[14ch]">
        Sin comisión por turno
      </h2>

      <Reveal className="landing-carta-grid">
        <div className="landing-carta">
          <div className="landing-carta-dentro">
            <p className="landing-carta-cab">La carta · lo que cuesta Oído</p>
            <ul>
              {PLATOS.map((p) => (
                <li key={p.nombre}>
                  {/* Los `sr-only` separan nombre, precio y detalle como
                      texto («Comisión por turno: $0. A quien…») sin cambiar
                      nada a la vista. Van fuera del flujo de la grilla. */}
                  <div className="landing-plato" data-destacado={p.destacado ? "" : undefined}>
                    <span className="landing-plato-nombre">{p.nombre}</span>
                    <span className="sr-only">: </span>
                    <span className="landing-plato-precio">
                      {p.precio}
                      {p.destacado && <Ovalo />}
                    </span>
                    <span className="sr-only">. </span>
                    <span className="landing-plato-detalle">{p.detalle}</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="landing-carta-pie">No cobramos cubierto.</p>
          </div>
        </div>

        <div className="landing-cuenta">
          <div ref={pizarra} className={cn("landing-pizarra", escribe && "landing-escribe")}>
            <p className="landing-tiza landing-tiza-chica" style={demora(0)}>
              Hoy marcha
            </p>
            <p className="landing-tiza landing-tiza-nombre" style={demora(0.25)}>
              Planes
            </p>
            <p className="landing-tiza" style={demora(0.5)}>
              se anuncian pronto
            </p>
            <p className="landing-tiza landing-tiza-chica" style={demora(0.75)}>
              comisión por turno: $0
            </p>
          </div>
          <div className="landing-cuenta-alta">
            <Link href="/register?rol=comercio" data-cta="precios-alta" className="landing-btn landing-btn-primario">
              Crear la cuenta de mi local <span aria-hidden className="landing-btn-flecha">→</span>
            </Link>
            <p>Te avisamos cuando abran los planes.</p>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
