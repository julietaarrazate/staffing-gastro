import InstalarPasos from "../InstalarPasos";
import { PREGUNTA_INSTALAR, PREGUNTAS } from "../preguntas";
import Reveal from "../Reveal";
import { MAIL, WHATSAPP } from "./datos";
import { Mas } from "./iconos";

const enlace = "font-semibold text-black underline underline-offset-4";

/** El renglón entero: se toca en todo su ancho y el gris lo marca. */
const alCostado = "px-3 md:px-6";

/**
 * Las preguntas: la misma lista de siempre (`../preguntas.ts`, la que
 * también va a los datos estructurados) con `<details>`, que se abre sin
 * JavaScript y deja el texto en el HTML aunque esté cerrada. La de instalar
 * muestra los pasos de cada celular (`InstalarPasos`).
 *
 * Sin título a la vista desde el 2026-12-23 (Julieta: «ya se sobreentiende»):
 * queda para los lectores de pantalla. Una columna, sin líneas ni cuadrados:
 * el renglón se pinta de gris al pasar, al tocarlo y mientras está abierto.
 *
 * El renglón va en una caja adentro del `<summary>`: hay versiones de Safari que
 * no le respetan `display: flex` al `<summary>` y el «+» caía abajo de la pregunta
 * (WebKit 167111; lo vio el diseñador, 2026-12-23).
 *
 * Abajo, cómo escribirle a Oído: WhatsApp o mail (Julieta, 2026-12-13: «me
 * parece más serio»); las redes ya están en el pie.
 */
export default function Preguntas() {
  return (
    <section id="preguntas" aria-labelledby="preguntas-titulo" data-nav="claro" className="relative z-10 w-full bg-pase-papel px-2 py-18 md:px-6 md:py-32">
      <h2 id="preguntas-titulo" className="sr-only">
        Preguntas frecuentes
      </h2>
      <Reveal className="mx-auto max-w-[50.5rem]">
        {PREGUNTAS.map((p) => (
          <details
            key={p.pregunta}
            id={p.pregunta === PREGUNTA_INSTALAR ? "instalar" : undefined}
            className="pase-pregunta group rounded-2xl transition-colors duration-250 open:bg-black/[0.055] hover:bg-black/[0.055] active:bg-black/[0.055] md:rounded-3xl"
          >
            <summary className="block cursor-pointer list-none rounded-2xl text-left md:rounded-3xl [&::-webkit-details-marker]:hidden">
              <span className={`flex items-center gap-4 py-5.5 ${alCostado}`}>
                <span className="pase-pregunta-texto flex-1 text-black">{p.pregunta}</span>
                <Mas className="size-4.5 shrink-0 text-black transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-open:rotate-45 motion-reduce:transition-none" />
              </span>
            </summary>
            <div className={alCostado}>
              {p.pregunta === PREGUNTA_INSTALAR ? (
                <InstalarPasos />
              ) : (
                <p className="pase-pregunta-respuesta max-w-[37.5rem] pb-6 text-black/75">{p.respuesta}</p>
              )}
            </div>
          </details>
        ))}
        <p className={`pase-contacto mt-7 text-base text-black/80 ${alCostado}`}>
          ¿Te quedó otra duda?{" "}
          <a href={WHATSAPP} target="_blank" rel="noopener noreferrer" data-cta="whatsapp" className={enlace}>
            Escribinos por WhatsApp
          </a>
          {" o a "}
          <a href={`mailto:${MAIL}`} data-cta="mail" className={enlace}>
            {MAIL}
          </a>
        </p>
      </Reveal>
    </section>
  );
}
