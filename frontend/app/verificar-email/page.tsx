"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError, isRateLimited, RATE_LIMITED_MESSAGE } from "@/lib/api";
import { Button, TextField } from "@/components/ui";
import PantallaAcceso from "@/components/acceso/pase/PantallaAccesoPase";
import TurnstileWidget from "@/components/TurnstileWidget";
import { FALTA_CONTROL, TURNSTILE_SITE_KEY } from "@/lib/turnstile";
import { useAuth } from "@/lib/auth-context";
import { homeDelRol } from "@/lib/home-del-rol";

type Status = "verifying" | "success" | "error" | "no-token";

// El control de seguridad no pasó: el pedido no llegó a mirar el mail, y decir
// «te mandamos» dejaría a la persona esperando uno que no salió (mismo texto
// que en `/recuperar`).
const ROBOT_MESSAGE = "No pudimos comprobar que no seas un robot. Esperá a que termine el control de seguridad y probá de nuevo.";

function VerificarEmailContent() {
  const searchParams = useSearchParams();
  // El token se guarda en estado y se saca de la barra de direcciones: así no
  // queda en el historial ni en una captura. Recargar muestra «enlace inválido».
  const [token] = useState(() => searchParams.get("token"));
  // Con sesión abierta, "Ingresar" no tiene sentido: va al inicio del rol (U042).
  const { user, refreshUser } = useAuth();
  const destino = user ? homeDelRol(user.role) : "/login";
  const [status, setStatus] = useState<Status>(token ? "verifying" : "no-token");
  const [resendEmail, setResendEmail] = useState("");
  const [resendSubmitting, setResendSubmitting] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const [limited, setLimited] = useState(false);
  // El reenvío sin sesión manda un mail: pide el control de robot, como
  // «Recuperar contraseña».
  const [robot, setRobot] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const requested = useRef(false);

  useEffect(() => {
    if (new URL(window.location.href).searchParams.has("token")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (!token || requested.current) return;
    requested.current = true;
    api
      .post("/auth/verify-email", { token })
      .then(() => {
        setStatus("success");
        // Con la sesión abierta en este navegador, la cuenta se relee: deja
        // de verse la banda de «confirmá tu email» sin recargar.
        void refreshUser();
      })
      .catch((err) => {
        if (isRateLimited(err)) setLimited(true);
        setStatus("error");
      });
    // `refreshUser` cambia de identidad en cada render: no va en la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    setResendSubmitting(true);
    setLimited(false);
    setRobot(false);
    let sentOk = true;
    try {
      await api.post("/auth/resend-verification", { email: resendEmail });
    } catch (err) {
      // Anti-enumeración: sólo se distinguen el límite de intentos (es por
      // conexión) y el control de seguridad (400), que no dicen nada del
      // mail; el resto, mismo criterio que /recuperar.
      if (isRateLimited(err)) {
        sentOk = false;
        setLimited(true);
      } else if (err instanceof ApiError && err.status === 400) {
        sentOk = false;
        setRobot(true);
      }
      // Cada token de Turnstile sirve una vez: tras un error, uno nuevo.
      setTurnstileReset((n) => n + 1);
    } finally {
      setResendSubmitting(false);
      if (sentOk) setResendSent(true);
    }
  }

  return (
    <PantallaAcceso titulo="Confirmá tu email">
      {status === "verifying" && (
        <p className="text-center text-sm text-ink-soft">Confirmando tu email…</p>
      )}

      {status === "success" && (
        <div className="text-center">
          <p className="rounded-2xl bg-success-tint px-4 py-3 text-sm font-medium text-success-text">
            Listo, tu email quedó confirmado.
          </p>
          <Link href={destino} className="mt-4 block">
            <Button type="button" fullWidth>
              {user ? "Ir al inicio" : "Ingresar"}
            </Button>
          </Link>
        </div>
      )}

      {status === "no-token" && (
        <p className="text-sm text-danger-text">El enlace no sirve: está incompleto o mal copiado.</p>
      )}

      {status === "error" && (
        <div>
          <p role="alert" className="text-sm text-danger-text">
            {limited
              ? RATE_LIMITED_MESSAGE
              : robot
                ? ROBOT_MESSAGE
                : "El enlace es inválido o venció. Pedí uno nuevo con tu email."}
          </p>
          {resendSent ? (
            <p className="mt-4 rounded-2xl bg-success-tint px-4 py-3 text-center text-sm font-medium text-success-text">
              Si corresponde, te mandamos un enlace. Si pediste uno hace poco, esperá unos minutos y revisá la carpeta de spam.
            </p>
          ) : (
            <form onSubmit={handleResend} className="mt-4 flex flex-col gap-4">
              <TextField
                type="email"
                label="Email"
                required
                placeholder="tu@email.com"
                value={resendEmail}
                onChange={setResendEmail}
              />
              <TurnstileWidget resetKey={turnstileReset} onTokenChange={setTurnstileToken} />
              <Button
                type="submit"
                fullWidth
                loading={resendSubmitting}
                textoCargando="Enviando…"
                disabled={Boolean(TURNSTILE_SITE_KEY) && !turnstileToken}
                motivoApagado={
                  Boolean(TURNSTILE_SITE_KEY) && !turnstileToken
                    ? FALTA_CONTROL
                    : null
                }
              >
                Reenviar enlace
              </Button>
            </form>
          )}
        </div>
      )}

      {/* Con el mail confirmado la salida es el botón de arriba: este enlace
          iba al mismo lugar. */}
      {status !== "success" && (
        <p className="mt-5 text-center text-sm text-ink-soft">
          <Link href={destino} className="inline-flex min-h-11 items-center font-semibold text-primary-text">
            {user ? "Volver al inicio" : "Volver a ingresar"}
          </Link>
        </p>
      )}
    </PantallaAcceso>
  );
}

export default function VerificarEmailPage() {
  return (
    <Suspense>
      <VerificarEmailContent />
    </Suspense>
  );
}
