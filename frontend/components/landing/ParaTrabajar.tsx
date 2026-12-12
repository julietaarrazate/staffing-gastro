import Image from "next/image";
import Link from "next/link";
import { BARRIO, LOCAL_EJEMPLO } from "./fixtures";
import Rotulo from "./Rotulo";

/**
 * La sección de quien trabaja, con su ancla (`#trabajar`, el link del
 * encabezado). Desde la tanda 2 de la crítica (2026-12-12) va antes de los
 * planes, mientras dure la captación (decisión de Julieta), y toma el
 * mecanismo de Global Talent y Talent Collective: personas al frente y una
 * lista corta de turnos con el pago a la vista. Antes era una sola oferta
 * con foto.
 *
 * Las caras son las fotos de prueba que antes giraban en la rueda del inicio
 * (dominio público o CC0, autores en docs/historial/2026-10-18-landing-cielo.md);
 * hay que reemplazarlas por fotos propias. Los turnos son de ejemplo, con el
 * rótulo «Así se ve en la app» y un local inventado (crítica, F4 y F7).
 */
const CARAS = ["barista1", "bar3", "cocinera"];

const TURNOS = [
  // Los mismos puestos, horarios y pagos que la impresora del inicio
  // (Comanda.tsx, PUESTOS_COMANDA): los ejemplos no se contradicen.
  { puesto: "Bartender", pago: "$85.000", donde: `${LOCAL_EJEMPLO} · Hoy, de 20 a 3 h` },
  { puesto: "Mozo/a", pago: "$70.000", donde: `${BARRIO} · Hoy, de 21 a 2 h` },
  { puesto: "Bachero/a", pago: "$50.000", donde: `${BARRIO} · Hoy, de 19 a 24 h` },
];

export default function ParaTrabajar() {
  return (
    <section id="trabajar" aria-labelledby="trabajar-titulo" data-tone="night" className="landing-noche scroll-mt-[var(--lht)]">
      {/* La noche azul de la app, en un panel (2026-11-13): marca que acá se
          le habla a quien trabaja, y es cuando se trabaja. */}
      <div className="landing-sec landing-sec-dos">
        <h2 id="trabajar-titulo" className="landing-h2">
          Turnos cerca tuyo, cuando quieras
        </h2>
        <div className="landing-sec-cosa landing-trabajo">
          <div aria-hidden className="landing-caras">
            {CARAS.map((c) => (
              <div key={c} className="landing-cara">
                <Image src={`/landing/${c}.webp`} alt="" fill sizes="(min-width: 1024px) 156px, 118px" className="landing-foto object-cover" />
              </div>
            ))}
          </div>
          <div className="landing-turnos">
            <Rotulo />
            <ul>
              {TURNOS.map((t) => (
                <li key={t.puesto}>
                  <span className="landing-turno-puesto">{t.puesto}</span>
                  <span className="landing-turno-pago">{t.pago}</span>
                  <span className="landing-turno-donde">{t.donde}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="landing-sec-accion">
          <Link href="/register?rol=trabajador" data-cta="trabajar" className="landing-btn landing-btn-primario">
            Crear mi perfil gratis <span aria-hidden className="landing-btn-flecha">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
