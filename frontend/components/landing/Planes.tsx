import Link from "next/link";

/**
 * Los planes, mientras no están anunciados (Julieta, 2026-12-12). Oído junta
 * primero a quienes buscan trabajo y abre a los comercios más adelante; los
 * planes se anuncian entonces. Hasta ahí la portada no muestra precios: en
 * el lugar de la carta va este panel, y los comercios se anotan creando su
 * cuenta. Sin fechas (el plan con fechas está en el documento privado de
 * crecimiento).
 *
 * La carta de bodegón con la pizarra (`Precios.tsx`, con `Reveal.tsx`, sus
 * estilos y sus pruebas) se sacó en este cambio; para volver a ponerla,
 * recuperarla del historial: docs/historial/2026-12-12-landing-critica-tanda-2.md.
 */
export default function Planes() {
  return (
    <section id="planes" aria-labelledby="planes-titulo" data-tone="light" className="landing-sec landing-plano scroll-mt-[var(--lht)]">
      <h2 id="planes-titulo" className="landing-h2 max-w-[14ch]">
        Los planes se anuncian pronto
      </h2>
      <p className="landing-planes-texto">
        Abrimos primero para quienes buscan trabajo. Si tenés un comercio, anotate y te avisamos cuando abramos.
      </p>
      <div className="landing-sec-accion">
        <Link href="/register?rol=comercio" data-cta="planes" className="landing-btn landing-btn-primario">
          Anotarme como comercio <span aria-hidden className="landing-btn-flecha">→</span>
        </Link>
      </div>
    </section>
  );
}
