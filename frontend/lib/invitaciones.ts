/**
 * «Invitar a mi turno» (ADR-0046): tipos, textos y reglas que comparten la
 * ficha, Buscar, Recomendados, el Inicio y «Mis turnos».
 */
import { MINUTOS_DESDE_LA_INVITACION, medir } from "@/lib/analitica";
import type { Shift } from "@/lib/types";

export type EstadoInvitacion = "vigente" | "aceptada" | "rechazada" | "vencida" | "cubierto" | "cancelado";

/** Una invitación vista por el comercio (`GET /shifts/{id}/invitations`). */
export interface InvitacionDelTurno {
  id: string;
  shift_id: string;
  worker_profile_id: string;
  worker_name: string | null;
  status: EstadoInvitacion;
  created_at: string | null;
  expires_at: string;
  responded_at: string | null;
}

/** Una invitación vista por quien la recibió (`GET /shifts/invitations/mine`). */
export interface MiInvitacion {
  id: string;
  status: EstadoInvitacion;
  created_at: string | null;
  expires_at: string;
  responded_at: string | null;
  shift: Shift;
}

/** Lo que se le dice a quien trabaja de cada estado. */
export const ESTADO_PARA_QUIEN_TRABAJA: Record<EstadoInvitacion, string> = {
  vigente: "Te esperan",
  aceptada: "Vas",
  rechazada: "Dijiste que no",
  vencida: "Venció",
  cubierto: "Ya se cubrió",
  cancelado: "Se canceló",
};

/** Lo que ve el comercio de cada estado. */
export const ESTADO_PARA_EL_COMERCIO: Record<EstadoInvitacion, string> = {
  vigente: "Esperando respuesta",
  aceptada: "Aceptó",
  rechazada: "Dijo que no",
  vencida: "No respondió a tiempo",
  cubierto: "El turno ya se cubrió",
  cancelado: "Turno cancelado",
};

/** Debajo de «Voy»: qué pasa al tocarlo. */
export const NOTA_DEL_VOY = "Al tocar «Voy» quedás confirmado para este turno.";

/**
 * Plazos por urgencia: espejo de `shift/domain/invitacion.py`. Valen para
 * el vencimiento de la invitación y para el empujón del panel («Nadie se
 * postuló todavía»).
 */
export const TURNO_INMINENTE_MS = 3 * 3_600_000;
export const TURNO_DEL_DIA_MS = 24 * 3_600_000;
export const PLAZO_TURNO_INMINENTE_MS = 15 * 60_000;
export const PLAZO_TURNO_DEL_DIA_MS = 3_600_000;
export const PLAZO_TURNO_LEJANO_MS = 4 * 3_600_000;

/** El plazo según cuánto falta, desde `desde`, para que empiece el turno. */
export function plazoPorUrgencia(startAt: string, desde: Date): number {
  const falta = new Date(startAt).getTime() - desde.getTime();
  if (falta < TURNO_INMINENTE_MS) return PLAZO_TURNO_INMINENTE_MS;
  if (falta < TURNO_DEL_DIA_MS) return PLAZO_TURNO_DEL_DIA_MS;
  return PLAZO_TURNO_LEJANO_MS;
}

/** Postulaciones que se pueden elegir ya (sin el dato, las pendientes). */
export function elegibles(s: Shift): number {
  return s.eligible_applicants_count ?? s.pending_applicants_count ?? 0;
}

/** Hay postulantes pero ninguno se puede elegir todavía (falta verificar la identidad). */
export function soloSinVerificar(s: Shift): boolean {
  return (s.pending_applicants_count ?? 0) > 0 && elegibles(s) === 0;
}

const BUSCANDO = new Set(["publicado", "buscando_personal"]);

/**
 * El empujón del panel: el turno sigue buscando, nadie elegible se postuló,
 * no hay invitaciones esperando y ya pasó el plazo por urgencia desde que se
 * publicó (empieza en menos de 3 h → 15 min; en menos de 24 h → 1 h; si no,
 * 4 h).
 */
export function pideInvitar(s: Shift, ahora: Date = new Date()): boolean {
  if (!BUSCANDO.has(s.status)) return false;
  if (new Date(s.start_at).getTime() <= ahora.getTime()) return false;
  if (elegibles(s) > 0 || (s.invitations_waiting_count ?? 0) > 0) return false;
  if (!s.published_at) return false;
  const publicado = new Date(s.published_at);
  return ahora.getTime() - publicado.getTime() >= plazoPorUrgencia(s.start_at, publicado);
}

/** A dónde lleva «Invitar gente cerca»: Buscar con el turno y el puesto. */
export function hrefInvitar(s: Pick<Shift, "id" | "position">): string {
  return `/search?turno=${encodeURIComponent(s.id)}&skill=${encodeURIComponent(s.position)}`;
}

/** «Invitaste a 3 · 1 dijo que no · 1 no respondió»; `null` sin invitaciones. */
export function lineaDeInvitaciones(s: Shift): string | null {
  const esperando = s.invitations_waiting_count ?? 0;
  const no = s.invitations_declined_count ?? 0;
  const vencidas = s.invitations_expired_count ?? 0;
  if (esperando + no + vencidas === 0) return null;
  const partes: string[] = [];
  if (esperando > 0) partes.push(`${esperando} ${esperando === 1 ? "invitación esperando" : "invitaciones esperando"}`);
  if (no > 0) partes.push(`${no} ${no === 1 ? "dijo" : "dijeron"} que no`);
  if (vencidas > 0) partes.push(`${vencidas} no ${vencidas === 1 ? "respondió" : "respondieron"} a tiempo`);
  return partes.join(" · ");
}

/** «hasta las 21:15» en hora argentina. */
export function horaLimite(expiresAt: string): string {
  return new Date(expiresAt).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

/** El tramo de minutos entre la invitación y la respuesta (sin el número exacto). */
export function tramoDeMinutos(desde: string | null, hasta: Date = new Date()): (typeof MINUTOS_DESDE_LA_INVITACION)[number] {
  const min = desde ? (hasta.getTime() - new Date(desde).getTime()) / 60_000 : 0;
  if (min < 5) return "0-5";
  if (min < 15) return "5-15";
  if (min < 60) return "15-60";
  if (min < 240) return "60-240";
  return "240+";
}

/** «esperando» de `invitacion_enviada`: del 1 al 10. */
export function cuentaEsperando(n: number): "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" {
  const v = Math.min(10, Math.max(1, Math.round(n)));
  return String(v) as "1";
}

const CLAVE_VENCIDAS = "oido-invitaciones-vencidas-medidas";
const CLAVE_CUBIERTOS = "oido-turnos-cubiertos-medidos";

/** Mide una sola vez (por navegador) algo que se descubre al leer. */
function unaVez(clave: string, id: string, accion: () => void) {
  try {
    const vistos: string[] = JSON.parse(window.localStorage.getItem(clave) ?? "[]");
    if (vistos.includes(id)) return;
    accion();
    window.localStorage.setItem(clave, JSON.stringify([...vistos, id].slice(-200)));
  } catch {
    // Sin almacenamiento, sin medición.
  }
}

/** `invitacion_vencida`, una vez por invitación (ADR-0046). */
export function medirVencidas(invitaciones: MiInvitacion[]) {
  for (const i of invitaciones) {
    if (i.status === "vencida") unaVez(CLAVE_VENCIDAS, i.id, () => medir("invitacion_vencida"));
  }
}

const CUBIERTOS = new Set(["confirmado", "en_camino", "check_in", "trabajando", "check_out"]);

/** `turno_cubierto`, una vez por turno, sólo para los recién cubiertos (últimas 24 h). */
export function medirCubiertos(shifts: Shift[], ahora: Date = new Date()) {
  for (const s of shifts) {
    if (!CUBIERTOS.has(s.status) || !s.confirmed_at) continue;
    if (ahora.getTime() - new Date(s.confirmed_at).getTime() > 24 * 3_600_000) continue;
    unaVez(CLAVE_CUBIERTOS, s.id, () =>
      medir("turno_cubierto", { via: s.covered_by_invitation ? "invitacion" : "postulacion" })
    );
  }
}
