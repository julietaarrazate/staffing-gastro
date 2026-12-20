/**
 * Ayudas puras de la lista de comercios a captar (`/admin/leads`, ADR-0019):
 * etiquetas, links y exportación a CSV.
 */
import type { Lead, LeadKind, LeadStatus } from "./types";
import { toCsv } from "./csv";
import { normalizeUserLink, safeHttpsUrl } from "./safe-url";
import { formatShiftDate } from "./datetime";

export const LEAD_STATUSES: LeadStatus[] = [
  "nuevo",
  "contactado",
  "visitado",
  "interesado",
  "alta",
  "descartado",
];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  visitado: "Visitado",
  interesado: "Interesado",
  alta: "Dado de alta",
  descartado: "Descartado",
};

export const LEAD_KIND_LABELS: Record<LeadKind, string> = {
  restaurante: "Restaurante",
  bar: "Bar",
  cafe: "Café",
  comida_rapida: "Comida rápida",
  heladeria: "Heladería",
};

/** Prioridad (0 a 5, calculada en el backend) en palabras. */
export function priorityLabel(priority: number): "Alta" | "Media" | "Baja" {
  if (priority >= 4) return "Alta";
  if (priority === 3) return "Media";
  return "Baja";
}

/** Link seguro a la web del comercio, o null si no sirve. */
export function websiteHref(website: string | null): string | null {
  return website ? safeHttpsUrl(normalizeUserLink(website)) : null;
}

/** Link a Instagram: acepta una URL o un usuario suelto ("@bar" o "bar"). */
export function instagramHref(instagram: string | null): string | null {
  if (!instagram) return null;
  const value = instagram.trim();
  if (/instagram\.com/i.test(value)) return safeHttpsUrl(normalizeUserLink(value));
  const handle = value.replace(/^@/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? `https://www.instagram.com/${handle}/` : null;
}

/** Un solo campo «Instagram o web» del alta a mano: un usuario («@bar»), una
 *  dirección de Instagram o algo sin punto es Instagram; lo demás, la web. */
export function splitInstagramOWeb(value: string): { instagram: string; website: string } {
  const v = value.trim();
  if (!v) return { instagram: "", website: "" };
  const esInstagram = /instagram\.com/i.test(v) || v.startsWith("@") || !v.includes(".");
  return esInstagram ? { instagram: v, website: "" } : { instagram: "", website: v };
}

/** Abre el punto en Google Maps (un link, no scraping) para ver fotos y reseñas. */
export function mapsHref(
  lead: Pick<Lead, "latitude" | "longitude" | "name"> & Partial<Pick<Lead, "barrio" | "address">>
): string {
  // Un comercio cargado a mano no tiene coordenadas (0, 0): se busca por nombre y zona.
  const sinPunto = lead.latitude === 0 && lead.longitude === 0;
  const zona = [lead.address, lead.barrio].filter(Boolean).join(" ");
  const query = encodeURIComponent(
    sinPunto ? `${lead.name} ${zona} Buenos Aires`.replace(/\s+/g, " ").trim() : `${lead.name} ${lead.latitude},${lead.longitude}`
  );
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/** Código del 409 de «Traer comercios del barrio» cuando el barrio todavía
 *  no tiene copia de comercios (ADR-0029). Desde el 2026-12-12 la copia no se
 *  baja sola: el refresco semanal está apagado. */
export const SNAPSHOT_PENDING_CODE = "snapshot_pending";

/** De qué fecha son los datos del barrio, o que todavía no hay copia
 *  (ADR-0029; el refresco semanal está apagado desde el 2026-12-12). */
export function snapshotLabel(fetchedAt: string | null | undefined): string {
  return fetchedAt
    ? `Datos de OpenStreetMap del ${formatShiftDate(fetchedAt)}`
    : "Todavía no tenemos comercios de este barrio.";
}

/** Ficha del comercio en OpenStreetMap ("node/123" → su página). */
export function osmHref(osmRef: string): string {
  return `https://www.openstreetmap.org/${osmRef}`;
}

const CSV_COLUMNS: { header: string; value: (lead: Lead) => string }[] = [
  { header: "Nombre", value: (l) => l.name },
  { header: "Rubro", value: (l) => LEAD_KIND_LABELS[l.kind] },
  { header: "Barrio", value: (l) => l.barrio },
  { header: "Dirección", value: (l) => l.address ?? "" },
  { header: "Teléfono", value: (l) => l.phone ?? "" },
  { header: "Email", value: (l) => l.email ?? "" },
  { header: "Web", value: (l) => l.website ?? "" },
  { header: "Instagram", value: (l) => l.instagram ?? "" },
  { header: "Prioridad", value: (l) => priorityLabel(l.priority) },
  { header: "Estado", value: (l) => LEAD_STATUS_LABELS[l.status] },
  { header: "Notas", value: (l) => l.notes },
];

/** La lista de comercios en CSV (con BOM: ver `toCsv`). */
export function leadsToCsv(leads: Lead[]): string {
  return toCsv(
    CSV_COLUMNS.map((c) => c.header),
    leads.map((lead) => CSV_COLUMNS.map((c) => c.value(lead)))
  );
}
