"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useEnVista } from "./useEnVista";

const PREGUNTA = "¿Y ahora a quién llamás?";
/**
 * Cuándo va la foto horizontal, al lado del chat. La misma condición está en
 * `globals.css` («Lucía al lado del chat»). En `em`, así con la letra del
 * navegador agrandada va abajo: al lado, el chat le taparía la cara.
 */
const AL_LADO = "(min-width: 34em) and (min-aspect-ratio: 1/1)";

/**
 * El problema antes de la solución: el mensaje que le llega al local un
 * viernes a la noche y la pregunta que queda abierta. La contesta Lucía
 * (Julieta, 2026-12-23): se enciende su foto y una nota en tiza, con su flecha,
 * se escribe sola. Es la misma Lucía de las tarjetas de `DosLados`, a las
 * mismas cuatro cuadras. En una pantalla vertical va debajo de la pregunta; en
 * una horizontal, a la derecha.
 *
 * Al llegar a la pantalla se arma como un chat: Martín escribe, entra el
 * mensaje, la pregunta aparece en tiza palabra por palabra y después, Lucía. Ocupa la
 * pantalla entera, así no asoma cortado lo de arriba ni lo de abajo. Corre una vez y
 * nada queda fijo. Si al cargar ya se ve una parte, sin JavaScript o con
 * «reducir movimiento», está todo desde el principio.
 */
export default function Problema() {
  // Mira la sección entera, no sólo el chat: a quien llega subiendo, lo primero que le aparece es Lucía.
  const { ref, enVista } = useEnVista<HTMLElement>(0, "0px 0px -55% 0px");
  const [espera, setEspera] = useState(false);

  useEffect(() => {
    const chat = ref.current?.querySelector(".pase-chat");
    if (chat && "IntersectionObserver" in window && chat.getBoundingClientRect().top >= window.innerHeight) setEspera(true);
  }, [ref]);

  return (
    <section ref={ref} id="problema" aria-labelledby="problema-titulo" data-nav="oscuro" className="pase-chat-pantalla relative z-10 flex min-h-[100svh] w-full flex-col overflow-clip bg-pase-fondo px-4 text-center text-white sm:px-6 lg:px-10">
      <div data-chat={espera ? (enVista ? "corre" : "espera") : undefined} className="pase-chat">
        <p className="pase-chat-hora">Viernes, 20:46</p>
        <div className="pase-chat-mensaje">
          <p className="pase-chat-globo">
            <b>Martín, mozo</b> Perdón, hoy no llego
          </p>
          <span aria-hidden="true" className="pase-chat-puntos">
            <i />
            <i />
            <i />
          </span>
        </div>
        <h2 id="problema-titulo" aria-label={PREGUNTA} className="pase-tiza pase-chat-pregunta">
          {PREGUNTA.split(" ").map((palabra, i) => (
            <span key={i}>
              <span data-palabra style={{ "--i": i } as CSSProperties}>
                {palabra}
              </span>{" "}
            </span>
          ))}
        </h2>
      </div>
      {/* La escena mide lo mismo que la foto entera: así la nota queda siempre al lado de la cara. */}
      <div className="pase-chat-ventana">
        <div className="pase-chat-escena">
          <picture>
            <source media={AL_LADO} srcSet="/landing/pase/oficios/moza-ancha.webp" />
            <img src="/landing/pase/oficios/moza-alta.webp" alt="" loading="lazy" decoding="async" />
          </picture>
          <p className="pase-tiza pase-chat-nota">
            <span>Lucía, libre hoy</span> <span>a 4 cuadras</span>
            <svg aria-hidden="true" viewBox="0 0 64 28">
              <path pathLength={1} d="M58 3C46 17 26 23 4 15" />
              <path pathLength={1} d="M18 4L3 15L17 26" />
            </svg>
          </p>
        </div>
      </div>
    </section>
  );
}
