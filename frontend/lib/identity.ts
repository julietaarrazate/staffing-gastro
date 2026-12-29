/**
 * Verificación de identidad (EPIC-001, ADR-0010). Tipos y etiquetas del dominio
 * Identity (Claim/Evidence) que expone el backend en `/identity/*`.
 *
 * Ojo — esto NO es reputación: "Identidad verificada" responde "¿es quien dice
 * ser?", no "¿trabaja bien?". Se muestra con tratamiento propio, separado de
 * las insignias de desempeño (`lib/reputation.tsx`).
 */

export type ClaimStatus =
  | "no_presentada"
  | "pendiente"
  | "verificada"
  | "rechazada"
  | "expirada";

export type AssuranceLevel = "L0" | "L1" | "L2" | "L3" | "L4";

export interface ClaimSummary {
  claim_type: string;
  status: ClaimStatus;
  confidence: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  /** Sigue en revisión y ya pasó el plazo que se le dijo a la persona. */
  review_overdue?: boolean;
}

export interface IdentitySummary {
  user_id: string;
  assurance_level: AssuranceLevel;
  identidad_verificada: boolean;
  claims: ClaimSummary[];
  /** Cuánto puede tardar la revisión, en horas hábiles (lunes a viernes). Lo
   * define el backend (`verification/domain/review_deadline.py`). */
  review_business_hours?: number;
}

/** Respaldo para las pantallas que no tienen el estado de identidad a mano.
 * El valor que manda es el del backend (`REVIEW_BUSINESS_HOURS`). */
const HORAS_HABILES_DE_REVISION = 48;

/** Lo que lee quien ya esperó más que el plazo (2026-12-29). No se promete
 * otra fecha: se avisa la demora y que no hace falta mandar todo de nuevo. */
export const REVISION_DEMORADA =
  "Estamos tardando más de lo normal: perdón por la demora. Tu envío sigue en la fila, no hace falta que lo mandes de nuevo.";

/** «La revisión tarda hasta 48 horas hábiles (de lunes a viernes).» Es lo
 * único que se promete: ni aprobación automática ni nada si se pasa. Con el
 * trámite (`claim`) en revisión y el plazo ya vencido, se avisa la demora en
 * vez de repetir un plazo que no se cumplió. */
export function plazoDeRevision(summary?: IdentitySummary | null, claim?: ClaimSummary | null): string {
  if (claim?.status === "pendiente" && claim.review_overdue) return REVISION_DEMORADA;
  const horas = summary?.review_business_hours ?? HORAS_HABILES_DE_REVISION;
  return `La revisión tarda hasta ${horas} horas hábiles (de lunes a viernes).`;
}

/**
 * Una evidencia de la cola del admin. Sin URL (ADR-0021): el archivo es
 * privado, y para verlo se pide un link que vence con `evidenceLinkPath`.
 */
export interface PendingEvidence {
  evidence_id: string;
  evidence_type: string;
  /** `false` si ya no hay archivo (purgado). */
  available: boolean;
}

/** Link para ver una evidencia. `expires_at` es `null` sólo en evidencias
 * viejas, todavía públicas, que no pasaron por la migración. */
export interface EvidenceLink {
  url: string;
  expires_at: string | null;
}

export function evidenceLinkPath(evidenceId: string): string {
  return `/identity/evidences/${encodeURIComponent(evidenceId)}/link`;
}

/** Margen antes del vencimiento para pedir un link nuevo en vez de abrir
 * uno que puede vencer mientras carga. */
const LINK_MARGIN_MS = 30_000;

/** ¿Hay que pedir un link nuevo antes de abrirlo? */
export function isLinkStale(link: EvidenceLink, now: number = Date.now()): boolean {
  if (!link.expires_at) return false;
  return new Date(link.expires_at).getTime() - LINK_MARGIN_MS <= now;
}

export interface PendingClaim {
  claim_id: string;
  user_id: string;
  claim_type: string;
  full_name: string | null;
  /** Sólo en claims de negocio (ADR-0013): el nombre que el comercio cargó en
   * la app, para comparar contra la razón social de la constancia. */
  company_name: string | null;
  submitted_at: string | null;
  /** La persona ya se postuló a un turno y no puede ser elegida hasta que se
   * revise su identidad: la cola la trae primero. */
  waiting_application?: boolean;
  /** Cuándo vence el plazo de revisión (48 horas hábiles) y si ya venció. */
  review_due_at?: string | null;
  overdue?: boolean;
  evidences: PendingEvidence[];
}

/** La cola en números (`GET /identity/claims/pending/summary`). */
export interface PendingSummary {
  total: number;
  waiting_application: number;
  oldest_submitted_at: string | null;
  /** Cuántas pasaron el plazo de revisión. */
  overdue?: number;
}

/** Filtro de la cola: todo, sólo personas o sólo comercios. */
export type PendingKind = "todas" | "personas" | "comercios";

/** Cuántas trae la cola por página (el default del servidor). */
export const PENDING_PAGE_SIZE = 50;

/** La cola, por páginas. La primera página sin filtro va sin parámetros. */
export function pendingClaimsPath(kind: PendingKind, offset: number): string {
  const params = new URLSearchParams();
  if (kind !== "todas") params.set("kind", kind);
  if (offset > 0) params.set("offset", String(offset));
  const query = params.toString();
  return query ? `/identity/claims/pending?${query}` : "/identity/claims/pending";
}

export function pendingSummaryPath(kind: PendingKind): string {
  return kind === "todas"
    ? "/identity/claims/pending/summary"
    : `/identity/claims/pending/summary?kind=${kind}`;
}

/** Estado del claim de documento del propio usuario (para la tarjeta de perfil). */
export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  no_presentada: "Sin verificar",
  pendiente: "En revisión",
  verificada: "Verificada",
  rechazada: "Rechazada",
  expirada: "Vencida",
};

export const EVIDENCE_LABELS: Record<string, string> = {
  dni_frente: "DNI (frente)",
  dni_dorso: "DNI (dorso)",
  selfie: "Selfie",
  liveness: "Prueba de vida",
  constancia_cuit: "Constancia de AFIP",
};

/** El claim que construye la F1: documento (DNI + selfie) revisado por un admin. */
export const DOCUMENT_CLAIM_TYPE = "documento_verificado";

/**
 * El claim del COMERCIO (ADR-0013): constancia de inscripción de AFIP.
 *
 * Ojo con el nombre — no es `cuit_verificado`, que queda reservado para la
 * validación automática contra AFIP. Acá una persona mira un PDF.
 */
export const BUSINESS_CLAIM_TYPE = "negocio_verificado";

/** Devuelve el claim de documento del resumen, si existe. */
export function documentClaim(summary: IdentitySummary): ClaimSummary | undefined {
  return summary.claims.find((c) => c.claim_type === DOCUMENT_CLAIM_TYPE);
}

/** Devuelve el claim de negocio del resumen, si existe. */
export function businessClaim(summary: IdentitySummary): ClaimSummary | undefined {
  return summary.claims.find((c) => c.claim_type === BUSINESS_CLAIM_TYPE);
}

/**
 * Una evidencia que NO es una imagen (hoy: la constancia de AFIP, que suele
 * ser PDF). Importa en la cola del admin: renderizar un PDF con `<img>` da una
 * imagen rota, no un documento.
 */
export function isDocumentEvidence(evidenceType: string): boolean {
  return evidenceType === "constancia_cuit";
}
