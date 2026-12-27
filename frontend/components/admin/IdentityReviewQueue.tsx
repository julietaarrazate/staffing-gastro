"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import {
  BUSINESS_CLAIM_TYPE,
  EVIDENCE_LABELS,
  evidenceLinkPath,
  isDocumentEvidence,
  isLinkStale,
  PENDING_PAGE_SIZE,
  pendingClaimsPath,
  pendingSummaryPath,
  type EvidenceLink,
  type PendingClaim,
  type PendingEvidence,
  type PendingKind,
  type PendingSummary,
} from "@/lib/identity";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
  Skeleton,
  TextField,
} from "@/components/ui";
import BloqueAdmin, { CLARO, Etiqueta, TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import { CheckIcon, CloseIcon, FileTextIcon, ShieldIcon } from "@/components/icons";
import { safeHttpsUrl } from "@/lib/safe-url";
import { useEsCompu } from "@/lib/use-es-compu";

/**
 * Una evidencia en la cola. La constancia de AFIP suele ser un **PDF**, y un
 * PDF renderizado con `<img>` da una imagen rota — que es exactamente lo que
 * pasaba antes del ADR-0013, cuando esta cola asumía que toda evidencia era
 * una foto de DNI. Un documento se muestra como documento.
 *
 * Desde el ADR-0021 el archivo es privado: la cola no trae URLs, y cada
 * evidencia pide su propio link, que vence a los 5 minutos. Si el admin la
 * abre después de eso, se pide uno nuevo en el momento.
 */
function EvidenceThumb({ evidence, ancho }: { evidence: PendingEvidence; ancho: string }) {
  const { token } = useAuth();
  const [link, setLink] = useState<EvidenceLink | null>(null);
  const [failed, setFailed] = useState(false);
  const label = EVIDENCE_LABELS[evidence.evidence_type] ?? evidence.evidence_type;
  const isDocument = isDocumentEvidence(evidence.evidence_type);

  const fetchLink = useCallback(async (): Promise<EvidenceLink | null> => {
    if (!token) return null;
    try {
      const fresh = await api.get<EvidenceLink>(evidenceLinkPath(evidence.evidence_id), token);
      setLink(fresh);
      setFailed(false);
      return fresh;
    } catch {
      setFailed(true);
      return null;
    }
  }, [token, evidence.evidence_id]);

  useEffect(() => {
    if (evidence.available) void fetchLink();
  }, [evidence.available, fetchLink]);

  async function openFresh(e: React.MouseEvent<HTMLAnchorElement>) {
    if (link && !isLinkStale(link)) return; // el link sigue vigente: abre solo
    e.preventDefault();
    // La pestaña se abre YA (dentro del clic) para que el navegador no la
    // bloquee como popup, y se le carga la URL cuando llega el link nuevo.
    const tab = window.open("", "_blank");
    const fresh = await fetchLink();
    const href = safeHttpsUrl(fresh?.url);
    if (tab && href) {
      tab.opener = null;
      tab.location.href = href;
    } else {
      tab?.close();
    }
  }

  const tile = `aspect-[3/2] ${ancho} rounded-[14px] bg-[var(--suave-campo)]`;
  const caption = <span className="mt-1 block text-center text-label text-ink-soft">{label}</span>;

  if (!evidence.available || failed) {
    return (
      <div>
        <span
          className={`${tile} flex flex-col items-center justify-center gap-1 px-2 text-center text-ink-soft`}
        >
          <FileTextIcon size={20} />
          <span className="text-label font-semibold">
            {evidence.available ? "No se pudo abrir" : "Sin archivo"}
          </span>
          {failed && (
            <button
              type="button"
              onClick={() => void fetchLink()}
              className="text-label font-semibold text-primary underline"
            >
              Reintentar
            </button>
          )}
        </span>
        {caption}
      </div>
    );
  }

  const href = safeHttpsUrl(link?.url);
  if (!href) {
    return (
      <div aria-busy="true">
        <Skeleton className={`${tile}`} />
        {caption}
      </div>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group"
      title={`Ver ${label} en tamaño completo`}
      onClick={openFresh}
    >
      {isDocument ? (
        <span
          className={`${tile} flex flex-col items-center justify-center gap-1 bg-surface text-ink-soft transition group-hover:ring-primary`}
        >
          <FileTextIcon size={22} />
          <span className="text-label font-semibold">Abrir documento</span>
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={href}
          alt={label}
          className={`${tile} object-cover transition group-hover:ring-primary`}
        />
      )}
      {caption}
    </a>
  );
}

function isBusiness(claim: PendingClaim): boolean {
  return claim.claim_type === BUSINESS_CLAIM_TYPE;
}

function ReviewCardSkeleton({ compu }: { compu: boolean }) {
  return (
    <div className={compu ? "tarjeta-compu admin-c6" : `${TARJETA_PAPEL} p-4`} aria-hidden>
      <div className="flex items-center gap-3">
        <Skeleton className="h-11 w-11 rounded-full" />
        <Skeleton className="h-4 w-1/3" />
      </div>
      <div className="mt-3 flex gap-2">
        <Skeleton className="aspect-[3/2] w-32 rounded-xl" />
        <Skeleton className="aspect-[3/2] w-32 rounded-xl" />
      </div>
    </div>
  );
}

export default function IdentityReviewQueue() {
  const { token } = useAuth();
  const [claims, setClaims] = useState<PendingClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Claim en modo "rechazo" (muestra el motivo) → id del claim, y el texto.
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  // ADR-0033: desde `lg` las revisiones son tarjetas en dos columnas (2 × 2).
  const compu = useEsCompu();
  const grilla = compu ? "admin-grilla admin-grilla-alta" : "grid gap-3 md:grid-cols-2";

  // La cola llega por páginas (con un pico de altas pueden ser cientos): el
  // servidor pone primero a quien ya se postuló a un turno.
  const [kind, setKind] = useState<PendingKind>("todas");
  const [summary, setSummary] = useState<PendingSummary | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  // Cada carga lleva su número: si la admin cambió de filtro mientras tanto,
  // la respuesta vieja se descarta en vez de quedar bajo la pestaña nueva.
  const pedido = useRef(0);

  const load = useCallback(() => {
    if (!token) return;
    const este = ++pedido.current;
    const vigente = () => pedido.current === este;
    setError(null);
    setMoreError(null);
    setLoading(true);
    api
      .get<PendingClaim[]>(pendingClaimsPath(kind, 0), token)
      .then((page) => {
        if (!vigente()) return;
        setClaims(page);
        setHasMore(page.length >= PENDING_PAGE_SIZE);
      })
      .catch((err) => {
        if (vigente()) setError(getErrorMessage(err, "No se pudo cargar la cola"));
      })
      .finally(() => {
        if (vigente()) setLoading(false);
      });
    // El resumen es un dato de más: si falla, la cola se usa igual.
    api
      .get<PendingSummary>(pendingSummaryPath(kind), token)
      .then((s) => {
        if (vigente()) setSummary(s);
      })
      .catch(() => {
        if (vigente()) setSummary(null);
      });
  }, [token, kind]);

  useEffect(() => {
    load();
  }, [load]);

  // `?persona=<id>` (desde «Revisar identidad» en la ficha de una persona): esa
  // persona va primera y resaltada, y si no está en la primera página se sigue
  // trayendo hasta encontrarla (ADM-08).
  const [persona, setPersona] = useState<string | null>(null);
  useEffect(() => {
    setPersona(new URLSearchParams(window.location.search).get("persona"));
  }, []);
  const hayPersona = persona !== null && claims.some((c) => c.user_id === persona);
  const ordenados = hayPersona
    ? [...claims.filter((c) => c.user_id === persona), ...claims.filter((c) => c.user_id !== persona)]
    : claims;

  async function loadMore() {
    if (!token) return;
    const este = pedido.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await api.get<PendingClaim[]>(pendingClaimsPath(kind, claims.length), token);
      if (pedido.current !== este) return; // cambió el filtro mientras tanto
      // Mientras se revisa, la cola se mueve: se descartan los repetidos.
      setClaims((prev) => {
        const seen = new Set(prev.map((c) => c.claim_id));
        return [...prev, ...page.filter((c) => !seen.has(c.claim_id))];
      });
      setHasMore(page.length >= PENDING_PAGE_SIZE);
    } catch (err) {
      // Va al lado del botón: lo ya cargado y revisado no se pierde.
      if (pedido.current === este) setMoreError(getErrorMessage(err, "No se pudo cargar más"));
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    if (persona && !hayPersona && hasMore && !loading && !loadingMore && !moreError) void loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persona, hayPersona, hasMore, loading, loadingMore, moreError, claims.length]);

  async function decide(claim: PendingClaim, action: "approve" | "reject") {
    if (!token) return;
    const claimId = claim.claim_id;
    setBusy(`${claimId}:${action}`);
    try {
      // El envío que se revisó, tal cual vino de la cola: si la persona
      // volvió a mandar los documentos después, el servidor no decide nada y
      // responde 409; «Reintentar» recarga la cola con lo nuevo (ESC-01).
      const reviewed = { submitted_at: claim.submitted_at };
      // Al aprobar a una persona va también el nombre que se vio: si lo
      // cambió mientras tanto, el servidor no aprueba (409).
      const approved =
        isBusiness(claim) || !claim.full_name
          ? reviewed
          : { ...reviewed, full_name: claim.full_name };
      await api.post(
        `/identity/claims/${claimId}/${action}`,
        action === "reject" ? { ...reviewed, reason: reason.trim() || null } : approved,
        token
      );
      setRejecting(null);
      setReason("");
      // Optimista: sacamos el claim resuelto de la cola sin recargar todo.
      setClaims((prev) => prev.filter((c) => c.claim_id !== claimId));
      setSummary((prev) =>
        prev && {
          ...prev,
          total: Math.max(0, prev.total - 1),
          waiting_application: Math.max(
            0,
            prev.waiting_application - (claim.waiting_application ? 1 : 0)
          ),
          overdue: Math.max(0, (prev.overdue ?? 0) - (claim.overdue ? 1 : 0)),
        }
      );
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo completar la revisión"));
    } finally {
      setBusy(null);
    }
  }

  const selector = (
    <SegmentedControl<PendingKind>
      variante={compu ? "segmentado" : "negro"}
      value={kind}
      onChange={setKind}
      options={[
        { value: "todas", label: "Todas" },
        { value: "personas", label: "Personas" },
        { value: "comercios", label: "Comercios" },
      ]}
    />
  );
  const vencidas = summary?.overdue ?? 0;
  const filtro = compu ? (
    <div className="mb-3 flex flex-row items-center justify-between gap-2">
      {selector}
      {summary && summary.total > 0 && (
        <p className="text-sm text-ink-soft" data-testid="cola-resumen">
          {summary.total === 1 ? "1 esperando" : `${summary.total} esperando`}
          {summary.waiting_application > 0 &&
            ` · ${summary.waiting_application} con postulación`}
          {vencidas > 0 && ` · ${vencidas === 1 ? "1 vencida" : `${vencidas} vencidas`}`}
        </p>
      )}
    </div>
  ) : (
    <div className="mb-3">
      <BloqueAdmin
        titulo="Verificación"
        bajada={
          <span data-testid="cola-resumen">
            Identidades que esperan tu revisión
            {vencidas > 0 && (
              <>
                , <strong>{vencidas === 1 ? "1 vencida" : `${vencidas} vencidas`}</strong>
              </>
            )}
            .
          </span>
        }
        cifras={[
          { valor: summary?.total ?? null, rotulo: "Esperando" },
          { valor: summary?.waiting_application ?? null, rotulo: "Con postulación" },
        ]}
      >
        {selector}
      </BloqueAdmin>
    </div>
  );

  if (loading) {
    return (
      <>
        {filtro}
        <div className={grilla}>
          <ReviewCardSkeleton compu={compu} />
          <ReviewCardSkeleton compu={compu} />
        </div>
      </>
    );
  }

  if (error) {
    return (
      <>
        {!compu && filtro}
        <ErrorBanner message={error} onRetry={load} />
      </>
    );
  }

  if (claims.length === 0) {
    return (
      <>
        {(!compu || kind !== "todas") && filtro}
        <div className={compu ? "tarjeta-compu" : "mt-2"}>
          <EmptyState
            icon={<ShieldIcon size={24} />}
            title="No hay identidades por revisar"
            queHacer="Cuando un trabajador envíe su DNI o un comercio su constancia de AFIP, aparece acá."
          />
        </div>
      </>
    );
  }

  return (
    <>
    {filtro}
    {persona && !hayPersona && !hasMore && (
      <p role="status" className="mb-3 text-sm text-ink-soft">
        Esa persona no aparece en esta lista: con este filtro no tiene una revisión pendiente, ya se resolvió o todavía no envió sus documentos.
      </p>
    )}
    <div className={grilla}>
      {ordenados.map((claim) => (
        <div
          key={claim.claim_id}
          data-testid="revision"
          data-resaltada={persona !== null && claim.user_id === persona ? "true" : undefined}
          className={`${compu ? "tarjeta-compu admin-c6" : `${TARJETA_PAPEL} p-4`}${
            persona !== null && claim.user_id === persona ? " ring-2 ring-ink" : ""
          }`}
        >
          {/* En el celular las etiquetas bajan de renglón si no entran al lado del
              nombre (320 px o la letra grande): el nombre no se parte en sílabas. */}
          <div className={`flex items-center gap-3${compu ? "" : " flex-wrap"}`}>
            <Avatar
              name={
                (isBusiness(claim) ? claim.company_name : claim.full_name) ?? "?"
              }
              size="md"
            />
            <div className={compu ? "min-w-0" : "min-w-[7.5rem] flex-1"}>
              <p className={compu ? "truncate font-semibold text-ink" : "break-words text-body font-bold leading-snug text-ink"}>
                {isBusiness(claim)
                  ? (claim.company_name ?? "Comercio")
                  : (claim.full_name ?? "Trabajador")}
              </p>
              <p className={compu ? "truncate text-xs text-ink-soft" : "break-words text-sm text-ink-soft"}>
                {isBusiness(claim)
                  ? // El nombre del titular, porque la comprobación que hace
                    // revisable una constancia es que la razón social del PDF
                    // se corresponda con el comercio que la mandó.
                    `Constancia de AFIP · ${claim.full_name ?? "titular sin nombre"}`
                  : "Documento + selfie"}
              </p>
            </div>
            {(claim.waiting_application || claim.overdue) && (
              <span className="ml-auto flex shrink-0 flex-col items-end gap-1">
                {claim.waiting_application &&
                  (compu ? (
                    <Badge tone="primary" dense>
                      Se postuló a un turno
                    </Badge>
                  ) : (
                    <Etiqueta punto>Ya se postuló</Etiqueta>
                  ))}
                {/* Pasó las 48 horas hábiles que se le dicen a la persona al
                    enviar (`review_deadline.py` en el backend). */}
                {claim.overdue && <Badge tone="danger" dense>Vencida</Badge>}
              </span>
            )}
          </div>

          <div className={compu ? "mt-3 flex flex-wrap gap-2" : "mt-3 grid grid-cols-2 gap-2"}>
            {claim.evidences.map((ev) => (
              <EvidenceThumb key={ev.evidence_id} evidence={ev} ancho={compu ? "w-32" : "w-full"} />
            ))}
          </div>

          {rejecting === claim.claim_id ? (
            <div className="mt-3">
              <TextField
                label="Motivo del rechazo (opcional)"
                value={reason}
                onChange={setReason}
                placeholder={
                  isBusiness(claim)
                    ? "Ej: la constancia no es de este comercio"
                    : "Ej: DNI ilegible"
                }
              />
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  loading={busy === `${claim.claim_id}:reject`}
                  onClick={() => decide(claim, "reject")}
                >
                  Confirmar rechazo
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setRejecting(null);
                    setReason("");
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <div className={compu ? "mt-3 flex flex-wrap gap-2" : "mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.25rem),1fr))] gap-2.5"}>
              <Button
                size={compu ? "sm" : "md"}
                variant={compu ? "secondary" : "surface"}
                className={compu ? undefined : CLARO}
                disabled={busy !== null}
                loading={busy === `${claim.claim_id}:approve`}
                onClick={() => decide(claim, "approve")}
              >
                {!compu && <CheckIcon size={19} strokeWidth={2.8} className="text-success-text" aria-hidden="true" />} Aprobar
              </Button>
              <Button
                size={compu ? "sm" : "md"}
                variant="surface"
                className={compu ? undefined : CLARO}
                disabled={busy !== null}
                onClick={() => {
                  setRejecting(claim.claim_id);
                  setReason("");
                }}
              >
                {!compu && <CloseIcon size={19} strokeWidth={2.8} className="text-danger-text" aria-hidden="true" />} Rechazar
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
    {hasMore && (
      <div className="mt-4 flex flex-col items-center gap-2">
        {moreError && (
          <p role="alert" className="text-sm text-danger-text">
            {moreError}
          </p>
        )}
        <Button variant="surface" loading={loadingMore} onClick={() => void loadMore()}>
          Ver más
        </Button>
      </div>
    )}
    </>
  );
}
