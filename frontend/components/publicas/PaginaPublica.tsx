import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeftIcon } from "@/components/icons";
import { SALIDA_PRINCIPAL, SALIDA_SECUNDARIA } from "@/components/PaginaAviso";
import { jsonLd } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";
import { PAGINAS_FIJAS, migas, preguntasFrecuentes, type PaginaPublica as Pagina } from "@/lib/paginas-publicas";

/** Un enlace a otra página pública (otras secciones, lista de puestos): esquina de botón, no píldora. */
export const ENLACE_PUBLICO =
  "inline-flex min-h-[44px] items-center rounded-[var(--radius-relieve)] bg-card px-4 text-sm font-semibold text-ink ring-1 ring-line";

/**
 * La cáscara de las páginas públicas (`/como-funciona`, `/para-comercios`,
 * `/puestos/<puesto>`…), con el mismo diseño que `/terminos`: el cielo corto
 * con la vuelta, el título y la bajada, y el texto en la hoja a ancho de
 * lectura. Debajo del cuerpo, siempre en el mismo orden: el botón de alta,
 * las preguntas frecuentes y los enlaces a las otras páginas.
 *
 * Todo sale armado del servidor (sin estado ni efectos): un buscador lee el
 * texto entero, y los datos estructurados (preguntas y migas) van en la misma
 * respuesta. Los textos viven en `lib/paginas-publicas.ts`.
 */
export default function PaginaPublica({
  pagina,
  migasExtra = [],
  datosExtra = [],
  children,
}: {
  pagina: Pagina;
  /** Pasos intermedios de las migas (en un puesto, «Puestos»). */
  migasExtra?: { nombre: string; ruta: string }[];
  /** Más datos estructurados de la página (en un puesto, su `Service`). */
  datosExtra?: Record<string, unknown>[];
  children: ReactNode;
}) {
  const faq = preguntasFrecuentes(pagina.preguntas);
  const datos = [migas(SITE_URL, [...migasExtra, { nombre: pagina.nombre, ruta: pagina.ruta }]), ...(faq ? [faq] : []), ...datosExtra];
  const otras = PAGINAS_FIJAS.filter((p) => p.ruta !== pagina.ruta);

  return (
    <div className="publica-raiz estilo-suave pagina-compu pantalla-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))]">
      <script
        type="application/ld+json"
        // `jsonLd` escapa `<` para que un texto nunca pueda cerrar el <script>.
        dangerouslySetInnerHTML={{ __html: jsonLd(datos) }}
      />
      <div className="app-cielo cielo-limpio cielo-franja cielo-compu px-4 pb-12 pt-4 md:pt-5">
        <Link href="/" aria-label="Volver al inicio" className="boton-vidrio vuelta-compu h-11 w-11">
          <ChevronLeftIcon size={18} />
        </Link>
        <h1 className="titulo-pantalla encabezado-compu-titulo mt-4 break-words">{pagina.h1}</h1>
        <p className="encabezado-compu-bajada mt-1 text-sm font-medium">{pagina.bajada}</p>
      </div>
      <div className="hoja hoja-grilla publica-hoja -mt-7 flex-1 px-4 pb-8 pt-6 md:flex-none md:px-8 md:pb-10 md:pt-8">
        <div className="publica-cuerpo min-w-0 md:max-w-[40rem]">
          {/* La respuesta directa (qué es, para quién, dónde, cuánto cuesta):
              lo primero que lee una persona, un buscador o un asistente. */}
          <p data-resumen className="text-body font-medium leading-relaxed text-ink">
            {pagina.resumen}
          </p>
          {children}

          <div className="mt-8 grid gap-3" data-cta="publica-alta">
            <Link href={pagina.principal.href} className={SALIDA_PRINCIPAL}>
              {pagina.principal.label}
            </Link>
            {pagina.secundario && (
              <Link href={pagina.secundario.href} className={SALIDA_SECUNDARIA}>
                {pagina.secundario.label}
              </Link>
            )}
          </div>

          {pagina.preguntas.length > 0 && (
            <section className="mt-10" aria-labelledby="preguntas-titulo">
              <h2 id="preguntas-titulo" className="text-lg font-bold text-ink">
                Preguntas frecuentes
              </h2>
              <div className="mt-3 divide-y divide-line rounded-[var(--radius-relieve)] bg-card ring-1 ring-line">
                {pagina.preguntas.map((p) => (
                  <details key={p.pregunta} className="publica-pregunta group px-4">
                    {/* La caja va adentro: hay versiones de Safari que no le respetan `flex` al `<summary>`. */}
                    <summary className="block cursor-pointer list-none text-body font-semibold text-ink [&::-webkit-details-marker]:hidden">
                      <span className="flex min-h-[48px] items-center justify-between gap-3 py-3">
                        {p.pregunta}
                        <span aria-hidden className="text-ink-soft transition group-open:rotate-45">
                          +
                        </span>
                      </span>
                    </summary>
                    <p className="pb-4 text-body leading-relaxed text-ink-soft">{p.respuesta}</p>
                  </details>
                ))}
              </div>
            </section>
          )}

          <nav className="mt-10" aria-label="Más sobre Oído">
            <h2 className="text-sm font-semibold text-ink-soft">Más sobre Oído</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {otras.map((p) => (
                <li key={p.ruta}>
                  <Link
                    href={p.ruta}
                    className={ENLACE_PUBLICO}
                  >
                    {p.nombre}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </div>
  );
}

/** Un bloque del cuerpo: subtítulo y contenido. */
export function Seccion({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      {titulo && <h2 className="text-lg font-bold text-ink">{titulo}</h2>}
      <div className="mt-2 space-y-3 text-body leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

/** Lista con el comienzo de cada ítem en negrita: «**Vos elegís.** Ves el perfil…». */
export function Puntos({ items, numerada = false }: { items: [string, string][]; numerada?: boolean }) {
  const Lista = numerada ? "ol" : "ul";
  return (
    <Lista className={`${numerada ? "list-decimal" : "list-disc"} space-y-2 pl-5 marker:text-ink-soft`}>
      {items.map(([fuerte, resto]) => (
        <li key={fuerte}>
          <strong className="font-semibold text-ink">{fuerte}</strong> {resto}
        </li>
      ))}
    </Lista>
  );
}
