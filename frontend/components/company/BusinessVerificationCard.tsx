"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api";
import { uploadBusinessDocument, type PrivateFileRef } from "@/lib/cloudinary";
import { esSubidaVencida, getErrorMessage } from "@/lib/errors";
import { checkUploadFile } from "@/lib/upload-validation";
import { businessClaim, plazoDeRevision, type IdentitySummary } from "@/lib/identity";
import { medir } from "@/lib/analitica";
import Button from "@/components/ui/Button";
import Spinner from "@/components/ui/Spinner";
import { CheckCircleIcon, FileTextIcon, ShieldIcon, UploadIcon } from "@/components/icons";
import IconChip from "@/components/ui/IconChip";

const ACCEPT = ".pdf,image/*";

/**
 * Verificación del comercio (ADR-0013): el análogo de
 * `IdentityVerificationCard` del trabajador, del otro lado del mercado.
 *
 * El sello "Comercio verificado" existía en `ShiftCard` desde el ADR-0011,
 * pero `company_verified` no podía dar `true` nunca porque nada creaba el
 * claim. Esta tarjeta es la pieza que faltaba.
 *
 * Por qué importa que exista, y no es simetría por prolijidad: hoy el
 * trabajador entrega DNI y selfie, y el comercio no entrega nada. El que
 * viaja a la dirección de un desconocido, trabaja y después tiene que cobrar
 * es el trabajador — la parte con más para perder y la que menos información
 * tiene sobre la otra.
 *
 * El copy no promete más de lo que hace: la revisa una persona (el método es
 * `admin_manual`), no se valida el CUIT contra AFIP. Mismo criterio que el
 * mail de verificación de identidad del trabajador.
 */
export default function BusinessVerificationCard({
  onVerifiedChange,
  enTarjeta = false,
}: {
  /** Avisa si la constancia está aprobada (para el sello del encabezado del perfil). */
  onVerifiedChange?: (verified: boolean) => void;
  /** ADR-0033 (la compu desde `lg`): la pieza es su propia `.tarjeta-compu`
   *  (ícono, título con la pastilla de estado y el texto al lado). Mismos
   *  estados, textos y acciones; sin relleno propio, lo pone la tarjeta. */
  enTarjeta?: boolean;
} = {}) {
  const { token } = useAuth();
  const [summary, setSummary] = useState<IdentitySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Referencia al archivo privado (ADR-0021), no una URL.
  const [fileRef, setFileRef] = useState<PrivateFileRef | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoadError(false);
    try {
      setSummary(await api.get<IdentitySummary>("/identity/me", token));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Quien llega por «Falta subir tu constancia» (o por el recordatorio) cae
  // sobre esta tarjeta, que está más abajo en el perfil.
  useEffect(() => {
    if (loading || window.location.hash !== "#verificacion") return;
    document.getElementById("verificacion")?.scrollIntoView({ block: "center" });
  }, [loading]);

  useEffect(() => {
    if (!summary) return;
    onVerifiedChange?.(businessClaim(summary)?.status === "verificada");
  }, [summary, onVerifiedChange]);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !token) return;
    setError(null);
    const problem = checkUploadFile(file, "business");
    if (problem) {
      setError(problem);
      return;
    }
    setUploading(true);
    try {
      setFileRef(await uploadBusinessDocument(file, token));
      setFileName(file.name);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo subir el archivo"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit() {
    if (!token || !fileRef) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.post<IdentitySummary>(
        "/identity/me/business",
        { constancia: fileRef },
        token
      );
      setSummary(updated);
      medir("identidad_enviada", { rol: "employer" });
      setFileRef(null);
      setFileName(null);
    } catch (err) {
      // La constancia ya no está (pasó un día sin enviarla): el casillero
      // vuelve a vacío para subirla de nuevo.
      if (esSubidaVencida(err)) {
        setFileRef(null);
        setFileName(null);
      }
      setError(getErrorMessage(err, "No se pudo enviar la verificación"));
    } finally {
      setSubmitting(false);
    }
  }

  // En la compu, cada estado va dentro de la tarjeta.
  const envolver = (hijos: React.ReactNode) =>
    enTarjeta ? (
      <section id="verificacion" aria-label="Verificación del comercio" className="tarjeta-compu">
        {hijos}
      </section>
    ) : (
      hijos
    );

  if (loading) {
    return envolver(
      <div className="flex justify-center py-8">
        <Spinner size={22} className="text-ink-mute" />
      </div>
    );
  }

  if (loadError) {
    return envolver(
      <div className={enTarjeta ? "text-center" : "p-4 text-center"}>
        <p className="text-sm text-ink-soft">
          No se pudo cargar el estado de tu comercio.
        </p>
        <Button variant="ghost" onClick={() => void load()} className="mt-2">
          Reintentar
        </Button>
      </div>
    );
  }

  const claim = summary ? businessClaim(summary) : undefined;
  const status = claim?.status ?? "no_presentada";
  const showForm = status === "no_presentada" || status === "rechazada";

  return envolver(
    // `ph-no-capture`: la verificación del comercio (constancia, estado)
    // no se graba ni se mide (ADR-0044, `lib/analitica.ts`).
    <div className={enTarjeta ? "ph-no-capture" : "ph-no-capture p-4"}>
      <div className={`flex items-start ${enTarjeta ? "gap-4" : "gap-3"}`}>
        {/* Mismo truco que la tarjeta del trabajador: `bg-card` (no
            `bg-cielo-tint`) porque el contenedor entero ya es celeste, así
            que el chip necesita contraste contra ESE fondo. */}
        <span
          className={
            enTarjeta
              ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--suave-campo)] text-primary-text"
              : "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card text-cielo-text"
          }
        >
          <ShieldIcon size={enTarjeta ? 20 : 18} />
        </span>
        <div className="min-w-0 flex-1">
          {enTarjeta ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h2 className="tarjeta-compu-titulo">Verificación del comercio</h2>
              {status === "verificada" && <span className="pastilla-compu pastilla-compu-ok">Comercio verificado</span>}
            </div>
          ) : (
            <p className="font-display text-base font-semibold text-ink">
              Verificación del comercio
            </p>
          )}
          {status === "verificada" ? (
            <div className={enTarjeta ? "mt-2.5" : "mt-1.5"}>
              {!enTarjeta && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cielo-tint px-2.5 py-1 text-xs font-semibold text-cielo-text">
                  <CheckCircleIcon size={13} />
                  Comercio verificado
                </span>
              )}
              <p className={`${enTarjeta ? "max-w-[68ch] text-ink-soft" : "mt-1.5 text-ink-mute"} text-sm`}>
                Los trabajadores ven este sello en tus turnos. No guardamos tu
                constancia: sólo queda el registro de la verificación.
              </p>
            </div>
          ) : status === "pendiente" ? (
            <p className="mt-1 text-sm text-ink-soft">
              Estamos revisando tu constancia. Te avisamos apenas esté lista. {plazoDeRevision(summary, claim)}
            </p>
          ) : status === "rechazada" ? (
            <p className="mt-1 text-sm font-medium text-danger-text">
              {claim?.rejection_reason
                ? `Rechazada: ${claim.rejection_reason}. Podés reenviar.`
                : "No pudimos verificarla. Revisá que se lea bien y reenviá."}
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink-soft">
              Subí la constancia de inscripción de AFIP para que los
              trabajadores vean que tu local es un negocio registrado. Un turno
              de un comercio verificado se acepta más rápido.
            </p>
          )}
        </div>
      </div>

      {showForm && (
        <div className={enTarjeta ? "mt-4 max-w-xl" : "mt-4"}>
          {/* No es un `<label>`: es un botón que abre el selector de
              archivos, no un control asociable — jsx-a11y/
              label-has-associated-control, mismo criterio que `CvUpload`. */}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="flex w-full items-center gap-3 rounded-2xl bg-card px-4 py-3 text-left ring-1 ring-line transition active:scale-[0.99] disabled:opacity-70"
          >
            <IconChip tone="trust">
              {uploading ? (
                <Spinner size={16} />
              ) : fileRef ? (
                <FileTextIcon size={17} />
              ) : (
                <UploadIcon size={17} />
              )}
            </IconChip>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">
                {fileRef ? fileName : "Subir constancia"}
              </span>
              <span className="block text-xs text-ink-mute">
                {fileRef ? "Tocá para cambiarla" : "PDF o foto, hasta 10MB"}
              </span>
            </span>
            {fileRef && !uploading && (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success text-white">
                <CheckCircleIcon size={14} />
              </span>
            )}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            onChange={handleFile}
            className="hidden"
          />

          <p className="mt-3 text-label leading-relaxed text-ink-mute">
            La bajás gratis del sitio de AFIP con tu CUIT. Queda privada: la
            revisa una persona de nuestro equipo y la eliminamos una vez
            revisada (Ley 25.326). Si la subís y no la enviás, se borra sola
            al día.
          </p>
          <p className="mt-2 text-label leading-relaxed text-ink-mute" data-testid="plazo-revision">
            {plazoDeRevision(summary)}
          </p>
          {error && <p role="alert" className="mt-2 text-sm text-danger-text">{error}</p>}
          <Button
            onClick={handleSubmit}
            disabled={!fileRef || uploading || submitting}
            motivoApagado={uploading ? "Estamos subiendo la constancia…" : !fileRef ? "Subí la constancia de AFIP para enviar." : null}
            loading={submitting}
            textoCargando="Enviando…"
            className={enTarjeta ? "mt-3" : "mt-3 w-full"}
          >
            {status === "rechazada" ? "Reenviar a revisión" : "Enviar a revisión"}
          </Button>
        </div>
      )}
    </div>
  );
}
