import type { Metadata } from "next";
import { SKILL_LABELS, type ShiftPublic } from "@/lib/types";
import { buildShiftSummary } from "@/lib/shift-share";
import { SITE_URL } from "@/lib/site";
import { REDES } from "@/lib/redes";

/**
 * Datos estructurados para buscadores y asistentes (etapa 6, SEO y GEO).
 *
 * `jobPostingDe`: la página pública de un turno como oferta de trabajo
 * (schema.org `JobPosting`, lo que lee Google for Jobs). Sale sólo de lo que
 * la vista pública ya muestra: ni la dirección exacta ni la descripción libre
 * del comercio.
 *
 * Quien contrata es el comercio (`hiringOrganization`), nunca Oído: Oído es
 * el sitio donde está publicada. Sin el nombre del comercio o sin la fecha de
 * publicación no se emite nada: son datos que Google exige, y una oferta a
 * medias es peor que ninguna.
 *
 * Sólo de comercios verificados (2026-12-28): el nombre lo escribe la cuenta,
 * y sin verificar nadie comprobó que el local sea suyo. Anunciarle a Google
 * «oferta de trabajo de Don Julio» por una cuenta recién creada es el formato
 * de un aviso falso.
 */
export function jobPostingDe(shift: ShiftPublic, url: string): Record<string, unknown> | null {
  if (!shift.company_verified) return null;
  if (!shift.company_name || !shift.published_at) return null;

  const positivo = (n: number) => (Number.isFinite(n) && n > 0 ? n : null);
  const porHora = shift.hourly_pay_amount != null ? positivo(Number(shift.hourly_pay_amount)) : null;
  const total = Number(shift.pay_amount);
  // El pago es por turno. Schema.org no tiene esa unidad: se informa por hora
  // (el reofrecido ya lo trae; si no, el total dividido por las horas).
  const horas = (new Date(shift.end_at).getTime() - new Date(shift.start_at).getTime()) / 3_600_000;
  const valorHora =
    porHora ?? (Number.isFinite(total) && total > 0 && horas > 0 ? Math.round(total / horas) : null);

  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: SKILL_LABELS[shift.position],
    description: buildShiftSummary(shift),
    datePosted: shift.published_at,
    // Se puede postular hasta que empieza (un reofrecido, hasta que termina).
    validThrough: shift.hourly_pay_amount != null ? shift.end_at : shift.start_at,
    employmentType: "TEMPORARY",
    hiringOrganization: { "@type": "Organization", name: shift.company_name },
    jobLocation: {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        // La zona es texto que escribe el comercio: no se le agrega una región
        // fija que podría no ser la suya.
        // La dirección escrita del local es pública (2026-11-27); sólo viene en
        // un turno publicado en el local.
        ...(shift.address ? { streetAddress: shift.address } : {}),
        ...(shift.city ? { addressLocality: shift.city } : {}),
        addressCountry: "AR",
      },
    },
    ...(valorHora !== null
      ? {
          baseSalary: {
            "@type": "MonetaryAmount",
            currency: shift.currency || "ARS",
            value: { "@type": "QuantitativeValue", value: valorHora, unitText: "HOUR" },
          },
        }
      : {}),
    // Postularse se hace en Oído con una sola alta de cuenta: Google sólo
    // descarta `directApply` si hay que dar los datos o iniciar sesión más de
    // una vez (pautas de JobPosting, revisadas el 2026-12-18).
    directApply: true,
    url,
  };
}

/** Qué les dice a los buscadores la página pública de un turno. La de un
 *  comercio sin verificar se abre por su enlace (WhatsApp, redes) pero no se
 *  indexa; la de uno verificado no agrega nada y vale lo del sitio. */
export function robotsDelTurno(shift: ShiftPublic): Metadata["robots"] | undefined {
  return shift.company_verified ? undefined : { index: false };
}

/** El JSON de un `<script type="application/ld+json">`, con `<` escapado para
 *  que un texto (el nombre de un comercio) nunca pueda cerrar el `<script>`. */
export function jsonLd(datos: unknown): string {
  return JSON.stringify(datos).replace(/</g, "\\u003c");
}


/** Cómo se presenta Oído a buscadores y asistentes. Oído es un nexo
 *  tecnológico entre comercios y trabajadores: ni agencia de empleo ni
 *  empleador (el mismo que `llms.txt`, `lib/llms.ts`). */
const DESCRIPCION_OIDO =
  "Oído es una plataforma que conecta comercios gastronómicos con trabajadores para cubrir turnos en el día. " +
  "Es un nexo tecnológico: no es una agencia de empleo ni el empleador, cada turno lo acuerdan el comercio y la persona.";

/** «oído» también es el órgano: con estos nombres (el de las redes y el del
 *  dominio) un buscador distingue la marca (2026-12-17). */
export const NOMBRES_ALTERNATIVOS = ["Oído app", "oidoapp", "oido.com.ar"];

/** El nombre fijo de la `Organization` de Oído: con él, los datos de otras
 *  páginas (el `Service` de cada puesto) apuntan a la de la portada. */
export const ORGANIZACION_ID = `${SITE_URL}/#organizacion`;

/** `Organization` de la portada: quién es Oído. Sólo datos ya públicos del
 *  sitio (logo, las cuentas oficiales en redes); sin teléfono ni dirección. */
export function organizacionOido(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZACION_ID,
    name: "Oído",
    alternateName: NOMBRES_ALTERNATIVOS,
    url: SITE_URL,
    logo: `${SITE_URL}/icon-512.png`,
    description: DESCRIPCION_OIDO,
    areaServed: { "@type": "City", name: "Ciudad Autónoma de Buenos Aires" },
    // Las cuentas oficiales de la marca: con esto un buscador sabe que esas
    // cuentas y este sitio son lo mismo (Julieta, 2026-11-18). La lista vive
    // en `lib/redes.ts`, la misma que usan los íconos del pie.
    sameAs: REDES.map((r) => r.url),
  };
}

/** `WebSite` de la portada: el nombre del sitio y su idioma. Sin
 *  `SearchAction`: la búsqueda de turnos es de la app, detrás de sesión. */
export function sitioWebOido(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Oído",
    alternateName: NOMBRES_ALTERNATIVOS,
    url: SITE_URL,
    inLanguage: "es-AR",
    description: DESCRIPCION_OIDO,
    publisher: { "@type": "Organization", "@id": ORGANIZACION_ID, name: "Oído", url: SITE_URL },
  };
}
