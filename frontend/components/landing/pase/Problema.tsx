"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useEnVista } from "./useEnVista";

const PREGUNTA = "¿Y ahora a quién llamás?";

/**
 * El problema antes de la solución: el mensaje que le llega al local un
 * viernes a la noche y la pregunta que queda abierta. La contesta lo que
 * sigue: en el celular la comanda y después, en todos, las tarjetas de
 * `DosLados`. (Julieta, 2026-12-22; antes era un párrafo de tres oraciones.)
 *
 * Al llegar a la pantalla se arma como un chat: Martín escribe, entra el
 * mensaje y la pregunta aparece en tiza palabra por palabra. Ocupa la
 * pantalla entera, así no asoma cortado lo de arriba ni lo de abajo. Corre una vez y
 * nada queda fijo. Si al cargar ya se ve una parte, sin JavaScript o con
 * «reducir movimiento», está todo desde el principio.
 */
export default function Problema() {
  const { ref, enVista } = useEnVista<HTMLDivElement>(0, "0px 0px -40% 0px");
  const [espera, setEspera] = useState(false);

  useEffect(() => {
    const chat = ref.current;
    if (chat && "IntersectionObserver" in window && chat.getBoundingClientRect().top >= window.innerHeight) setEspera(true);
  }, [ref]);

  return (
    <section id="problema" aria-labelledby="problema-titulo" data-nav="oscuro" className="pase-chat-pantalla relative z-10 flex min-h-[100svh] w-full flex-col justify-center bg-pase-fondo px-4 py-24 text-center text-white sm:px-6 lg:px-10">
      <div ref={ref} data-chat={espera ? (enVista ? "corre" : "espera") : undefined} className="pase-chat">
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
    </section>
  );
}
