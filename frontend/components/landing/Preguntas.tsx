import InstalarPasos from "./InstalarPasos";
import { PREGUNTA_INSTALAR, PREGUNTAS } from "./preguntas";

/** Preguntas frecuentes con `<details>`: se abren sin JavaScript y el texto
 *  está en el HTML aunque estén cerradas. Centradas como el resto de la
 *  landing (2026-10-23). */
export default function Preguntas() {
  return (
    <section
      id="preguntas"
      aria-labelledby="preguntas-titulo"
      data-tone="light"
      className="landing-sec landing-sec-dos landing-sec-arriba scroll-mt-[var(--lht)]"
    >
      <h2 id="preguntas-titulo" className="landing-h2">
        Preguntas frecuentes
      </h2>
      <div className="landing-sec-cosa w-full max-w-[640px] divide-y divide-line border-y border-line text-left">
        {PREGUNTAS.map((p) => (
          <details key={p.pregunta} id={p.pregunta === PREGUNTA_INSTALAR ? "instalar" : undefined} className="group scroll-mt-[var(--lht)]">
            {/* La caja va adentro: hay versiones de Safari que no le respetan `flex` al `<summary>`. */}
            <summary className="block cursor-pointer list-none font-titulo text-[clamp(1.25rem,1.9vw,1.4375rem)] font-normal uppercase tracking-[0.02em] text-[var(--l-hondo)] [font-synthesis-weight:none] [&::-webkit-details-marker]:hidden">
              <span className="flex min-h-14 items-center justify-between gap-4 py-4">
                {p.pregunta}
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink ring-1 ring-line transition duration-300 group-open:rotate-45 group-open:bg-ink group-open:text-card group-open:ring-ink motion-reduce:transition-none"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </span>
            </summary>
            {/* La de instalar muestra sólo los pasos de cada celular (y el
                botón en Android), sin el párrafo de arriba (Julieta,
                2026-12-13: "no hace falta que escribas todo arriba"). Su
                texto sigue en los datos estructurados de app/page.tsx. */}
            {p.pregunta === PREGUNTA_INSTALAR ? (
              <InstalarPasos />
            ) : (
              <p className="max-w-[60ch] pb-5 text-body text-ink-soft lg:text-lg">{p.respuesta}</p>
            )}
          </details>
        ))}
      </div>
    </section>
  );
}
