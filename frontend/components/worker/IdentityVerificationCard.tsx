"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api";
import { uploadIdentityImage, type PrivateFileRef } from "@/lib/cloudinary";
import { esSubidaVencida, getErrorMessage } from "@/lib/errors";
import { checkUploadFile } from "@/lib/upload-validation";
import { medir } from "@/lib/analitica";
import {
  documentClaim,
  plazoDeRevision,
  type IdentitySummary,
} from "@/lib/identity";
import Button from "@/components/ui/Button";
import Spinner from "@/components/ui/Spinner";
import IdentityVerifiedBadge from "@/components/IdentityVerifiedBadge";
import { CameraIcon, CheckCircleIcon, ShieldIcon } from "@/components/icons";

/** Lo subido en un casillero: la referencia privada que va al backend y una
 * vista previa local (del archivo en el teléfono, no de Cloudinary: el
 * archivo subido es privado y no tiene URL que se pueda mostrar, ADR-0021). */
interface UploadedDoc {
  ref: PrivateFileRef;
  preview: string;
}

/** Un casillero para subir una imagen (DNI o selfie). Sube a Cloudinary,
 * privada; no recorta (un DNI no es un avatar). */
function DocSlot({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: UploadedDoc | null;
  onChange: (doc: UploadedDoc | null) => void;
}) {
  const { token } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    const problem = checkUploadFile(file, "image");
    if (problem) {
      setError(problem);
      return;
    }
    setUploading(true);
    try {
      if (!token) throw new Error("Tu sesión venció. Volvé a entrar para subir la foto.");
      const ref = await uploadIdentityImage(file, token);
      onChange({ ref, preview: URL.createObjectURL(file) });
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo subir la imagen"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex-1">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        aria-label={value ? `Cambiar ${label}` : `Subir ${label}`}
        // `bg-card`, no `bg-surface`: esta tarjeta vive dentro de un
        // `bg-cielo-tint` que nunca voltea, así que necesita el mismo truco
        // del círculo de arriba (fondo Y texto invierten juntos) — con
        // `bg-surface` el ícono/label quedaban en tinta clara de modo oscuro
        // sobre un fondo que seguía siendo claro (bug real, captura de
        // Julieta 2026-09-02).
        className="relative flex aspect-[3/2] w-full items-center justify-center overflow-hidden rounded-2xl bg-card text-ink-soft ring-1 ring-line transition active:scale-[0.98] disabled:opacity-70"
      >
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value.preview} alt={label} className="ph-no-capture h-full w-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1 text-xs font-semibold">
            <CameraIcon size={22} />
            {label}
          </span>
        )}
        {uploading && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/40">
            <Spinner size={22} className="text-white" />
          </span>
        )}
        {value && !uploading && (
          <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-success text-white">
            <CheckCircleIcon size={14} />
          </span>
        )}
      </button>
      <p className="mt-1 text-center text-label text-ink-soft">{hint}</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFile}
        className="hidden"
      />
      {error && <p role="alert" className="mt-1 text-center text-xs text-danger-text">{error}</p>}
    </div>
  );
}

export default function IdentityVerificationCard({
  sinSello = false,
  requerida = false,
  onStatusChange,
}: {
  /** El sello «Identidad verificada» ya lo muestra la pantalla (el chip del
   * Perfil con la dirección suave): con la identidad aprobada queda sólo la
   * nota de qué ven los comercios y qué se guarda. */
  sinSello?: boolean;
  /** Con la verificación obligatoria (`verificacion_requerida` del perfil),
   * un comercio no puede elegir a quien no la tiene: la tarjeta lo dice. */
  requerida?: boolean;
  /** Avisa el estado de la verificación cuando se conoce o cambia. */
  onStatusChange?: (status: string) => void;
} = {}) {
  const { token } = useAuth();
  const [summary, setSummary] = useState<IdentitySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Formulario de envío (visible cuando corresponde subir/reenviar).
  const [dniFront, setDniFront] = useState<UploadedDoc | null>(null);
  const [selfie, setSelfie] = useState<UploadedDoc | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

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

  const estado = summary ? (documentClaim(summary)?.status ?? "no_presentada") : null;
  useEffect(() => {
    if (estado) onStatusChange?.(estado);
  }, [estado, onStatusChange]);

  async function handleSubmit() {
    if (!token || !dniFront || !selfie) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const updated = await api.post<IdentitySummary>(
        "/identity/me/document",
        { dni_frente: dniFront.ref, selfie: selfie.ref },
        token
      );
      setSummary(updated);
      medir("identidad_enviada", { rol: "worker" });
      setDniFront(null);
      setSelfie(null);
    } catch (err) {
      // Las fotos ya no están (pasó un día sin enviarlas): los casilleros
      // vuelven a vacío para subirlas de nuevo.
      if (esSubidaVencida(err)) {
        setDniFront(null);
        setSelfie(null);
      }
      setSubmitError(getErrorMessage(err, "No se pudo enviar la verificación"));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    if (sinSello) return null;
    return (
      <div className="flex justify-center py-8">
        <Spinner size={22} className="text-ink-mute" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-4 text-center">
        <p className="text-sm text-ink-soft">No se pudo cargar tu estado de identidad.</p>
        <Button variant="ghost" onClick={() => void load()} className="mt-2">
          Reintentar
        </Button>
      </div>
    );
  }

  const claim = summary ? documentClaim(summary) : undefined;
  const status = claim?.status ?? "no_presentada";
  const showForm = status === "no_presentada" || status === "rechazada";

  if (sinSello && status === "verificada") {
    return (
      <p className="px-1 text-caption text-ink-soft">
        Los comercios ven que tu identidad está verificada. No guardamos tu DNI: sólo queda la
        constancia de la verificación.
      </p>
    );
  }

  return (
    // `ph-no-capture`: la tarjeta entera (fotos del DNI, selfie, estado) no
    // se graba ni se mide (ADR-0044, `lib/analitica.ts`).
    <div className="ph-no-capture p-4">
      {/* Encabezado con el estado actual */}
      <div className="flex items-start gap-3">
        {/* Círculo `bg-card` (blanco/carbón según tema), no `bg-cielo-tint`:
            desde el rediseño de Fase 5 esta tarjeta ENTERA ya es celeste
            (ver app/profile/page.tsx), así que el chip necesita contraste
            contra ESE fondo, no camuflarse en el mismo tono. */}
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card text-cielo-text">
          <ShieldIcon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-semibold text-ink">
            Verificación de identidad
          </p>
          {status === "verificada" ? (
            <div className="mt-1.5">
              <IdentityVerifiedBadge verified />
              <p className="mt-1.5 text-sm text-ink-soft">
                Los comercios ven que tu identidad está verificada. No guardamos
                tu DNI: sólo queda la constancia de la verificación.
              </p>
            </div>
          ) : status === "pendiente" ? (
            <p className="mt-1 text-sm text-ink-soft">
              Estamos revisando tu documento. Lo mira una persona del equipo. {plazoDeRevision(summary, claim)}
              {requerida && " Cuando esté aprobado, un comercio va a poder elegirte."} Te
              avisamos por mail apenas esté listo.
            </p>
          ) : status === "rechazada" ? (
            <p className="mt-1 text-sm font-medium text-danger-text">
              {claim?.rejection_reason
                ? `Rechazada: ${claim.rejection_reason}. Podés reenviar.`
                : "No pudimos verificarla. Probá con fotos más nítidas."}
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink-soft">
              {requerida
                ? "Es obligatoria: podés postularte igual, pero un comercio sólo puede elegirte cuando tu identidad está verificada. Subí tu DNI y una selfie; lleva un minuto."
                : "Subí tu DNI y una selfie para que un comercio pueda confiar en que sos quien decís. Lleva un minuto."}
            </p>
          )}
        </div>
      </div>

      {/* Formulario de envío / reenvío */}
      {showForm && (
        <div className="mt-4">
          <div className="flex gap-3">
            <DocSlot
              label="DNI (frente)"
              hint="Foto nítida, datos legibles"
              value={dniFront}
              onChange={setDniFront}
            />
            <DocSlot
              label="Selfie"
              hint="Tu cara, con buena luz"
              value={selfie}
              onChange={setSelfie}
            />
          </div>
          <p className="mt-3 text-label leading-relaxed text-ink-soft">
            Usamos estas imágenes sólo para verificar tu identidad. Quedan
            privadas: las ve una persona de nuestro equipo mientras revisa, y
            las eliminamos una vez revisadas (Ley 25.326). Si las subís y no
            las enviás, se borran solas al día.
          </p>
          <p className="mt-2 text-label leading-relaxed text-ink-soft" data-testid="plazo-revision">
            {plazoDeRevision(summary)}
          </p>
          {submitError && <p role="alert" className="mt-2 text-sm text-danger-text">{submitError}</p>}
          <Button
            onClick={handleSubmit}
            disabled={!dniFront || !selfie || submitting}
            motivoApagado={
              !dniFront && !selfie
                ? "Subí la foto del DNI y la selfie para enviar."
                : !dniFront
                  ? "Subí la foto del DNI para enviar."
                  : !selfie
                    ? "Subí la selfie para enviar."
                    : null
            }
            loading={submitting}
            textoCargando="Enviando…"
            className="mt-3 w-full"
          >
            {status === "rechazada" ? "Reenviar a revisión" : "Enviar a revisión"}
          </Button>
        </div>
      )}
    </div>
  );
}
