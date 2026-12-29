"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { destinoTrasIngreso } from "@/lib/perfil-faltante";
import { getErrorMessage } from "@/lib/errors";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { Button, TextField } from "@/components/ui";
import PantallaAcceso from "@/components/acceso/pase/PantallaAccesoPase";
import { medir } from "@/lib/analitica";
import AceptoTerminos from "@/components/acceso/AceptoTerminos";
import SugerenciaDeMail from "@/components/acceso/SugerenciaDeMail";
import { sugerenciaDeMail } from "@/lib/mail-mal-escrito";
import TurnstileWidget, { TurnstileTemprano } from "@/components/TurnstileWidget";
import { TURNSTILE_SITE_KEY } from "@/lib/turnstile";
import { useEsperaServidorOcupado } from "@/lib/use-espera-servidor-ocupado";
import { loginHref, bienvenidaHref, safeNext } from "@/lib/safe-next";
import { guardarPlanElegido, planValido } from "@/lib/plan-elegido";
import { LIMITES } from "@/lib/limites";
import { guardarAvisoMail } from "@/lib/aviso-mail";
import { motivoBloqueoRegistro } from "@/lib/registro";
import { EDAD_MINIMA, motivoFechaNacimiento, nacimientoMasReciente } from "@/lib/edad";

type Role = "worker" | "employer";

const ROLES: { value: Role; label: string }[] = [
  { value: "worker", label: "Quiero trabajar" },
  { value: "employer", label: "Necesito personal" },
];

/** `?rol=comercio|trabajador` en la URL preselecciona la pestaña — lo usan
 * los CTA de la landing ("Necesito personal" / "Quiero trabajar", ver
 * `app/page.tsx`) para no hacer elegir dos veces al visitante.
 *
 * Sin `rol` no queda nada elegido (2026-12-12): la pantalla pregunta primero
 * y el formulario aparece al elegir. Antes quedaba «trabajador» por defecto,
 * y el dueño de un bar que tocaba «Crear cuenta» en el encabezado de la
 * landing caía en el formulario equivocado sin aviso (crítica de la landing,
 * F8). */
function roleFromQuery(value: string | null): Role | null {
  if (value === "comercio") return "employer";
  if (value === "trabajador") return "worker";
  return null;
}

function RegisterForm() {
  const { register, pendingTwoFactor } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  // A dónde volver al terminar el alta (un turno compartido, por ejemplo).
  // Viene de la dirección: se valida acá y de nuevo en cada `href`/`replace`
  // que arma `lib/safe-next.ts`.
  const next = safeNext(searchParams.get("next"));
  // "Continuar con Google" con una cuenta admin que tiene la verificación en
  // dos pasos: el código se pide en /login (ADR-0023).
  useEffect(() => {
    if (pendingTwoFactor) router.replace(loginHref({ next }));
  }, [pendingTwoFactor, router, next]);
  const [fullName, setFullName] = useState("");
  // U101: `AAAA-MM-DD`. Oído es sólo para mayores de 18; no se muestra a nadie.
  const [birthDate, setBirthDate] = useState("");
  const [email, setEmail] = useState("");
  // «¿Quisiste decir …@gmail.com?»: se mira al salir del campo, no mientras
  // se escribe, y se va apenas la persona vuelve a tocar la dirección.
  const [sugerencia, setSugerencia] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  // Si la dirección no trae el rol, se pregunta (y la pregunta queda a la
  // vista después de elegir, para que las teclas no se muevan).
  const [preguntaElRol] = useState(() => roleFromQuery(searchParams.get("rol")) === null);
  const [role, setRole] = useState<Role | null>(() => roleFromQuery(searchParams.get("rol")));
  // `?plan=<code>`: el botón "Empezar con <plan>" de los precios de la
  // landing. Si la cuenta nueva es de comercio, se guarda para que al
  // terminar `/bienvenida` vaya a "Mi plan" con ese plan resaltado. Un código
  // desconocido se ignora y el alta sigue como siempre. Quien ya tiene sesión
  // (de trabajador o de comercio) y abre este link ve el formulario como
  // cualquiera: la landing no se le muestra (`LandingGate`), así que el caso
  // no sale de los precios.
  const planElegido = planValido(searchParams.get("plan"));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  // 503 `server_busy`: el botón espera los segundos que pidió el servidor.
  const { esperando: servidorOcupado, esperar } = useEsperaServidorOcupado();

  const errorNacimiento = birthDate ? (motivoFechaNacimiento(birthDate) ?? undefined) : undefined;

  // Qué falta para poder crear la cuenta: se dice debajo del botón en vez de
  // dejarlo gris sin explicación (U041).
  const motivoBloqueo = motivoBloqueoRegistro({
    nombre: fullName,
    nacimiento: birthDate,
    email,
    clave: password,
    terminos: acceptedTerms,
    falta_verificacion: Boolean(TURNSTILE_SITE_KEY) && !turnstileToken,
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (motivoBloqueo || !role || servidorOcupado) return;
    setError(null);
    setSubmitting(true);
    try {
      const { signedIn } = await register(email, password, fullName.trim(), role, birthDate);
      if (role === "employer" && planElegido) guardarPlanElegido(planElegido);
      if (!signedIn) {
        // La cuenta se creó pero el ingreso automático fue frenado: sin cartel
        // de error, al ingreso con el aviso. El plan ya quedó guardado y el
        // `next` viaja; al ingresar, `/login` sigue por `/bienvenida`.
        router.replace(loginHref({ aviso: "cuenta-creada", next }));
        return;
      }
      // Ingresó: /bienvenida avisa (una vez) que salió el mail de confirmación.
      guardarAvisoMail();
      // `replace` para no volver a /register al ir "atrás". Los dos roles pasan
      // por el onboarding de `/bienvenida` (zona+oficio para el trabajador,
      // nombre+ubicación para el comercio) — ese componente decide qué mostrar
      // según `user.role`.
      router.replace(bienvenidaHref(next));
    } catch (err) {
      esperar(err);
      setError(getErrorMessage(err, "No se pudo crear la cuenta"));
      // Cada token de Turnstile sirve una vez: tras un error, uno nuevo.
      setTurnstileReset((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PantallaAcceso titulo="Crear cuenta" columnas="7-5" bajada="Dejá tu perfil listo. Te vamos a avisar cuando arranque tu zona.">
      {/* El rol: dos teclas con los nombres de los botones de la landing; la
          elegida va llena (el tomate es de «Crear cuenta»). */}
      {preguntaElRol && (
        <p id="registro-rol" className="mb-3 text-base font-semibold text-ink">
          ¿Cómo vas a usar Oído?
        </p>
      )}
      <div role="group" aria-labelledby={preguntaElRol ? "registro-rol" : undefined} className="grid grid-cols-2 gap-3">
        {ROLES.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={role === o.value}
            onClick={() => setRole(o.value)}
            className="tecla min-h-12 px-3 py-2 text-sm font-semibold text-ink"
          >
            {o.label}
          </button>
        ))}
      </div>
      {!role && <p className="mt-3.5 text-sm text-ink-soft">Elegí una opción para seguir.</p>}

      {role && (
        <>
          <form
            onSubmit={handleSubmit}
            // Medición anónima (ADR-0044): la primera vez que toca el formulario.
            onFocusCapture={() => medir("alta_iniciada", { via: "formulario" })}
            className="acceso-form-dos mt-5 flex flex-col gap-4"
          >
            <TextField
              label="Nombre completo"
              name="name"
              autoComplete="name"
              value={fullName}
              onChange={setFullName}
              required
              maxLength={LIMITES.nombre}
            />
            <div>
              <TextField
                type="date"
                label="Fecha de nacimiento"
                name="bday"
                autoComplete="bday"
                value={birthDate}
                onChange={setBirthDate}
                max={nacimientoMasReciente()}
                required
                // Sólo con la fecha completa: mientras se escribe no hay error.
                error={errorNacimiento}
              />
              {!errorNacimiento && (
                <p className="mt-1.5 text-xs text-ink-soft">
                  Oído es para mayores de {EDAD_MINIMA} años. No se la mostramos a nadie.
                </p>
              )}
            </div>
            <div>
              <TextField
                type="email"
                name="email"
                autoComplete="email"
                label="Email"
                value={email}
                onChange={(valor) => {
                  setEmail(valor);
                  setSugerencia(null);
                }}
                onBlur={() => setSugerencia(sugerenciaDeMail(email))}
                placeholder="tu@email.com"
                required
              />
              {sugerencia && (
                <SugerenciaDeMail
                  sugerencia={sugerencia}
                  alCorregir={() => {
                    setEmail(sugerencia);
                    setSugerencia(null);
                  }}
                />
              )}
            </div>
            <div>
              <TextField
                type="password"
                name="new-password"
                autoComplete="new-password"
                label="Contraseña"
                value={password}
                onChange={setPassword}
                required
                minLength={LIMITES.contrasenaMin}
                maxLength={LIMITES.contrasenaMax}
              />
              {/* El requisito, fijo debajo: en el texto de ejemplo se iba al escribir. */}
              <p className="mt-1.5 text-xs text-ink-soft">Mínimo {LIMITES.contrasenaMin} caracteres.</p>
            </div>
            <AceptoTerminos checked={acceptedTerms} onChange={setAcceptedTerms} />
            {error && (
              <p role="alert" className="text-sm text-danger-text">
                {error}
              </p>
            )}
            <TurnstileWidget resetKey={turnstileReset} onTokenChange={setTurnstileToken} />
            <Button
              type="submit"
              fullWidth
              loading={submitting}
              textoCargando="Creando tu cuenta…"
              disabled={Boolean(motivoBloqueo) || servidorOcupado}
              motivoApagado={
                motivoBloqueo ? (
                  <span data-testid="motivo-crear-cuenta">{motivoBloqueo}</span>
                ) : servidorOcupado ? (
                  "Hay mucha gente entrando a la vez. Se habilita solo en unos segundos."
                ) : null
              }
            >
              Crear cuenta
            </Button>
          </form>

          {/* Cuenta nueva por Google → onboarding. `/bienvenida` reenvía solo
              al comercio a su panel (o a "Mi plan" si eligió uno en la
              landing). El rol y la aceptación de términos son los del formulario
              (una sola casilla, sin volver a preguntar); el rol vuelve acá para
              guardar el plan. */}
          <GoogleAuthButton
            rolElegido={role}
            terminosAceptados={acceptedTerms}
            nacimientoElegido={birthDate}
            onDone={async (isNewAccount, nuevoRol, sesion) => {
              if (isNewAccount && nuevoRol === "employer" && planElegido) guardarPlanElegido(planElegido);
              router.replace(isNewAccount ? bienvenidaHref(next) : await destinoTrasIngreso(sesion, next));
            }}
          />
        </>
      )}

      <div className="acceso-pie-dos">
        <p className="mt-5 text-center text-sm text-ink-soft">
          ¿Ya tenés cuenta?{" "}
          <Link href={loginHref({ next })} className="font-semibold text-primary-text">
            Ingresá
          </Link>
        </p>
        {/* La recuperación existía (`/recuperar`) pero sólo se llegaba desde
            /login: quien intentaba registrarse con un email ya usado quedaba
            sin salida visible. */}
        <p className="mt-2 text-center text-sm text-ink-soft">
          ¿Olvidaste tu contraseña?{" "}
          <Link href="/recuperar" className="font-semibold text-primary-text">
            Recuperala
          </Link>
        </p>
      </div>
    </PantallaAcceso>
  );
}

export default function RegisterPage() {
  return (
    <>
      <TurnstileTemprano />
      <Suspense>
        <RegisterForm />
      </Suspense>
    </>
  );
}
