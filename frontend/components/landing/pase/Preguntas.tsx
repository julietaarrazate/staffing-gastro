import InstalarPasos from "../InstalarPasos";
import { PREGUNTA_INSTALAR, PREGUNTAS } from "../preguntas";
import Reveal from "../Reveal";
import { MAIL, WHATSAPP } from "./datos";
import { Mas } from "./iconos";

const enlace = "font-semibold text-black underline underline-offset-4";

/**
 * Preguntas frecuentes: la misma lista de siempre (`../preguntas.ts`, la que
 * también va a los datos estructurados) con `<details>`, que se abre sin
 * JavaScript y deja el texto en el HTML aunque esté cerrada. La de instalar
 * muestra los pasos de cada celular (`InstalarPasos`).
 *
 * Abajo, cómo escribirle a Oído: WhatsApp o mail (Julieta, 2026-12-13: «me
 * parece más serio»); las redes ya están en el pie.
 */
export default function Preguntas() {
  return (
    <section id="preguntas" aria-labelledby="preguntas-titulo" data-nav="claro" className="relative z-10 w-full bg-pase-papel px-4 py-20 sm:px-6 sm:py-28 lg:px-10">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
        <Reveal>
          <h2 id="preguntas-titulo" className="pase-titulo text-black">
            Preguntas frecuentes
          </h2>
        </Reveal>
        <Reveal delay={150}>
          <div className="border-t border-black/15">
            {PREGUNTAS.map((p) => (
              <details key={p.pregunta} id={p.pregunta === PREGUNTA_INSTALAR ? "instalar" : undefined} className="pase-pregunta group border-b border-black/15">
                <summary className="flex cursor-pointer list-none items-center gap-4 py-4 text-left [&::-webkit-details-marker]:hidden">
                  <span className="flex-1 text-lg font-semibold text-black">{p.pregunta}</span>
                  <span
                    aria-hidden
                    className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-black text-white transition-colors duration-300 group-open:bg-pase-boton"
                  >
                    <Mas className="size-4 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-open:rotate-45 motion-reduce:transition-none" />
                  </span>
                </summary>
                {p.pregunta === PREGUNTA_INSTALAR ? (
                  <InstalarPasos />
                ) : (
                  <p className="max-w-2xl pb-5 pr-14 text-base leading-relaxed text-black/75">{p.respuesta}</p>
                )}
              </details>
            ))}
          </div>
          <p className="pase-contacto mt-6 text-base text-black/80">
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
      </div>
    </section>
  );
}
