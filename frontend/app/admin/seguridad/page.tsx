"use client";

// "Seguridad": la verificación en dos pasos de la cuenta admin (ADR-0023).
//
// Sin activar, es el alta: QR (o la clave a mano), el código de la app y los
// códigos de recuperación, que se muestran una sola vez. Es lo único que
// puede abrir una admin sin la verificación: el resto del panel le responde
// 403 y `AuthProvider` la trae acá.
//
// Activa: desde cuándo, cuántos códigos de recuperación le quedan, generar
// códigos nuevos y cambiar de celular (las dos piden un código actual).

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatShiftDate } from "@/lib/datetime";
import { getErrorMessage } from "@/lib/errors";
import {
  formatSecret,
  isCompleteCode,
  sanitizeAppCode,
  TWO_FACTOR_CODES,
  twoFactorApi,
  type TwoFactorSetup,
  type TwoFactorStatus,
} from "@/lib/two-factor";
import { Button, CuadroPapel, ErrorBanner, Renglon, Skeleton, TextField } from "@/components/ui";
import { CheckIcon, ChevronRightIcon, CopyIcon, KeyIcon, ShieldIcon, SmartphoneIcon } from "@/components/icons";
import BloqueAdmin, { HojaEnBloque, TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { AdminHeading } from "@/components/admin/AdminStats";
import RecoveryCodesPanel from "@/components/admin/RecoveryCodesPanel";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";
import { useListo } from "@/lib/use-listo";
import dynamic from "next/dynamic";

// `uqr` (~27 KB) sólo hace falta en el paso del QR; el hueco reserva los 200 px.
const TotpQr = dynamic(() => import("@/components/admin/TotpQr"), {
  ssr: false,
  loading: () => <div className="h-[200px] w-[200px] animate-pulse rounded-xl bg-surface" />,
});

type Phase =
  | { name: "loading" }
  | { name: "intro" }
  | { name: "scan"; setup: TwoFactorSetup; changingPhone: boolean }
  | { name: "codes"; codes: string[]; afterEnrollment: boolean; changingPhone: boolean }
  | { name: "active" };

const BAJADA = "Verificación en dos pasos: además de la contraseña, un código de tu celular.";

const NOT_CONFIGURED_MESSAGE =
  "Falta configurar la clave del servidor (TWO_FACTOR_ENCRYPTION_KEY en Render). Sin ella no se puede activar.";

function messageFor(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.code === TWO_FACTOR_CODES.notConfigured) {
    return NOT_CONFIGURED_MESSAGE;
  }
  return getErrorMessage(err, fallback);
}

export default function AdminSecurityPage() {
  const { token, user, adoptSession, setTwoFactorSetupPending } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      const s = await twoFactorApi.status(token);
      setStatus(s);
      setTwoFactorSetupPending(!s.enabled);
      setPhase(s.enabled ? { name: "active" } : { name: "intro" });
    } catch (err) {
      setError(messageFor(err, "No se pudo ver el estado de la verificación"));
    }
  }, [token, setTwoFactorSetupPending]);

  // Sólo al entrar: al activarla cambia el token (sesión nueva) pero el
  // estado ya se conoce, y recargar borraría los códigos en pantalla.
  useEffect(() => {
    if (token && status === null) void load();
  }, [token, status, load]);

  async function start(currentCode?: string) {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const setup = await twoFactorApi.setup(token, currentCode);
      setPhase({ name: "scan", setup, changingPhone: Boolean(currentCode) });
    } catch (err) {
      setError(messageFor(err, "No se pudo empezar la activación"));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(code: string, changingPhone: boolean) {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      // Sesión nueva, ya verificada: las demás de la cuenta se cerraron.
      const result = await adoptSession(() => twoFactorApi.confirm(token, code));
      setStatus({
        enabled: true,
        enabled_at: status?.enabled_at ?? new Date().toISOString(),
        recovery_codes_left: result.recovery_codes.length,
      });
      setPhase({
        name: "codes",
        codes: result.recovery_codes,
        afterEnrollment: !changingPhone,
        changingPhone,
      });
    } catch (err) {
      setError(messageFor(err, "No se pudo verificar el código"));
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(code: string) {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const { recovery_codes } = await twoFactorApi.regenerateCodes(token, code);
      setStatus((s) => (s ? { ...s, recovery_codes_left: recovery_codes.length } : s));
      setPhase({ name: "codes", codes: recovery_codes, afterEnrollment: false, changingPhone: false });
    } catch (err) {
      setError(messageFor(err, "No se pudieron generar códigos nuevos"));
    } finally {
      setBusy(false);
    }
  }

  // ADR-0033 (maquetas `compu-tarjetas/admin-seguridad*.html`): desde `lg` cada
  // paso es una o dos tarjetas de la grilla de 12 (el alta, sin menú, a todo el ancho).
  const compu = useEsCompu();
  return (
    <div className={compu ? "admin-grilla admin-grilla-alta" : "max-w-[640px]"}>
      <AdminHeading title="Seguridad" subtitle={BAJADA} />
      {/* Celular y tablet: el bloque está en todos los pasos; con la verificación
          activa lo dibuja `ActiveStep`, con sus acciones apoyadas. */}
      {!compu && phase.name !== "active" && <BloqueAdmin titulo="Seguridad" bajada={BAJADA} />}
      {error && (
        <div className={compu ? "admin-c12" : "mt-4"}>
          <ErrorBanner message={error} onRetry={phase.name === "loading" ? load : undefined} />
        </div>
      )}

      {phase.name === "loading" && !error && <Skeleton className={`mt-5 h-48 w-full ${compu ? "admin-c12" : ""}`} />}

      {phase.name === "intro" &&
        (() => {
          const alta = (
            <>
              <p className={compu ? "max-w-[68ch] text-ink" : "text-sm text-ink-soft"}>
                El panel de admin muestra datos de personas y sus documentos. Para entrar vas a usar tu
                contraseña y un código de 6 dígitos que cambia cada 30 segundos en una app
                autenticadora (Google Authenticator, Microsoft Authenticator, 1Password…).
              </p>
              <Button className="mt-4 lg:w-fit" fullWidth loading={busy} onClick={() => start()}>
                Activar la verificación
              </Button>
            </>
          );
          return compu ? (
            <div className="tarjeta-compu tarjeta-protagonista admin-c12">{alta}</div>
          ) : (
            <TarjetaPapel className="mt-3 p-5">{alta}</TarjetaPapel>
          );
        })()}

      {phase.name === "scan" && (
        <ScanStep
          setup={phase.setup}
          changingPhone={phase.changingPhone}
          busy={busy}
          onConfirm={(code) => confirm(code, phase.changingPhone)}
          onCancel={phase.changingPhone ? () => setPhase({ name: "active" }) : undefined}
        />
      )}

      {phase.name === "codes" && (
        <CodesStep
          codes={phase.codes}
          email={user?.email ?? ""}
          title={
            phase.afterEnrollment
              ? "Listo: la verificación está activa"
              : phase.changingPhone
                ? "Listo: tu celular nuevo quedó configurado"
                : "Códigos de recuperación nuevos"
          }
          doneLabel={phase.afterEnrollment ? "Ir al panel" : "Listo"}
          onDone={() =>
            phase.afterEnrollment ? router.replace("/admin") : setPhase({ name: "active" })
          }
        />
      )}

      {phase.name === "active" && status && (
        <ActiveStep status={status} busy={busy} onRegenerate={regenerate} onChangePhone={start} />
      )}
    </div>
  );
}

function ScanStep({
  setup,
  changingPhone,
  busy,
  onConfirm,
  onCancel,
}: {
  setup: TwoFactorSetup;
  changingPhone: boolean;
  busy: boolean;
  onConfirm: (code: string) => void;
  onCancel?: () => void;
}) {
  const [code, setCode] = useState("");
  const [copiada, avisarCopiada] = useListo("Copiada");
  const [fieldError, setFieldError] = useState<string | null>(null);

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(setup.secret);
      avisarCopiada();
    } catch {
      // La clave sigue a la vista para copiarla a mano.
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isCompleteCode(code, "app")) {
      setFieldError("Escribí los 6 dígitos que muestra la app.");
      return;
    }
    setFieldError(null);
    onConfirm(code);
  }

  const compu = useEsCompu();
  const paso1 = (
    <>
      <StepLabel n={1}>
        {changingPhone ? "En el celular nuevo, escaneá" : "Escaneá"} este código con tu app
        autenticadora.
      </StepLabel>
      <div className="mt-4 flex justify-center">
        <TotpQr value={setup.otpauth_uri} />
      </div>
      <p className="mt-4 text-sm text-ink-soft">¿No podés escanearlo? Cargá esta clave a mano:</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-words campo px-3 py-2.5 font-mono text-sm text-ink">
          {formatSecret(setup.secret)}
        </code>
        <Button
          variant="surface"
          size="sm"
          onClick={copySecret}
          className="max-lg:min-h-11!"
          aria-label="Copiar la clave"
          leftIcon={<CopyIcon size={16} />}
          listo={copiada}
        >
          Copiar
        </Button>
      </div>
    </>
  );
  const paso2 = (
    <form onSubmit={submit} className={`${compu ? "" : "mt-6"} flex flex-col gap-3`}>
      <StepLabel n={2}>Escribí el código de 6 dígitos que muestra la app.</StepLabel>
      <TextField
        label="Código de la app"
        name="one-time-code"
        autoComplete="one-time-code"
        inputMode="numeric"
        value={code}
        onChange={(v) => setCode(sanitizeAppCode(v))}
        placeholder="123456"
        maxLength={6}
        error={fieldError ?? undefined}
      />
      <Button type="submit" fullWidth loading={busy}>
        {changingPhone ? "Usar este celular" : "Activar"}
      </Button>
      {onCancel && (
        <Button variant="ghost" size="sm" className="max-lg:min-h-11!" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
      )}
    </form>
  );

  if (compu) {
    return (
      <>
        <TarjetaAdmin className="admin-c6">{paso1}</TarjetaAdmin>
        <TarjetaAdmin className="admin-c6">{paso2}</TarjetaAdmin>
      </>
    );
  }
  return (
    <TarjetaPapel className="mt-3 p-5">
      {paso1}
      {paso2}
    </TarjetaPapel>
  );
}

function CodesStep({
  codes,
  email,
  title,
  doneLabel,
  onDone,
}: {
  codes: string[];
  email: string;
  title: string;
  doneLabel: string;
  onDone: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const compu = useEsCompu();
  const texto = (
    <>
      <p className="flex items-center gap-2 text-h3 font-bold text-ink">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-success-tint text-success-text">
          <CheckIcon size={16} />
        </span>
        {title}
      </p>
      <p className="mt-2 text-sm text-ink-soft">
        Guardá estos códigos de recuperación fuera del celular. Si no lo tenés a mano, cada código
        te deja entrar una vez. <span className="font-semibold text-ink">No los vamos a volver a mostrar.</span>
      </p>
      <div className="mt-4">
        <RecoveryCodesPanel codes={codes} email={email} />
      </div>
    </>
  );
  const confirmar = (
    <>
      <label className={`${compu ? "" : "mt-5"} flex items-start gap-2.5 text-sm text-ink-soft`}>
        <input
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-line accent-primary"
        />
        <span>Los guardé en un lugar seguro.</span>
      </label>
      <Button
        className="mt-4"
        fullWidth
        disabled={!saved}
        motivoApagado={saved ? null : "Marcá «Los guardé en un lugar seguro» para seguir."}
        onClick={onDone}
      >
        {doneLabel}
      </Button>
    </>
  );
  if (compu) {
    return (
      <>
        <TarjetaAdmin className="admin-c7">{texto}</TarjetaAdmin>
        <TarjetaAdmin className="admin-c5">{confirmar}</TarjetaAdmin>
      </>
    );
  }
  return (
    <TarjetaPapel className="mt-3 p-5">
      {texto}
      {confirmar}
    </TarjetaPapel>
  );
}

function ActiveStep({
  status,
  busy,
  onRegenerate,
  onChangePhone,
}: {
  status: TwoFactorStatus;
  busy: boolean;
  onRegenerate: (code: string) => void;
  onChangePhone: (code: string) => void;
}) {
  const [action, setAction] = useState<"codes" | "phone" | null>(null);
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const fewLeft = status.recovery_codes_left <= 3;

  function open(next: "codes" | "phone") {
    setAction(next);
    setCode("");
    setFieldError(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = code.trim();
    if (!isCompleteCode(trimmed, "app") && !isCompleteCode(trimmed, "recovery")) {
      setFieldError("Escribí el código de la app o uno de recuperación.");
      return;
    }
    setFieldError(null);
    if (action === "codes") onRegenerate(trimmed);
    else onChangePhone(trimmed);
  }

  const compu = useEsCompu();
  const estado = (
    <>
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success-tint text-success-text">
          <ShieldIcon size={18} />
        </span>
        <div>
          <p className="font-semibold text-ink">Activa</p>
          <p className="text-sm text-ink-soft">
            Desde el {status.enabled_at ? formatShiftDate(status.enabled_at) : "—"}.
          </p>
        </div>
      </div>
      <p
        className={
          fewLeft
            ? "mt-4 rounded-xl bg-warning-tint px-3.5 py-2.5 text-sm font-medium text-warning-text"
            : "mt-4 text-sm text-ink-soft"
        }
      >
        Te quedan {status.recovery_codes_left} códigos de recuperación.
        {fewLeft && " Generá códigos nuevos."}
      </p>
    </>
  );
  const formulario = action && (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <p className="text-sm text-ink-soft">
            {action === "codes"
              ? "Los códigos anteriores dejan de servir."
              : "El celular actual deja de servir cuando confirmes el nuevo."}{" "}
            Para seguir, escribí el código de la app o uno de recuperación.
          </p>
          <TextField
            label="Código actual"
            name="current-code"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            placeholder="123456 o xxxx-xxxx-xxxx"
            maxLength={20}
            error={fieldError ?? undefined}
          />
          <Button type="submit" fullWidth loading={busy}>
            {action === "codes" ? "Generar códigos nuevos" : "Seguir"}
          </Button>
          <Button variant="ghost" size="sm" className="max-lg:min-h-11!" onClick={() => setAction(null)} disabled={busy}>
            Cancelar
          </Button>
        </form>
      );

  const acciones = (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Button
          variant="surface"
          size="sm"
          onClick={() => open("codes")}
          disabled={busy}
          className={action === "codes" ? "ring-2 ring-ink/40" : undefined}
        >
          Generar códigos nuevos
        </Button>
        <Button
          variant="surface"
          size="sm"
          onClick={() => open("phone")}
          disabled={busy}
          leftIcon={<SmartphoneIcon size={16} />}
          className={action === "phone" ? "ring-2 ring-ink/40" : undefined}
        >
          Cambiar de celular
        </Button>
      </div>
      {formulario}
    </>
  );

  if (compu) {
    // El estado protagonista (5) y las acciones (7); «Código actual» se abre
    // debajo de las acciones, en la misma tarjeta.
    return (
      <>
        <TarjetaAdmin protagonista className="admin-c5">
          {estado}
        </TarjetaAdmin>
        <TarjetaAdmin titulo="Códigos y celular" className="admin-c7">
          {acciones}
        </TarjetaAdmin>
      </>
    );
  }
  const opcion = (cual: "codes" | "phone", texto: string, icono: React.ReactNode) => (
    <Renglon
      onTocar={() => open(cual)}
      className={action === cual ? "ring-2 ring-inset ring-ink/40" : undefined}
      icono={<CuadroPapel>{icono}</CuadroPapel>}
      titulo={texto}
      derecha={<ChevronRightIcon size={18} aria-hidden="true" className="text-ink-soft" />}
    />
  );
  const quedan = `Te quedan ${status.recovery_codes_left} códigos de recuperación.`;
  return (
    <>
      <BloqueAdmin
        titulo="Seguridad"
        bajada={
          <>
            Verificación en dos pasos. <strong>Activa</strong> desde el{" "}
            {status.enabled_at ? formatShiftDate(status.enabled_at) : "—"}.
          </>
        }
        cifras={[{ valor: status.recovery_codes_left, rotulo: "Códigos de recuperación" }]}
      >
        <HojaEnBloque>
          <fieldset disabled={busy} className="min-w-0">
            <ul className="divide-y divide-line">
              {opcion("codes", "Generar códigos nuevos", <KeyIcon size={19} />)}
              {opcion("phone", "Cambiar de celular", <SmartphoneIcon size={19} />)}
            </ul>
          </fieldset>
          {/* Se abre pegado a lo que se tocó. */}
          {formulario && <div className="border-t border-line pb-3">{formulario}</div>}
        </HojaEnBloque>
      </BloqueAdmin>
      <p
        className={
          fewLeft
            ? "mt-3 rounded-xl bg-warning-tint px-3.5 py-2.5 text-sm font-medium text-warning-text"
            : "mt-3 px-1 text-sm text-ink-soft"
        }
      >
        {quedan}
        {fewLeft ? " Generá códigos nuevos." : " Cada uno te deja entrar una vez si no tenés el celular."}
      </p>
    </>
  );
}

function StepLabel({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 text-sm font-semibold text-ink">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cielo-tint font-mono text-xs text-cielo-text">
        {n}
      </span>
      <span className="pt-0.5">{children}</span>
    </p>
  );
}
