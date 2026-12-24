import { api, ApiError } from "@/lib/api";
import { bienvenidaHref } from "@/lib/safe-next";
import type { User, UserRole } from "@/lib/types";

/**
 * La cuenta existe pero su perfil no: la persona cerró la app (o recargó, o
 * volvió atrás) en medio de `/bienvenida` (U034, U035).
 *
 * Lo que responde el backend en ese caso, y de lo que depende esto:
 * - `GET /workers/me/profile` → 404 «Todavía no creaste tu perfil de trabajador»
 * - `GET /companies/me/profile` → 404 «Todavía no creaste tu perfil de comercio»
 * - `GET /shifts/me` (panel del comercio) → 400 «Primero creá tu perfil de
 *   comercio para publicar turnos»
 * - `GET /shifts/mine`, `GET /applications/mine` y postularse → 400 «Primero
 *   creá tu perfil de trabajador»
 * El admin no tiene perfil: nunca se le pide.
 */

const RUTA_PERFIL: Partial<Record<UserRole, string>> = {
  worker: "/workers/me/profile",
  employer: "/companies/me/profile",
};

/** Sólo el 404 del propio perfil cuenta como «falta». Un error de red o un
 * 500 no: no se manda a nadie a la bienvenida por una falla pasajera. */
export function esPerfilInexistente(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

/** Sin perfil el servidor responde 400, pero un 400 solo no alcanza para
 * decirlo (no se compara el texto del mensaje): se confirma preguntando por el
 * perfil, como `faltaPerfil`. */
export async function faltaPerfilTras400(err: unknown, token: string, role: UserRole): Promise<boolean> {
  if (!(err instanceof ApiError) || err.status !== 400) return false;
  return faltaPerfil(token, role);
}

/** Quién muestra el aviso (`components/PerfilSinTerminar.tsx`): recibe a dónde
 * volver después de completar el perfil. */
let alFaltarElPerfil: ((volverA: string) => void) | null = null;

export function setPerfilFaltanteHandler(handler: ((volverA: string) => void) | null) {
  alFaltarElPerfil = handler;
}

/** Si a quien se postula le falta el perfil, abre el aviso con el botón para
 * completarlo y devuelve `true`: quien llama no muestra su error de siempre. */
export async function avisarSiFaltaPerfil(err: unknown, token: string, shiftId: string): Promise<boolean> {
  if (!alFaltarElPerfil || !(await faltaPerfilTras400(err, token, "worker"))) return false;
  alFaltarElPerfil(`/turno/${shiftId}`);
  return true;
}

/** `true` si la cuenta es de un rol con perfil y todavía no lo creó. */
export async function faltaPerfil(token: string, role: UserRole): Promise<boolean> {
  const ruta = RUTA_PERFIL[role];
  if (!ruta) return false;
  try {
    await api.get(ruta, token);
    return false;
  } catch (err) {
    return esPerfilInexistente(err);
  }
}

/** A dónde sigue el ingreso: a la bienvenida (que después vuelve a `next`) si
 * falta el perfil de su rol, y si no al destino de siempre. */
export async function destinoTrasIngreso(
  sesion: { token?: string; user?: User } | undefined,
  next: string | null,
  porDefecto = "/"
): Promise<string> {
  const destino = next ?? porDefecto;
  if (!sesion?.token || !sesion.user) return destino;
  return (await faltaPerfil(sesion.token, sesion.user.role)) ? bienvenidaHref(next) : destino;
}
