import Link from "next/link";
import AvisoApertura from "./AvisoApertura";

/** El último empujón, igual que el inicio: el título y los dos caminos.
 *  Desde el 2026-10-23 es corto y se apoya en el cielo del final. El título
 *  va en la letra de cartel, como el del inicio (Anton desde el 2026-12-10;
 *  antes la brocha). Acá el botón principal va en ámbar: es el único ámbar
 *  de esta pantalla. Mientras dure la captación es «Quiero trabajar»
 *  (tanda 2 de la crítica, 2026-12-12). Debajo de los botones, el aviso de la apertura
 *  (2026-12-12), igual que en el inicio. */
export default function Cierre() {
  return (
    <section id="cierre" aria-labelledby="cierre-titulo" data-tone="light" className="landing-sec landing-cierre">
      <h2 id="cierre-titulo" className="landing-cartel landing-cartel-cierre">
        ¿Te falta alguien hoy?
      </h2>
      <div className="landing-par mt-8">
        <Link href="/register?rol=trabajador" data-cta="cierre-trabajo" className="landing-btn landing-btn-ambar">
          Quiero trabajar <span aria-hidden className="landing-btn-flecha">→</span>
        </Link>
        <Link href="/register?rol=comercio" data-cta="cierre" className="landing-btn landing-btn-borde">
          Necesito personal <span aria-hidden className="landing-btn-flecha">→</span>
        </Link>
      </div>
      <AvisoApertura />
    </section>
  );
}
