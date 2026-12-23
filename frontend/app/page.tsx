import type { Metadata, Viewport } from "next";
import LandingGate from "@/components/landing/LandingGate";
import { BARRA_DEL_CELULAR } from "@/components/landing/vigente";
import { PREGUNTAS } from "@/components/landing/preguntas";
import { jsonLd, organizacionOido, sitioWebOido } from "@/lib/seo";
import { OG_COMUN, X_COMUN } from "@/lib/og";
import { INSTALAR_SCRIPT } from "@/lib/instalar-script";
import { APERTURA_SCRIPT } from "@/components/landing/pase/aperturaScript";

// La home declara su URL canónica (sin parámetros como `?rol=` o los de las
// campañas) y, en datos estructurados, quién es Oído y sus preguntas
// frecuentes: la misma lista que se ve en la sección (components/landing/
// preguntas.ts).
//
// Título y descripción propios (Julieta, 2026-12-11): son lo que muestra el
// resultado de Google. El título nombra lo que se puede pedir; la descripción
// dice qué es Oído y para quién, en una línea. «Conecta» y «elegís»: Oído es
// el nexo, el comercio elige (no es agencia ni empleador). `absolute` para que
// no se le sume el « — Oído» de la plantilla del layout.
//
// 2026-12-17 (auditoría de SEO y GEO): el título nombra la búsqueda de los dos
// públicos y dónde («CABA»); la descripción entra en los ~155 caracteres que
// muestra Google (antes tenía 213 y se cortaba).
// 2026-12-18: «Oído app», como las redes (@oidoapp). «Oído» solo es el órgano
// para Google; así la búsqueda de la marca («oido app») lleva al sitio.
const TITULO = "Oído app: personal gastronómico y trabajo por turno en CABA";
const DESCRIPCION =
  "Oído conecta locales gastronómicos de CABA con mozos, bartenders, cocineros y más para cubrir turnos. Gratis para quien trabaja y sin comisión por turno.";

export const metadata: Metadata = {
  title: { absolute: TITULO },
  description: DESCRIPCION,
  alternates: { canonical: "/" },
  // Un `openGraph` propio reemplaza entero el del layout: va con `OG_COMUN`
  // para no perder la imagen (y `twitter`, con `X_COMUN`). Sin `url`, como en el layout: la da `canonical`.
  openGraph: { ...OG_COMUN, title: TITULO, description: DESCRIPCION },
  twitter: { ...X_COMUN, title: TITULO, description: DESCRIPCION },
};

// En la landing se puede agrandar con dos dedos (WCAG 1.4.4). El layout lo
// bloquea para el resto de la app porque sus campos usan 14px y iOS haría
// zoom solo al enfocarlos; la landing no tiene campos. El resto del viewport
// (viewport-fit, colores) se hereda del layout.
//
// La barra del celular va del color de la landing desde el HTML del servidor
// (Julieta, 2026-12-13: salía blanca sobre la página negra).
export const viewport: Viewport = {
  themeColor: BARRA_DEL_CELULAR,
  maximumScale: 5,
  userScalable: true,
};

const DATOS = [
  sitioWebOido(),
  organizacionOido(),
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: PREGUNTAS.map((p) => ({
      "@type": "Question",
      name: p.pregunta,
      acceptedAnswer: { "@type": "Answer", text: p.respuesta },
    })),
  },
];

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        // `jsonLd` escapa `<` para que un texto nunca pueda cerrar el <script>.
        dangerouslySetInnerHTML={{ __html: jsonLd(DATOS) }}
      />
      {/* Atrapa el aviso de "se puede instalar" de Android aunque llegue
          antes de que la página termine de cargar (lib/instalar.ts). */}
      <script dangerouslySetInnerHTML={{ __html: INSTALAR_SCRIPT }} />
      {/* Si la apertura ya se vio en esta visita, que el telón no aparezca. */}
      <script dangerouslySetInnerHTML={{ __html: APERTURA_SCRIPT }} />
      <LandingGate />
    </>
  );
}
