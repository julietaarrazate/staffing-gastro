import Image from "next/image";
import Link from "next/link";

/**
 * La sección de quien trabaja, con su ancla (`#trabajar`, el link del
 * encabezado). Desde el 2026-12-13 son tres caras en abanico y una lista
 * corta de turnos con el pago a la vista (Julieta: «queda mejor que uno
 * solo», sobre la maqueta de la tanda 2). Antes era una sola oferta con foto.
 *
 * Las caras son fotos de prueba (dominio público o CC0, autores en
 * docs/historial/2026-10-18-landing-cielo.md); hay que reemplazarlas por
 * fotos propias. Los turnos son de ejemplo, con locales inventados (Julieta,
 * 2026-12-13: «Bar La Vasca» y dos más). Sin el
 * rótulo «Así se ve en la app» desde el 2026-12-13 (Julieta: «es muy IA»).
 */
const CARAS = ["barista1", "bar3", "cocinera"];

const TURNOS = [
  { puesto: "Bartender", pago: "$70.000", donde: "Bar La Vasca · Hoy, de 21 a 2 h" },
  { puesto: "Mozo/a", pago: "$62.000", donde: "Bodegón El Remanso · Viernes, de 20 a 1 h" },
  { puesto: "Bachero/a", pago: "$65.000", donde: "Cantina Don Ernesto · Sábado, de 19 a 24 h" },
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
                <Image src={`/landing/${c}.webp`} alt="" fill sizes="(min-width: 1024px) 148px, 112px" className="landing-foto object-cover" />
              </div>
            ))}
          </div>
          {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul role="list" className="landing-turnos">
            {TURNOS.map((t) => (
              <li key={t.puesto}>
                <span className="landing-turno-puesto">{t.puesto}</span>
                <span className="landing-turno-pago">{t.pago}</span>
                <span className="landing-turno-donde">{t.donde}</span>
              </li>
            ))}
          </ul>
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
