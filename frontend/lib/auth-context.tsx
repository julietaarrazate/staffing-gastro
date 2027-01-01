"use client";

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  api,
  ApiError,
  bindSessionToken,
  boundSessionToken,
  esSesionEnCookie,
  hasBoundSession,
  isAccountSuspended,
  isTransientFailure,
  NetworkError,
  nuevaSesionEnCookie,
  setAccountMismatchHandler,
  setSessionAccount,
  setTwoFactorGateHandler,
  setUnauthorizedHandler,
  NO_CONNECTION_MESSAGE,
  TIMEOUT_MESSAGE,
} from "@/lib/api";
import { conCandadoDeRenovacion } from "@/lib/candado-renovacion";
import { emitLiveRefresh } from "@/lib/live-refresh";
import {
  claimPushForAccount,
  releasePushFromAccount,
  retryPendingPushReleases,
} from "@/lib/push";
import { restartAtHome } from "@/lib/restart-at-home";
import { isSessionEndReason, loginHref, type SessionEndReason } from "@/lib/safe-next";
import { clearAllCached } from "@/lib/screen-cache";
import {
  esOtraCuenta,
  limpiarDeLaCuentaAnterior,
  recordarUltimaCuenta,
} from "@/lib/cambio-de-cuenta";
import { borrarOrigen, origenGuardado } from "@/lib/origen-alta";
import { medir } from "@/lib/analitica";
import {
  isTwoFactorChallenge,
  TWO_FACTOR_CODES,
  TWO_FACTOR_PAGE,
  twoFactorApi,
  type SessionTokens,
  type TwoFactorChallenge,
  type TwoFactorVerified,
} from "@/lib/two-factor";
import { User } from "@/lib/types";

/** Resultado de `loginWithGoogle`: o bien ya se completó la sesión, o el
 * email es nuevo y hace falta elegir rol para terminar de crear la cuenta
 * (ver `POST /auth/google` en el backend, docs/reference/ACCESO_MODERNO.md). */
export type GoogleLoginResult =
  | { requiresRole: true; email: string; fullName: string }
  | { requiresRole: false; twoFactor: boolean; sesion?: SesionAbierta };

/** La sesión que se acaba de abrir: lo que hace falta para decidir a dónde
 * sigue el ingreso (¿tiene perfil?) antes de que el contexto se actualice.
 * `token` es el identificador de la sesión (ver `lib/api.ts`), no un token. */
export type SesionAbierta = { token: string; user: User };

/** Resultado de `register`: `signedIn: false` = la cuenta quedó creada pero
 * el ingreso automático que sigue al alta fue frenado (límite de intentos u
 * otro error). La pantalla manda a `/login` con el aviso, sin cartel de error
 * (U138, U139). */
export type RegisterOutcome = { signedIn: boolean };

/** Resultado de `login`: `twoFactor` = la cuenta es admin con la
 * verificación en dos pasos y falta el código (`pendingTwoFactor`). */
export type LoginOutcome = { twoFactor: boolean; sesion?: SesionAbierta };

interface AuthState {
  user: User | null;
  /** Identifica la sesión de esta pestaña: se le pasa a `api` y cambia sólo
   * cuando la sesión cambia de manos. No es el token de acceso (ese vive en
   * una cookie que la página no puede leer, ADR-0035), salvo en «Ver como». */
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginOutcome>;
  /** `birthDate`: `AAAA-MM-DD`, obligatoria y de un mayor de 18 (U101). */
  register: (
    email: string,
    password: string,
    full_name: string,
    role: "worker" | "employer",
    birthDate: string
  ) => Promise<RegisterOutcome>;
  /** `role` y `birthDate` sólo hacen falta si el email es nuevo (ver
   * `GoogleLoginResult`); se ignoran si el email ya tiene cuenta. */
  loginWithGoogle: (
    idToken: string,
    role?: "worker" | "employer",
    birthDate?: string
  ) => Promise<GoogleLoginResult>;
  /** Acceso de invitado para la beta ("Explorar sin cuenta"): entra sin
   * registrarse validando un PIN (ver `POST /auth/guest`). */
  loginAsGuest: (pin: string, role: "worker" | "employer") => Promise<void>;
  logout: () => Promise<void>;
  /** `true` después de "Cerrar sesión" hasta el próximo ingreso. Las
   *  pantallas protegidas (`useRequireAuth`) mandan entonces a la landing y
   *  no a "/login", para no pisar la salida (ver `logout`). */
  justLoggedOut: boolean;
  /** No-null cuando la sesión terminó sin que la persona lo pidiera: la
   *  renovación fue rechazada (`vencida`) o la cuenta está suspendida. Las
   *  pantallas protegidas mandan al ingreso con ese motivo y la ruta para
   *  volver (`useRequireAuth`). Se limpia al ingresar. */
  sessionEnded: SessionEndReason | null;
  /** `true` cuando hay una sesión guardada pero el servidor no contesta
   *  (dormido, sin conexión): no se sabe todavía quién es. La cabecera
   *  muestra «Reconectando…» en vez de la de visitante, nadie manda al
   *  ingreso, y se reintenta solo. */
  reconnecting: boolean;
  /** No-null mientras una admin está "viendo como" otro usuario (ver
   * `impersonate`). Sólo expone los datos de la admin real, para el banner. */
  impersonating: { adminUser: User; readOnly: boolean } | null;
  /** "Ver como": una admin entra a la cuenta de `userId` sin conocer su
   * contraseña (`POST /admin/users/{id}/impersonate`). El token de esa
   * persona vive sólo en la memoria de esta pestaña (nunca en una cookie ni
   * en localStorage) y la sesión de la admin sigue en sus cookies, para
   * volver con `stopImpersonating`; si se recarga la página mientras se
   * impersona, se recupera la sesión de la admin y se vuelve a pedir "ver
   * como" a esa misma persona (sólo se guarda su id en sessionStorage). Si no
   * se puede, se vuelve a la cuenta admin sin error. */
  impersonate: (userId: string) => Promise<void>;
  stopImpersonating: () => void;
  /** Cambia el nombre del usuario autenticado (único dato de identidad
   *  editable desde el perfil — ni el registro por email ni el acceso con
   *  Google dejaban forma de corregirlo, Julieta 2026-07-30). */
  updateFullName: (fullName: string) => Promise<void>;
  /** Vuelve a leer la cuenta de la sesión (`GET /auth/me`): para enterarse
   *  de algo que cambió fuera de esta pestaña, como el email confirmado
   *  desde el enlace del mail. Si falla, queda lo que había. */
  refreshUser: () => Promise<void>;
  /** Login de una admin a mitad de camino: la contraseña (o Google) ya
   * pasó y falta el código de la app (ADR-0023). Vive en memoria. */
  pendingTwoFactor: { challengeToken: string } | null;
  /** Manda el código (de la app o de recuperación) y, si sirve, abre la
   * sesión. Si el desafío venció, lo descarta y tira el error. */
  completeTwoFactor: (code: string) => Promise<TwoFactorVerified>;
  cancelTwoFactor: () => void;
  /** `true` cuando el backend dijo que esta admin todavía no activó la
   * verificación: el panel sólo muestra el alta. */
  twoFactorSetupPending: boolean;
  setTwoFactorSetupPending: (pending: boolean) => void;
  /** Adopta la sesión verificada que devuelve el alta de la verificación. */
  adoptSession: <T extends SessionTokens>(open: () => Promise<T>) => Promise<T>;
}

const AuthContext = createContext<AuthState | null>(null);

// La cookie de acceso vence a los 15 minutos (ver
// `access_token_expire_minutes` en el backend); se renueva antes con la de
// renovación (30 días) para que la sesión se mantenga abierta mientras la
// app esté en uso.
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

// Con una sesión guardada y el servidor sin contestar al abrir, se vuelve a
// probar solo: a los 2, 5 y 10 segundos, y después cada 15, siempre con la
// pestaña a la vista (Render tarda cerca de un minuto en despertar).
const RECONNECT_DELAYS_MS = [2_000, 5_000, 10_000];
const RECONNECT_STEADY_MS = 15_000;

// Tope de una renovación. No es el de «cuánto espera la app» (eso es
// `AUTH_TIMEOUT_MS`): es cuándo se da por muerto el pedido. Tiene que ser
// más largo que un arranque en frío del servidor (cerca de un minuto),
// porque cortar una renovación que el servidor sí procesó deja al navegador
// con la cookie vieja (ver `tryRefresh`). Sin tope, un pedido colgado (el
// celular que vuelve de estar suspendido) bloquearía todas las siguientes.
const REFRESH_HARD_TIMEOUT_MS = 90_000;

// Tope para el chequeo de sesión al abrir la app: si el backend no responde
// en este tiempo (cold start de Render, backend caído), no colgamos la app en
// blanco — se degrada a mostrar el landing/login sin cerrar la sesión.
const AUTH_TIMEOUT_MS = 12 * 1000;

// ADR-0035: los dos tokens de la sesión viajan en cookies `HttpOnly` (nunca
// en el cuerpo que lee la app ni en localStorage): un script inyectado en la
// página no puede leerlos ni llevárselos. El navegador las adjunta solo
// (`credentials: "include"`, ver lib/api.ts). Acá sólo queda una marca SIN
// secreto para saber si vale la pena preguntar por la sesión al abrir la app:
// sin ella, cada visita anónima a la landing dispararía un pedido al pedo (una
// cookie `HttpOnly` no se puede leer desde JS para decidirlo de otra forma).
const HAS_SESSION_KEY = "staffya_has_session";
// Donde las versiones anteriores de la app guardaban el token de acceso. Ya
// no se escribe: si quedó uno, se borra al abrir la app y al cerrar la sesión.
const LEGACY_TOKEN_KEY = "staffya_token";
// Por qué se borró la marca, para las otras pestañas: sin esto no distinguen
// «cerró sesión» (van a la landing) de «la sesión venció» (van al ingreso con
// el motivo). Se escribe antes de borrar la marca y se limpia al ingresar.
const SESSION_END_KEY = "staffya_session_end";
// «Salir» a propósito, para las otras pestañas: sólo entonces limpian lo que
// guardaron de esa cuenta (borradores, etc.). Quitar `HAS_SESSION_KEY` sin
// esta marca (una recuperación que falló, la puerta de los dos pasos) no es
// una salida: la misma cuenta puede volver y retomar. Se limpia al ingresar.
const SESSION_LOGOUT_KEY = "staffya_session_logout";
// Una salida que el servidor todavía no confirmó (sin conexión): las cookies
// son `HttpOnly` y siguen en el navegador hasta que las borre él. No guarda
// nada de la sesión, sólo que falta mandarla. Se limpia al ingresar: la salida
// vieja cerraría la sesión nueva.
const SALIDA_PENDIENTE_KEY = "staffya_logout_pending";
// De qué cuenta es la sesión de este navegador (su id, que no es un
// secreto). La cookie de renovación es una sola para todas las pestañas: si
// otra pestaña ingresa con otra cuenta, la cookie pasa a ser de esa cuenta y
// ésta, que sigue mostrando la anterior, renovaría con la ajena. Con esta
// clave se entera (evento `storage`) y se recarga.
const SESSION_USER_KEY = "staffya_session_user";
// Para qué cuenta ya se recargó esta pestaña (ver `sessionMovedOn`).
const RELOADED_FOR_KEY = "staffya_reloaded_for";

// A quién se está "viendo como" en esta pestaña (el id de la persona, que no
// es un secreto; el token impersonado NUNCA se guarda). Vive en
// sessionStorage: sólo sobrevive a recargar la misma pestaña. Al recargar, la
// sesión que se recupera es la de la admin (sus cookies) y, si esta marca
// está, se vuelve a pedir "ver como" con esa sesión de admin (U131).
const IMPERSONATING_KEY = "staffya_impersonating";
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La marca guarda quién es la admin (`adminId`) y a quién ve (`userId`): si
 * en esta pestaña cambia la admin, la marca de la anterior no se usa. */
function rememberImpersonation(adminId: string, userId: string) {
  try {
    sessionStorage.setItem(IMPERSONATING_KEY, JSON.stringify({ adminId, userId }));
  } catch {
    /* sin sessionStorage: al recargar se vuelve a la cuenta admin */
  }
}

/** La marca pendiente, o `null` si no hay o no tiene forma válida (los ids se
 * interpolan en una ruta: sólo pasan si parecen un UUID). */
function pendingImpersonation(): { adminId: string; userId: string } | null {
  try {
    const raw = sessionStorage.getItem(IMPERSONATING_KEY);
    if (!raw) return null;
    const mark = JSON.parse(raw) as { adminId?: unknown; userId?: unknown };
    if (
      typeof mark.adminId === "string" &&
      typeof mark.userId === "string" &&
      UUID_SHAPE.test(mark.adminId) &&
      UUID_SHAPE.test(mark.userId)
    ) {
      return { adminId: mark.adminId, userId: mark.userId };
    }
  } catch {
    /* marca ilegible: se descarta */
  }
  return null;
}

function hasImpersonationMark(): boolean {
  try {
    return sessionStorage.getItem(IMPERSONATING_KEY) !== null;
  } catch {
    return false;
  }
}

function forgetImpersonation() {
  try {
    sessionStorage.removeItem(IMPERSONATING_KEY);
  } catch {
    /* nada que olvidar */
  }
}

/** Deja dicho, para esta pestaña y las otras, que hay una sesión abierta. */
function markSessionOpen() {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.setItem(HAS_SESSION_KEY, "1");
  localStorage.removeItem(SESSION_END_KEY);
  localStorage.removeItem(SESSION_LOGOUT_KEY);
  localStorage.removeItem(SALIDA_PENDIENTE_KEY);
}

/** Si este navegador dejó dicho que hay una sesión abierta (marca sin
 * secreto). Para la puerta de "/": mientras se verifica, quien la tiene no es
 * un visitante y no va la landing con «Ingresar». */
export function haySesionGuardada(): boolean {
  return typeof window !== "undefined" && !!localStorage.getItem(HAS_SESSION_KEY);
}

/** Qué dice el servidor al rechazar una renovación. */
function endReasonFrom(err: unknown): SessionEndReason {
  return isAccountSuspended(err) ? "suspendida" : "vencida";
}

/** La cuenta dueña de la sesión de este navegador según lo guardado, o
 * `null` si no hay sesión. */
function storedSessionOwner(): string | null {
  return localStorage.getItem(HAS_SESSION_KEY) ? localStorage.getItem(SESSION_USER_KEY) : null;
}

function clearSession() {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(HAS_SESSION_KEY);
  localStorage.removeItem(SESSION_USER_KEY);
  forgetImpersonation();
  // Los borradores de la pestaña NO se tocan acá: si la sesión vence, la misma
  // cuenta los retoma. Se limpian al salir a propósito o al entrar otra cuenta
  // (`limpiarDeLaCuentaAnterior`).
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [token, setTokenState] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [justLoggedOut, setJustLoggedOut] = useState(false);
  const [sessionEnded, setSessionEnded] = useState<SessionEndReason | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  // Sube cada vez que la sesión cambia de manos (ingreso, salida, fin). Una
  // recuperación que quedó esperando al servidor compara contra esto antes
  // de aplicar su respuesta, para no pisar a quien ingresó mientras tanto.
  const sessionEpoch = useRef(0);
  // La cuenta dueña de la sesión de esta pestaña (la admin, si está viendo
  // como otra persona). Ver `SESSION_USER_KEY`.
  const sessionUserId = useRef<string | null>(null);

  // La cuenta que se acaba de recuperar al abrir la app (ver `resumeImpersonation`).
  const restoredAccount = useRef<User | null>(null);
  const [resuming, setResuming] = useState(false);

  function rememberSessionUser(account: User) {
    // Una recuperación (no sólo un ingreso) también puede ser de otra cuenta:
    // A venció acá, B entró en otra pestaña y esta se restaura como B.
    if (esOtraCuenta(account.id)) limpiarDeLaCuentaAnterior();
    restoredAccount.current = account;
    sessionUserId.current = account.id;
    // Desde acá los pedidos de la sesión dicen de qué cuenta son.
    setSessionAccount(account.id);
    localStorage.setItem(SESSION_USER_KEY, account.id);
    recordarUltimaCuenta(account.id);
  }

  /** Al recuperar la sesión guardada: si mientras se esperaba al servidor
   * otra pestaña ingresó con otra cuenta, la sesión del navegador ya es de
   * esa cuenta y lo que contestó el servidor es de la anterior. No se pisa
   * la clave (la otra pestaña se recargaría sin motivo): se recarga ésta.
   * Una sola vez por cuenta, por si la clave hubiera quedado vieja. */
  function sessionMovedOn(me: User): boolean {
    const owner = localStorage.getItem(SESSION_USER_KEY);
    if (!owner || owner === me.id) return false;
    if (sessionStorage.getItem(RELOADED_FOR_KEY) === owner) return false;
    sessionStorage.setItem(RELOADED_FOR_KEY, owner);
    sessionEpoch.current += 1;
    clearAllCached();
    restartAtHome();
    return true;
  }
  // Snapshot de la sesión admin real mientras se está impersonando otro
  // usuario. Vive sólo en memoria (nunca en localStorage) a propósito.
  // `adminToken` es el identificador de la sesión de la admin (sus cookies
  // siguen intactas), no un token.
  const [impersonating, setImpersonating] = useState<
    { adminToken: string; adminUser: User; readOnly: boolean } | null
  >(null);
  // Lo lee el manejador de 401 (registrado una sola vez), que no ve el estado.
  const impersonatingRef = useRef(false);
  const [pendingTwoFactor, setPendingTwoFactor] = useState<{ challengeToken: string } | null>(
    null
  );
  const [twoFactorSetupPending, setTwoFactorSetupPending] = useState(false);
  // Varias pantallas reciben el mismo 403 a la vez: se actúa una sola vez.
  const leavingForReauth = useRef(false);

  /** La cuenta dueña de la sesión que hay en esta pestaña (la admin, si está
   * viendo como otra persona). Hay que leerla ANTES de borrar la sesión. */
  function sessionOwner(): string | null {
    return sessionUserId.current ?? storedSessionOwner();
  }

  /** Da de baja este dispositivo para la cuenta cuya sesión terminó acá. No
   * se espera y nunca rompe el cierre: si no llega, queda pendiente y se
   * reintenta (ver `releasePushFromAccount`). */
  function releaseDevice(accountId: string) {
    releasePushFromAccount(accountId).catch(() => {});
  }

  /** Cambia de SESIÓN (login, logout, impersonar): el `token` del contexto
   * sólo cambia acá. Renovar la sesión no pasa por acá (ver `tryRefresh` y
   * `lib/api.ts`), así que no recarga las pantallas. */
  function setToken(next: string | null) {
    bindSessionToken(next);
    setTokenState(next);
    if (next) {
      setJustLoggedOut(false);
      setSessionEnded(null);
    }
  }

  /** La sesión terminó sin que la persona lo pidiera (renovación rechazada,
   * cuenta suspendida): además de borrar lo guardado, el contexto queda sin
   * `token` ni `user`. Antes sólo se borraba lo guardado y las pantallas
   * seguían como si hubiera sesión, mostrando «No autorizado» (U112, U096).
   * `announce: false` cuando el aviso llegó de otra pestaña, que ya lo dejó
   * escrito.
   *
   * Sin sesión, este dispositivo no recibe los avisos de la cuenta: la
   * pestaña que DETECTA el fin (`announce`) lo da de baja, igual que un
   * cierre de sesión. La que sólo lo refleja no: la otra ya mandó la baja (y
   * si no llegó, quedó pendiente en `localStorage`, que es de todas), y una
   * segunda en vuelo podría llegar después de un reingreso y borrar el
   * registro nuevo. */
  function endSession(reason: SessionEndReason, { announce = true } = {}) {
    const owner = announce ? sessionOwner() : null;
    sessionEpoch.current += 1;
    sessionUserId.current = null;
    if (announce) localStorage.setItem(SESSION_END_KEY, reason);
    clearSession();
    if (owner) releaseDevice(owner);
    clearAllCached();
    impersonatingRef.current = false;
    setImpersonating(null);
    setResuming(false);
    setTwoFactorSetupPending(false);
    setReconnecting(false);
    setJustLoggedOut(false);
    setToken(null);
    setUser(null);
    setSessionEnded(reason);
  }

  // La renovación en vuelo, si hay una, y de qué sesión es. Es una sola a la
  // vez y **no se corta a los pocos segundos**: el servidor rota la cookie
  // al contestar, y un pedido cortado del lado del navegador puede haberse
  // procesado igual. El próximo saldría con la cookie vieja, y pasados 30
  // segundos el servidor lo toma por un robo: cierra todas las sesiones de
  // la cuenta. Quien no puede esperar deja de esperar (`timeoutMs`), pero el
  // pedido sigue (hasta `REFRESH_HARD_TIMEOUT_MS`) y el siguiente intento lo
  // reusa. Entre pestañas coordina el candado de `conCandadoDeRenovacion`.
  const refreshInFlight = useRef<{ epoch: number; promise: Promise<boolean> } | null>(null);
  // Ingresos en curso (ver `signIn`): mientras haya uno no arranca ninguna
  // renovación de la sesión anterior.
  const signingIn = useRef(0);
  // La salida que todavía no contestó: su respuesta borra las cookies, así
  // que un ingreso espera a que termine (ver `signIn`).
  const loggingOut = useRef<Promise<void> | null>(null);
  // `true` mientras se recupera la sesión al abrir la app (`restoreOnce`).
  const restoring = useRef(false);

  /** Renueva la sesión: el servidor rota la cookie de renovación y emite
   * una de acceso nueva. `true` si quedó renovada, `false` si la sesión ya
   * no existe. Lo que vuelve en el cuerpo no se usa. */
  function tryRefresh(timeoutMs?: number): Promise<boolean> {
    // Sin esta marca no hay (o ya no hay) sesión que renovar — el refresh
    // token real vive sólo en la cookie httpOnly, invisible para JS.
    if (!localStorage.getItem(HAS_SESSION_KEY)) {
      // Con una sesión en curso y sin la marca, la cerraron desde otro lado.
      if (hasBoundSession()) endSession("vencida", { announce: false });
      return Promise.resolve(false);
    }
    // La que está en vuelo es de otra sesión (la que había antes de un
    // ingreso o una salida): no sirve para ésta, y hasta que no termine no
    // sale otra (dos a la vez se pisan la cookie). Se contesta como «sin
    // conexión», nunca como sesión terminada.
    if (refreshInFlight.current && refreshInFlight.current.epoch !== sessionEpoch.current) {
      return Promise.reject(new NetworkError(NO_CONNECTION_MESSAGE));
    }
    if (!refreshInFlight.current) {
      // Hay un ingreso en curso: no se sabe todavía de quién va a ser la
      // sesión. Se contesta como «sin conexión» (no cierra nada).
      if (signingIn.current > 0) {
        return Promise.reject(new NetworkError(NO_CONNECTION_MESSAGE));
      }
      // La respuesta es de la sesión que había al pedirla. Si mientras tanto
      // cambió de manos (ingreso, salida, cierre desde otra pestaña, «ver
      // como»), no se aplica: ni se da por renovada, ni se da por vencida la
      // sesión de quien entró después. A quien la esperaba se
      // le contesta «sin conexión», no «tu sesión venció»: de la sesión de
      // ahora no dice nada.
      const epoch = sessionEpoch.current;
      const staleSession = () => new NetworkError(NO_CONNECTION_MESSAGE);
      // De a una pestaña por vez (CON-02): la que espera el candado sale
      // después de que la otra recibió su respuesta, con la cookie ya rotada.
      const attempt: Promise<boolean> = conCandadoDeRenovacion(() => {
        // Mientras esperaba, la sesión se cerró (acá o en otra pestaña), esta
        // pestaña cambió de sesión, u otra pestaña ingresó con otra cuenta (la
        // cookie ya es de esa cuenta): no hay nada que renovar. Se mira la
        // clave ahora, sin esperar a que llegue el evento `storage`.
        const owner = localStorage.getItem(SESSION_USER_KEY);
        if (
          sessionEpoch.current !== epoch ||
          !localStorage.getItem(HAS_SESSION_KEY) ||
          (sessionUserId.current !== null && owner !== null && owner !== sessionUserId.current)
        ) {
          return Promise.reject(staleSession());
        }
        return api.post<unknown>("/auth/refresh", undefined, null, REFRESH_HARD_TIMEOUT_MS);
      }, REFRESH_HARD_TIMEOUT_MS)
        .then(
          () => {
            if (sessionEpoch.current !== epoch) throw staleSession();
            markSessionOpen();
            // Con una sesión en curso no cambia nada acá: las cookies nuevas
            // ya las guardó el navegador y el `token` del contexto queda
            // igual. Sin sesión, la renovación ES el arranque de la sesión.
            if (!hasBoundSession()) setToken(nuevaSesionEnCookie());
            return true;
          },
          (err) => {
            // Un backend que no está (sin red, o 5xx/408/429 mientras Render
            // arranca en frío) NO es un refresh inválido: se propaga para
            // degradar sin cerrar la sesión. Sólo un rechazo real (refresh
            // vencido/revocado, 401/403) termina la sesión.
            if (isTransientFailure(err)) throw err;
            if (sessionEpoch.current !== epoch) throw staleSession();
            endSession(endReasonFrom(err));
            return false;
          }
        )
        .finally(() => {
          if (refreshInFlight.current?.promise === attempt) refreshInFlight.current = null;
        });
      refreshInFlight.current = { epoch, promise: attempt };
    }
    const inFlight = refreshInFlight.current.promise;
    if (timeoutMs == null) return inFlight;
    return new Promise<boolean>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new NetworkError(TIMEOUT_MESSAGE)),
        timeoutMs
      );
      inFlight.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  /** Espera a que termine la renovación en vuelo (contesta o llega a su
   * tope). Su respuesta trae cookie: lo que venga después tiene que salir
   * después. */
  async function settleRefresh() {
    await refreshInFlight.current?.promise.catch(() => false);
  }

  /** Todo pedido que abre una sesión pasa por acá. La respuesta de una
   * renovación trae cookie: si la de la sesión anterior llegara después de
   * la del ingreso, el navegador se quedaría con las cookies de la cuenta
   * anterior y la pestaña operaría a su nombre. Por eso primero se
   * espera a la que esté en vuelo, y mientras dura el ingreso no arranca
   * otra. Lo mismo con una salida en vuelo: su respuesta borra las cookies,
   * y si llegara después de la del ingreso dejaría a quien acaba de entrar
   * con «Tu sesión venció». */
  async function signIn<T>(send: () => Promise<T>): Promise<T> {
    signingIn.current += 1;
    try {
      await loggingOut.current;
      await settleRefresh();
      return await send();
    } finally {
      signingIn.current -= 1;
    }
  }

  // Ante un 401 de la sesión en curso, `lib/api.ts` renueva y reintenta una
  // vez. Va antes de `restoreSession` para cubrir también la cookie de acceso
  // que ya venció al abrir la app. Impersonando no se renueva: la renovación
  // es de la sesión de la admin real, no de la persona que se está viendo.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      // Vencida la sesión «ver como», recargar no la estira: se borra la marca.
      if (impersonatingRef.current) forgetImpersonation();
      return impersonatingRef.current
        ? Promise.reject(
            new ApiError(
              401,
              "Se venció el tiempo de «ver como». Volvé a tu cuenta y entrá de nuevo.",
              "impersonation_expired"
            )
          )
        : // Al abrir la app no se espera a una renovación lenta más que al
          // resto del arranque: pasado ese tope queda «Reconectando…» y la
          // renovación sigue en vuelo (los reintentos la reusan).
          tryRefresh(restoring.current ? AUTH_TIMEOUT_MS : undefined);
    });
    return () => setUnauthorizedHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tryRefresh` sólo usa setters estables y localStorage
  }, []);

  // Verificación en dos pasos (ADR-0023). Una sesión admin sin activarla
  // recibe 403 `two_factor_setup_required` en todo menos el alta: se la
  // lleva al alta. Una sesión de antes de activarla (otro dispositivo)
  // recibe `two_factor_required`: se cierra y se vuelve a ingresar.
  useEffect(() => {
    setTwoFactorGateHandler((code) => {
      if (code === TWO_FACTOR_CODES.setupRequired) {
        setTwoFactorSetupPending(true);
        if (window.location.pathname !== TWO_FACTOR_PAGE) router.replace(TWO_FACTOR_PAGE);
        return;
      }
      if (leavingForReauth.current) return;
      leavingForReauth.current = true;
      // La sesión se cierra acá: el dispositivo se da de baja como en
      // cualquier cierre. La recarga puede cortar el pedido; queda pendiente
      // y sale al abrir el ingreso.
      const owner = sessionOwner();
      clearSession();
      if (owner) releaseDevice(owner);
      clearAllCached();
      bindSessionToken(null);
      api.post("/auth/logout").catch(() => {});
      // Recarga completa: el guard de las pantallas protegidas no le gana
      // al mensaje, y no queda nada de la sesión vieja en memoria.
      window.location.replace(
        loginHref({ aviso: "codigo-requerido" })
      );
    });
    return () => setTwoFactorGateHandler(null);
  }, [router]);

  // La cookie de la sesión es una sola para todo el navegador. Si otra
  // pestaña ingresó con otra cuenta, los pedidos de ésta saldrían a nombre de
  // la otra: como dicen de qué cuenta creen ser, el servidor los rechaza
  // (409) y esta pestaña arranca de nuevo con la sesión que hay ahora. Es lo
  // mismo que hace el evento `storage` (más abajo); esto cubre la ventana
  // hasta que llega (ADR-0035, punto 3).
  const restartingForAccount = useRef(false);
  useEffect(() => {
    setAccountMismatchHandler(() => {
      if (restartingForAccount.current) return;
      restartingForAccount.current = true;
      sessionEpoch.current += 1;
      sessionUserId.current = null;
      clearAllCached();
      restartAtHome();
    });
    return () => setAccountMismatchHandler(null);
  }, []);

  /** Recupera la sesión guardada. `none`: no hay (o ya no sirve); `ok`: hay y
   * se sabe quién es; `transient`: hay, pero el servidor no contestó. No toca
   * `loading` ni `reconnecting`: eso lo decide quien llama. */
  async function restoreOnce(): Promise<"ok" | "none" | "transient"> {
    const epoch = sessionEpoch.current;
    // El token de acceso ya no se guarda (ADR-0035): si quedó el de una
    // versión anterior de la app, se borra.
    localStorage.removeItem(LEGACY_TOKEN_KEY);

    // Sin la marca de sesión no hay (30 días vencidos, cookie borrada, o
    // nunca hubo login) nada que restaurar: a login, sin pedir nada. Si un
    // intento anterior había dejado la sesión enlazada (servidor dormido) y
    // mientras tanto la cerraron desde otra pestaña, se suelta.
    if (!localStorage.getItem(HAS_SESSION_KEY)) {
      if (esSesionEnCookie(boundSessionToken())) setToken(null);
      return "none";
    }

    // Con la marca, se pregunta quién es. Si la cookie de acceso venció (o
    // todavía no existe: la app anterior no la usaba), ese pedido da 401 y
    // `lib/api.ts` renueva y reintenta solo. Todo el bloque va bajo un guard
    // de `isTransientFailure`: si el backend no responde o responde 5xx, NO
    // se cierra la sesión (las cookies siguen ahí) y se reintenta solo (ver
    // el efecto de `reconnecting`).
    restoring.current = true;
    try {
      // Un reintento (servidor dormido) sigue con la misma sesión: si cada
      // uno estrenara identificador, las pantallas se recargarían cada vez.
      const bound = boundSessionToken();
      const session = bound !== null && esSesionEnCookie(bound) ? bound : nuevaSesionEnCookie();
      if (session !== bound) setToken(session);
      try {
        const me = await api.get<User>("/auth/me", session, AUTH_TIMEOUT_MS);
        if (sessionEpoch.current !== epoch) return "ok";
        if (sessionMovedOn(me)) return "none";
        setUser(me);
        rememberSessionUser(me);
        if (me.two_factor_setup_required) setTwoFactorSetupPending(true);
        return "ok";
      } catch (err) {
        if (isTransientFailure(err)) throw err;
        // Alguien ingresó o cerró la sesión mientras esto esperaba (o la
        // renovación ya la dio por terminada): no se toca nada más.
        if (sessionEpoch.current !== epoch) return "none";
        // Otro rechazo: se prueba renovar una vez más antes de darla por
        // perdida (una cuenta suspendida se entera acá del motivo).
      }

      const refreshed = await tryRefresh(AUTH_TIMEOUT_MS);
      if (sessionEpoch.current !== epoch) return refreshed ? "ok" : "none";
      if (!refreshed) {
        // Refresh ausente/realmente vencido (no red): a login.
        clearSession();
        setToken(null);
        return "none";
      }
      try {
        const me = await api.get<User>("/auth/me", session, AUTH_TIMEOUT_MS);
        if (sessionEpoch.current !== epoch) return "ok";
        if (sessionMovedOn(me)) return "none";
        setUser(me);
        rememberSessionUser(me);
        if (me.two_factor_setup_required) setTwoFactorSetupPending(true);
        return "ok";
      } catch (err) {
        if (isTransientFailure(err)) throw err;
        if (sessionEpoch.current !== epoch) return "none";
        clearSession();
        setToken(null);
        return "none";
      }
    } catch (err) {
      // Alguien ingresó o salió mientras esto esperaba: ya no es asunto de
      // esta recuperación (ni siquiera para reintentar).
      if (sessionEpoch.current !== epoch) return "none";
      // Backend dormido/caído: no cerramos sesión.
      if (isTransientFailure(err)) return "transient";
      // Cualquier otro error inesperado tampoco debe colgar la app.
      clearSession();
      setToken(null);
      return "none";
    } finally {
      restoring.current = false;
    }
  }

  /** Entra a la cuenta de `userId` con la sesión de la admin dada (`adminToken`,
   * su identificador, y `adminUser`). Lo usan `impersonate` y la recuperación
   * al recargar. El token que devuelve el servidor es el único que la app
   * maneja a mano: vive en la memoria de esta pestaña y viaja en
   * `Authorization` (si fuera una cookie, todas las pestañas pasarían a ser
   * de la persona mirada). */
  async function enterImpersonation(adminToken: string, adminUser: User, userId: string) {
    const data = await api.post<{ access_token: string; user: User; read_only?: boolean }>(
      `/admin/users/${userId}/impersonate`,
      undefined,
      adminToken
    );
    // Una renovación de la admin que quedó en vuelo no se aplica sobre la
    // sesión de la persona que pasa a ver (saldría con el token de la admin).
    sessionEpoch.current += 1;
    // Sólo las cuentas de prueba del panel pueden escribir (PRI-09).
    setImpersonating({ adminToken, adminUser, readOnly: data.read_only !== false });
    impersonatingRef.current = true;
    rememberImpersonation(adminUser.id, userId);
    // Las pantallas pintan primero lo cacheado: sin esto, se veía un instante
    // el feed o el perfil de la admin como si fueran del usuario impersonado.
    clearAllCached();
    // `staffya_ultima_cuenta` queda con la admin a propósito: «ver como» no es
    // un cambio de cuenta (no se limpia nada) y al volver a la admin tampoco.
    setToken(data.access_token);
    setUser(data.user);
  }

  /** Tras recuperar la sesión, si la pestaña estaba "viendo como" alguien
   * (marca en sessionStorage), vuelve a entrar a esa cuenta con la sesión de
   * la admin recuperada. Si no se puede (la persona ya no existe, el
   * servidor falla, la sesión recuperada no es de una admin) se vuelve
   * limpio a la sesión de la admin, sin error y sin quedar en una pantalla
   * de otro rol. */
  async function resumeImpersonation(result: "ok" | "none" | "transient") {
    try {
      if (!hasImpersonationMark()) return;
      const mark = pendingImpersonation();
      const admin = restoredAccount.current;
      const adminToken = boundSessionToken();
      if (
        !mark ||
        result !== "ok" ||
        !admin ||
        admin.role !== "admin" ||
        admin.id !== mark.adminId ||
        !adminToken ||
        !esSesionEnCookie(adminToken)
      ) {
        forgetImpersonation();
        return;
      }
      try {
        await enterImpersonation(adminToken, admin, mark.userId);
      } catch {
        forgetImpersonation();
        router.replace("/admin");
      }
    } finally {
      setResuming(false);
    }
  }

  useEffect(() => {
    // Con una marca de «ver como» pendiente, la cuenta de la admin que se
    // recupera no se muestra: hasta resolver, `token` y `user` salen vacíos y
    // la app sigue cargando (si no, las pantallas del otro rol pedían con el
    // token de la admin y daban 403).
    if (hasImpersonationMark()) setResuming(true);
    restoreOnce().then(async (result) => {
      // Servidor dormido al abrir (U114): la app deja de esperar, pero queda
      // dicho que hay una sesión por confirmar. Antes caía a la cabecera de
      // visitante («Ingresar», «Crear cuenta») con la sesión intacta.
      if (result === "transient") setReconnecting(true);
      else await resumeImpersonation(result);
      setLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez, al abrir la app
  }, []);

  // Mientras no se sabe quién es, se vuelve a probar solo. Con la pestaña
  // oculta no se pide nada: se retoma al volver a verla o al volver la
  // conexión.
  useEffect(() => {
    if (!reconnecting) return;
    let cancelled = false;
    let running = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule() {
      timer = setTimeout(run, RECONNECT_DELAYS_MS[attempt] ?? RECONNECT_STEADY_MS);
    }
    async function run() {
      if (cancelled || running) return;
      if (document.visibilityState !== "visible") return;
      running = true;
      if (hasImpersonationMark()) setResuming(true);
      const result = await restoreOnce();
      running = false;
      if (cancelled) {
        setResuming(false);
        return;
      }
      if (result === "transient") {
        attempt += 1;
        schedule();
      } else {
        await resumeImpersonation(result);
        if (cancelled) return;
        setReconnecting(false);
        // Las pantallas que cargaron con el servidor dormido quedaron con su
        // error («Error al cargar tus turnos»): ahora que contesta, se les
        // avisa para que vuelvan a pedir lo suyo sin que nadie toque
        // «Reintentar» (prueba en la app de G7).
        if (result === "ok") emitLiveRefresh();
      }
    }
    function onWake() {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void run();
    }

    schedule();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `restoreOnce` sólo usa setters estables, refs y localStorage
  }, [reconnecting]);

  // Cerrar sesión en una pestaña cierra las otras (U115). La marca de sesión
  // es de todo el navegador; cuando otra pestaña la borra, ésta deja de tener
  // sesión también, sin volver a llamar al servidor (ya lo hizo la otra). Si
  // la otra dejó escrito un motivo, la sesión terminó sola y acá se cuenta
  // igual; si no, fue «Cerrar sesión».
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.storageArea !== localStorage) return;
      // Otra pestaña ingresó con OTRA cuenta: la cookie de renovación ya es
      // de esa cuenta. Esta pestaña no puede seguir como la anterior (su
      // próxima renovación traería el token ajeno): arranca de nuevo desde
      // el inicio, con la sesión que hay ahora.
      if (
        event.key === SESSION_USER_KEY &&
        event.newValue &&
        sessionUserId.current &&
        event.newValue !== sessionUserId.current
      ) {
        sessionEpoch.current += 1;
        sessionUserId.current = null;
        clearAllCached();
        restartAtHome();
        return;
      }
      // Otra pestaña abrió una sesión y ésta no tiene ninguna (había salido,
      // o estaba en la landing o en el ingreso): arranca con esa sesión, en
      // vez de quedarse mostrando «Ingresar» con la cuenta ya abierta. No
      // mientras ésta misma está ingresando.
      if (
        event.key === HAS_SESSION_KEY &&
        event.newValue === "1" &&
        !hasBoundSession() &&
        signingIn.current === 0
      ) {
        sessionEpoch.current += 1;
        clearAllCached();
        restartAtHome();
        return;
      }
      const markGone = event.key === null || (event.key === HAS_SESSION_KEY && event.newValue === null);
      if (!markGone || !hasBoundSession()) return;
      const reason = localStorage.getItem(SESSION_END_KEY);
      if (isSessionEndReason(reason)) {
        endSession(reason, { announce: false });
        return;
      }
      sessionEpoch.current += 1;
      sessionUserId.current = null;
      // Salida a propósito en otra pestaña: lo de esa cuenta no queda acá.
      // Sin la marca (recuperación fallida, puerta de dos pasos) sólo se
      // cierra: la misma cuenta puede volver a sus borradores.
      if (localStorage.getItem(SESSION_LOGOUT_KEY)) limpiarDeLaCuentaAnterior();
      else clearAllCached();
      impersonatingRef.current = false;
      forgetImpersonation();
      setImpersonating(null);
      setResuming(false);
      setTwoFactorSetupPending(false);
      setReconnecting(false);
      setJustLoggedOut(true);
      setToken(null);
      setUser(null);
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo setters estables, refs y localStorage
  }, []);

  useEffect(() => {
    // Durante una impersonación el `token` activo es del usuario impersonado
    // (sin renovación propia, ver `impersonate`): el auto-refresh periódico
    // no corre (renovaría la sesión de la admin, que no es la que se usa).
    if (!token || impersonating) return;
    const interval = setInterval(() => {
      // El refresh periódico puede tirar NetworkError (backend momentáneamente
      // caído); lo tragamos — el próximo tick reintenta.
      tryRefresh().catch(() => {});
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [token, impersonating]);

  // Las notificaciones de este dispositivo son de la cuenta que tiene la
  // sesión abierta acá. Es el único lugar que lo registra, y cubre todos los
  // ingresos (contraseña, Google, invitado, código de admin) y la sesión
  // recuperada al abrir la app. Una vez por sesión: `token` no cambia cuando
  // se renueva. Impersonando no se registra nada (el dispositivo es de la
  // admin, no de la persona que está viendo), y al volver tampoco: su sesión
  // es la que ya se registró.
  //
  // Tampoco se adelanta a la verificación en dos pasos de la admin
  // (ADR-0023). Con el alta pendiente no se manda: el backend lo rechazaría,
  // y sale solo cuando `adoptSession` abre la sesión verificada (token
  // nuevo). Si todavía no se sabe que está pendiente, sale y el backend lo
  // rechaza sin consecuencias: el pedido no avisa al candado (ver
  // `backgroundApi`), así que al alta, o al login, la lleva el primer pedido
  // de una pantalla y no este.
  const pushClaimedFor = useRef<string | null>(null);
  const accountId = user?.id ?? null;
  useEffect(() => {
    if (!token) {
      pushClaimedFor.current = null;
      return;
    }
    if (!accountId || impersonating || impersonatingRef.current) return;
    if (twoFactorSetupPending) return;
    if (pushClaimedFor.current === token) return;
    pushClaimedFor.current = token;
    void claimPushForAccount(token, accountId);
  }, [token, accountId, impersonating, twoFactorSetupPending]);

  // Una baja que no llegó al servidor (sin red, token vencido antes de este
  // cambio, app cerrada con el pedido en camino) queda pendiente y se
  // reintenta sola: al abrir la app, al volver la conexión y al volver la
  // pestaña al frente. La de la cuenta que tiene la sesión abierta acá no se
  // manda: ese dispositivo es suyo (la descarta su registro).
  useEffect(() => {
    function retry() {
      void retryPendingPushReleases(sessionUserId.current ?? storedSessionOwner());
    }
    function onVisible() {
      if (document.visibilityState === "visible") retry();
    }
    retry();
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  /** Abre la sesión con la respuesta de un ingreso. Las cookies ya las
   * guardó el navegador; el token que todavía viaja en el cuerpo no se usa. */
  async function startSession(tokens: SessionTokens): Promise<SesionAbierta> {
    sessionEpoch.current += 1;
    // Un ingreso nuevo en esta pestaña deja sin efecto un «ver como» por retomar.
    forgetImpersonation();
    setResuming(false);
    setReconnecting(false);
    markSessionOpen();
    const session = nuevaSesionEnCookie();
    setToken(session);
    // Fast path: el usuario viene embebido en la respuesta del login → sin un
    // `GET /auth/me` extra (un round-trip menos al backend al entrar). Fallback
    // al /auth/me sólo si no vino `user` — cubre el skew de deploy (frontend
    // nuevo contra backend viejo que todavía no lo embebe) y no rompe el login.
    const account = tokens.user ?? (await api.get<User>("/auth/me", session));
    // Otra cuenta sin haber cerrado sesión (o tras un vencimiento): nada de la
    // anterior pasa a ésta. La misma cuenta conserva sus borradores.
    setPendingTwoFactor(null);
    setUser(account);
    rememberSessionUser(account);
    // Se sabe acá, antes de que monten las pantallas (la campanita no pide
    // nada). Se ASIGNA lo que dice el servidor: entrar con otra cuenta sin
    // cerrar sesión no debe heredar la marca de la admin anterior. Un 403
    // tardío (`setupRequired`, sesiones viejas) la sigue prendiendo.
    setTwoFactorSetupPending(
      Boolean(tokens.two_factor_setup_required || account.two_factor_setup_required)
    );
    return { token: session, user: account };
  }

  async function login(email: string, password: string): Promise<LoginOutcome> {
    const data = await signIn(() =>
      api.post<SessionTokens | TwoFactorChallenge>("/auth/login", { email, password })
    );
    if (isTwoFactorChallenge(data)) {
      setPendingTwoFactor({ challengeToken: data.challenge_token });
      return { twoFactor: true };
    }
    return { twoFactor: false, sesion: await startSession(data) };
  }

  async function completeTwoFactor(code: string): Promise<TwoFactorVerified> {
    if (!pendingTwoFactor) {
      throw new ApiError(401, "El ingreso venció. Volvé a poner tu contraseña.", TWO_FACTOR_CODES.challengeInvalid);
    }
    try {
      const { challengeToken } = pendingTwoFactor;
      const result = await signIn(() => twoFactorApi.verify(challengeToken, code));
      setPendingTwoFactor(null);
      setTwoFactorSetupPending(false);
      await startSession(result);
      return result;
    } catch (err) {
      if (err instanceof ApiError && err.code === TWO_FACTOR_CODES.challengeInvalid) {
        setPendingTwoFactor(null);
      }
      throw err;
    }
  }

  function cancelTwoFactor() {
    setPendingTwoFactor(null);
  }

  /** `open` es el pedido que devuelve la sesión verificada (confirmar el alta
   * de los dos pasos). Sale después de la renovación que estuviera en vuelo:
   * su respuesta trae la cookie de la sesión anterior, y si llegara después
   * de la del alta, la próxima renovación volvería a la sesión sin verificar
   * (y la admin tendría que ingresar de nuevo). No pasa por `signIn`: este
   * pedido es de la sesión en curso y, si venció, necesita renovarla. */
  async function adoptSession<T extends SessionTokens>(open: () => Promise<T>): Promise<T> {
    await settleRefresh();
    const tokens = await open();
    leavingForReauth.current = false;
    setTwoFactorSetupPending(false);
    await startSession(tokens);
    return tokens;
  }

  /** `true` si la respuesta del alta ya trae la sesión (`user` embebido, igual
   * que `/auth/login`); el servidor anterior devolvía el usuario plano. */
  function conSesion(r: SessionTokens | User): r is SessionTokens & { user: User } {
    return typeof (r as SessionTokens).user === "object" && (r as SessionTokens).user !== null;
  }

  async function register(
    email: string,
    password: string,
    full_name: string,
    role: "worker" | "employer",
    birthDate: string
  ): Promise<RegisterOutcome> {
    // La pantalla de registro sólo llega acá con el checkbox de términos
    // marcado, y el backend guarda la constancia (versión, medio y fecha).
    // El alta ABRE la sesión (mismo cuerpo y mismas cookies que `/auth/login`),
    // así que pasa por `signIn` como todo pedido que deja cookies: espera a
    // la renovación o salida en vuelo y no deja que otra pise a la nueva.
    const created = await signIn(() =>
      api.post<SessionTokens | User>("/auth/register", {
        email,
        password,
        full_name,
        role,
        accepted_terms: true,
        birth_date: birthDate,
        // De qué enlace llegó (`lib/origen-alta.ts`); sin él, «directo».
        origen: origenGuardado() ?? undefined,
      })
    );
    borrarOrigen();
    medir("alta_completada", { rol: role, via: "formulario" });
    // Desde acá la cuenta ya existe: si abrir la sesión falla (con el servidor
    // anterior, el 429 de `/auth/login` por IP es lo más común: misma red que
    // ya probó ingresos), el error no es del alta y no se le muestra como tal.
    try {
      if (conSesion(created)) {
        await startSession(created);
      } else {
        // Servidor anterior: el alta devuelve el usuario plano, sin sesión.
        await login(email, password);
      }
    } catch {
      return { signedIn: false };
    }
    return { signedIn: true };
  }

  async function loginWithGoogle(
    idToken: string,
    role?: "worker" | "employer",
    birthDate?: string
  ): Promise<GoogleLoginResult> {
    const data = await signIn(() =>
      api.post<
        | { requires_role: true; email: string; full_name: string }
        | { requires_role?: false; user?: User }
        | TwoFactorChallenge
      >("/auth/google", {
        id_token: idToken,
        role,
        // El rol sólo viaja cuando se crea la cuenta, y `GoogleAuthButton` no
        // deja elegirlo sin marcar términos y privacidad.
        accepted_terms: role !== undefined,
        // Con el rol va la fecha de nacimiento (U101): el backend no crea la
        // cuenta sin ella ni a un menor de 18.
        birth_date: role !== undefined ? birthDate : undefined,
        origen: role !== undefined ? (origenGuardado() ?? undefined) : undefined,
      })
    );
    // Con el rol se creó la cuenta (un 2xx): el origen ya quedó guardado.
    if (role !== undefined) {
      borrarOrigen();
      medir("alta_completada", { rol: role, via: "google" });
    }

    if ("requires_role" in data && data.requires_role) {
      return { requiresRole: true, email: data.email, fullName: data.full_name };
    }
    // Admin con la verificación en dos pasos: falta el código (ADR-0023).
    if (isTwoFactorChallenge(data)) {
      setPendingTwoFactor({ challengeToken: data.challenge_token });
      return { requiresRole: false, twoFactor: true };
    }

    // Usuario embebido (mismo contrato que /auth/login); fallback a /auth/me si
    // no vino, por el mismo motivo de skew de deploy.
    const sesion = await startSession(data as SessionTokens);
    return { requiresRole: false, twoFactor: false, sesion };
  }

  async function loginAsGuest(pin: string, role: "worker" | "employer") {
    const tokens = await signIn(() =>
      api.post<SessionTokens>("/auth/guest", { pin, role })
    );
    await startSession(tokens);
  }

  async function impersonate(userId: string) {
    if (!token || !user || impersonating) return;
    await enterImpersonation(token, user, userId);
  }

  function stopImpersonating() {
    if (!impersonating) return;
    sessionEpoch.current += 1;
    impersonatingRef.current = false;
    forgetImpersonation();
    clearAllCached();
    // La cookie de acceso de la admin pudo haber vencido durante la
    // impersonación (el auto-refresh estaba apagado): el primer pedido da
    // 401 y se renueva.
    setToken(impersonating.adminToken);
    setUser(impersonating.adminUser);
    setImpersonating(null);
    router.replace("/admin");
  }

  async function updateFullName(fullName: string) {
    if (!token) return;
    const updated = await api.patch<User>("/auth/me", { full_name: fullName }, token);
    setUser(updated);
  }

  async function refreshUser() {
    if (!token || !user || impersonating) return;
    const epoch = sessionEpoch.current;
    try {
      const me = await api.get<User>("/auth/me", token);
      // Si la sesión cambió de manos mientras tanto, esta respuesta es de otra.
      if (sessionEpoch.current !== epoch || me.id !== user.id) return;
      setUser(me);
    } catch {
      /* sin conexión o sesión vencida: lo resuelve el flujo de siempre */
    }
  }

  async function logout() {
    // Si se cierra sesión mientras se está impersonando, no hay que revocar
    // la cookie de la ADMIN real (la impersonación nunca tuvo una propia, ver
    // `impersonate` más abajo — sigue siendo la de la admin, sin tocar): eso
    // sería cerrarle la sesión a la admin por error. "Cerrar sesión" en este
    // estado significa simplemente volver a la cuenta admin.
    if (impersonating) {
      stopImpersonating();
      return;
    }
    // Sin sesión, este dispositivo no recibe los avisos de la cuenta: se da
    // de baja en el servidor. No lleva la sesión (pudo haber vencido): la
    // prueba es la clave de la suscripción. No se espera: si no llega, el
    // cierre sigue, la baja queda pendiente y se reintenta sola. La
    // suscripción del navegador y el permiso no se tocan (ver
    // `claimPushForAccount`).
    const leaving = sessionOwner() ?? user?.id ?? null;
    if (leaving) releaseDevice(leaving);
    // Las cookies de la sesión son `HttpOnly`: el navegador las manda solas
    // (`credentials: "include"`, lib/api.ts) y la página no puede borrarlas.
    // El backend revoca la de renovación y limpia las dos en la respuesta.
    sessionEpoch.current += 1;
    sessionUserId.current = null;
    // Antes de quitar la marca de sesión: las otras pestañas lo leen al enterarse.
    localStorage.setItem(SESSION_LOGOUT_KEY, "1");
    clearSession();
    limpiarDeLaCuentaAnterior();
    setJustLoggedOut(true);
    setSessionEnded(null);
    setReconnecting(false);
    setTwoFactorSetupPending(false);
    setToken(null);
    setUser(null);
    // `replace` (no `push`): que "atrás" después de cerrar sesión no vuelva a
    // una pantalla protegida ya renderizada en el historial. Va a la landing
    // y no a "/login" (Julieta, 2026-10-13): desde la app instalada era la
    // única forma de volver a verla; "Ingresar" está en su encabezado.
    router.replace("/");
    localStorage.setItem(SALIDA_PENDIENTE_KEY, "1");
    await mandarSalida();
  }

  /** Le pide al servidor que revoque la sesión y borre las cookies. Si no
   * llega, queda pendiente y se reintenta (ver el efecto de abajo). */
  async function mandarSalida(): Promise<void> {
    // Si quedó una renovación en vuelo, su respuesta trae una cookie nueva y
    // válida: la salida va después, para que el servidor revoque esa y no la
    // anterior (si no, quedaría una sesión viva en este navegador).
    // Con tope: un ingreso que llegue enseguida espera a esta salida, y no
    // puede quedar esperando a un servidor que no contesta.
    const salida = (async () => {
      await settleRefresh();
      try {
        await api.post("/auth/logout", undefined, undefined, AUTH_TIMEOUT_MS);
        localStorage.removeItem(SALIDA_PENDIENTE_KEY);
      } catch (err) {
        // El usuario ya quedó deslogueado acá: no se le muestra un error.
        // Sin respuesta queda pendiente; un rechazo (la cookie ya no vale)
        // no se arregla repitiendo.
        if (!isTransientFailure(err)) localStorage.removeItem(SALIDA_PENDIENTE_KEY);
      }
    })();
    loggingOut.current = salida;
    try {
      await salida;
    } finally {
      if (loggingOut.current === salida) loggingOut.current = null;
    }
  }

  // La salida que quedó pendiente sale sola: al abrir la app, al volver la
  // conexión y al volver la pestaña al frente. Con una sesión abierta (acá o
  // en otra pestaña) o un ingreso en curso no se manda.
  useEffect(() => {
    function retry() {
      if (!localStorage.getItem(SALIDA_PENDIENTE_KEY) || localStorage.getItem(HAS_SESSION_KEY)) return;
      if (signingIn.current > 0 || loggingOut.current) return;
      void mandarSalida();
    }
    function onVisible() {
      if (document.visibilityState === "visible") retry();
    }
    retry();
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mandarSalida` sólo usa refs y localStorage
  }, []);

  // Sólo se retiene la cuenta de la admin mientras la marca siga vigente: si
  // algo la borró (cierre de sesión, otra pestaña, ingreso) y `resuming`
  // quedó arriba, no se deja la pantalla cargando para siempre.
  const holdBack = resuming && hasImpersonationMark();

  return (
    <AuthContext.Provider
      value={{
        // Con «ver como» por retomar no se asoma la cuenta de la admin.
        user: holdBack ? null : user,
        token: holdBack ? null : token,
        loading: loading || (holdBack && !reconnecting),
        login,
        register,
        loginWithGoogle,
        loginAsGuest,
        logout,
        justLoggedOut,
        sessionEnded,
        reconnecting,
        updateFullName,
        refreshUser,
        impersonating: impersonating
          ? { adminUser: impersonating.adminUser, readOnly: impersonating.readOnly }
          : null,
        impersonate,
        stopImpersonating,
        pendingTwoFactor,
        completeTwoFactor,
        cancelTwoFactor,
        twoFactorSetupPending,
        setTwoFactorSetupPending,
        adoptSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}
