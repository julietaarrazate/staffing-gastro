import { WORKER_SKILLS, type ShiftStatus, type WorkerSkill } from "@/lib/types";
import {
  PREFIJO_BORRADOR,
  borrarSesion,
  guardarSesion,
  leerSesion,
} from "@/lib/almacen-sesion";
import type { Cuando } from "@/lib/cuando";

/**
 * Borrador del asistente de publicar (`/shifts/new`) en `sessionStorage`:
 * sobrevive a una recarga y se borra al publicar y al cerrar sesión. Guarda el
 * formulario, qué campos tocó la persona a mano (la IA no los pisa) y el
 * estado del pedido de publicar (borrador ya creado en el servidor y pedido
 * pendiente), para no repetirlo ni duplicar el turno (BK-7DCC7E4AB945).
 */
export const CLAVE_BORRADOR_TURNO = `${PREFIJO_BORRADOR}publicar-turno`;
/** Keys de idempotencia del mismo intento (ver `useIdempotencyKeys`). */
export const CLAVE_KEYS_TURNO = `${PREFIJO_BORRADOR}publicar-turno:keys`;

export type CampoTurno =
  | "position"
  | "dia"
  | "startAt"
  | "endAt"
  | "payAmount"
  | "tips"
  | "meal"
  | "urgent"
  | "dressCode"
  | "place";

/**
 * Cuánto recuerda el backend una `Idempotency-Key`. TIENE QUE COINCIDIR con
 * `_TTL` de `backend/app/core/idempotency.py` (24 h): si se descartan las keys
 * antes, un reintento de algo que sí se publicó crearía otro turno; si después,
 * se reusaría una key que el servidor ya olvidó.
 */
export const VIGENCIA_INTENTO_MS = 24 * 60 * 60 * 1000;

export interface BorradorTurno {
  /** Cuenta dueña: un borrador ajeno no se usa. */
  owner: string | null;
  position: WorkerSkill | null;
  startAt: string;
  endAt: string;
  payAmount: string;
  tips: boolean;
  meal: boolean;
  urgent: boolean;
  dressCode: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  /** El local del comercio elegido (ADR-0063). Un borrador de antes no lo trae. */
  locationId?: string | null;
  /** El día y las horas sueltos: guarda un día tocado que todavía no tiene hora,
   *  o una hora sin día, que `startAt`/`endAt` no pueden decir. */
  cuando?: Cuando | null;
  describeText: string;
  tocados: CampoTurno[];
  /** Borrador ya creado en el servidor y lo que tiene guardado. */
  servidor: { id: string; saved: string | null } | null;
  /** Pedido de crear que quedó sin respuesta (se repite tal cual). */
  pendingCreate: Record<string, unknown> | null;
  /** Desde cuándo existe el intento de publicar (turno creado o pedido pendiente). */
  intentoDesde?: number | null;
  /** El borrador lo cargó el asistente: lo que supuso y su aviso, para que
   *  una recarga no saltee el chequeo previo ni la doble confirmación. */
  asistente?: ChequeoAsistente | null;
  /** El formulario quedó igual que recién abierto (nada elegido, o deshecho):
   *  se guarda, pero no cuenta como «a medio cargar». */
  sinCambios?: boolean;
}

export interface ChequeoAsistente {
  supuestos: string[];
  aviso: string | null;
  conflictos?: ConflictoTurno[];
  /** El texto lo marcó urgente pensando en este día: en otro no vale, y queda
   *  lo que había antes. Se olvida si la persona toca «Urgente». */
  urgenteDe?: { dia: string; antes: boolean } | null;
}

/** El texto trae otra cosa para un dato que la persona ya había puesto: no se
 *  pisa, se elige. `notas` son los «supuse» de ese valor. */
export interface ConflictoTurno {
  campo: "position" | "dia" | "startAt" | "endAt" | "payAmount";
  nuevo: string;
  notas: string[];
}

const esTexto = (v: unknown): v is string => typeof v === "string";
const esBool = (v: unknown): v is boolean => typeof v === "boolean";
const esNumOnull = (v: unknown): v is number | null => v === null || typeof v === "number";

export function guardarBorradorTurno(b: BorradorTurno, ahora: number = Date.now()): void {
  const hayIntento = b.servidor !== null || b.pendingCreate !== null;
  const previo = leerSesion<{ intentoDesde?: unknown }>(CLAVE_BORRADOR_TURNO)?.intentoDesde;
  const intentoDesde = hayIntento ? (typeof previo === "number" ? previo : ahora) : null;
  guardarSesion(CLAVE_BORRADOR_TURNO, { ...b, intentoDesde });
}

export function borrarBorradorTurno(): void {
  borrarSesion(CLAVE_BORRADOR_TURNO);
  borrarSesion(CLAVE_KEYS_TURNO);
}

/**
 * El turno `shiftId` cambió por fuera del asistente (se publicó, se editó o se
 * canceló desde el Panel): si el borrador de esta pestaña estaba atado a ese
 * turno, ya no vale y se borra. Sin esto, volver a «Publicar turno» retomaba
 * el formulario viejo atado a un turno ya publicado, y cargar otro encima
 * cambiaba el publicado (2026-12-26).
 */
export function soltarBorradorTurnoDe(shiftId: string): void {
  const b = leerSesion<{ servidor?: { id?: unknown } | null }>(CLAVE_BORRADOR_TURNO);
  if (b && typeof b === "object" && b.servidor?.id === shiftId) borrarBorradorTurno();
}

const ABIERTOS: readonly ShiftStatus[] = ["publicado", "buscando_personal"];
const CERRADOS: readonly ShiftStatus[] = ["cancelado", "no_cubierto", "finalizado", "pagado"];

/**
 * Qué hace «Publicar» con un turno que ya existía en el servidor antes de ese
 * toque (un intento anterior o un borrador retomado), según cómo está hoy:
 *  - `seguir`: sigue siendo un borrador; se pone al día y se publica.
 *  - `ya_publicado`: es el mismo turno que se ve en el resumen y ya está
 *    publicado (se perdió la respuesta, o se publicó desde el Panel): no hay
 *    nada que mandar, se muestra la confirmación.
 *  - `soltar`: ya no es un borrador y el formulario dice otra cosa (o el turno
 *    ya avanzó o se cerró). No se toca: cambiarlo sería editar un turno
 *    publicado sin que el comercio lo sepa, y a quien se postuló le cambiaría
 *    lo que aceptó.
 */
export function queHacerConElTurnoRetomado(
  status: ShiftStatus,
  formularioIgual: boolean
): "seguir" | "ya_publicado" | "soltar" {
  if (status === "borrador") return "seguir";
  return formularioIgual && ABIERTOS.includes(status) ? "ya_publicado" : "soltar";
}

/** Aviso al abrir «Publicar turno» con un borrador que dejó de serlo. */
export function avisoDelBorradorRetomado(status: ShiftStatus): string {
  return CERRADOS.includes(status)
    ? "El turno que habías empezado ya se cerró. Podés cargar uno nuevo."
    : "El turno que habías empezado ya está publicado. Lo ves en tu Panel.";
}

/**
 * Aviso al tocar «Publicar» sobre un turno que dejó de ser borrador. «Editalo
 * en tu Panel» sólo se dice mientras se puede: con alguien asignado, editar
 * ya no está.
 */
export function avisoAlPublicarRetomado(status: ShiftStatus): string {
  if (CERRADOS.includes(status)) {
    return "Ese turno ya se cerró. Tocá Publicar de nuevo para crear uno nuevo.";
  }
  if (ABIERTOS.includes(status)) {
    return "Ese turno ya está publicado: no lo cambiamos. Para cambiarlo, editalo en tu Panel. Si es otro turno, tocá Publicar de nuevo.";
  }
  return "Ese turno ya está publicado y tiene a alguien asignado: no lo cambiamos. Si es otro turno, tocá Publicar de nuevo.";
}

/**
 * Si esta cuenta dejó un turno a medio cargar en esta pestaña. Sólo mira: a
 * diferencia de `leerBorradorTurno`, no limpia nada.
 */
export function hayBorradorTurno(owner: string | null): boolean {
  const b = leerSesion<Partial<BorradorTurno>>(CLAVE_BORRADOR_TURNO);
  if (!b || typeof b !== "object" || (b.owner ?? null) !== owner || b.sinCambios === true) return false;
  return Boolean(b.position || b.startAt || b.cuando?.dia || b.payAmount || b.describeText);
}

/** Lee el borrador; `null` si no hay, está corrupto o es de otra cuenta. */
export function leerBorradorTurno(
  owner: string | null,
  ahora: number = Date.now()
): BorradorTurno | null {
  const b = leerSesion<Partial<BorradorTurno>>(CLAVE_BORRADOR_TURNO);
  if (!b || typeof b !== "object") return null;
  if ((b.owner ?? null) !== owner) {
    // Borrador de otra cuenta: no se usa y sus keys tampoco.
    borrarSesion(CLAVE_KEYS_TURNO);
    return null;
  }
  const position =
    b.position == null
      ? null
      : (WORKER_SKILLS as readonly string[]).includes(b.position)
        ? b.position
        : undefined;
  if (
    position === undefined ||
    !esTexto(b.startAt) ||
    !esTexto(b.endAt) ||
    !esTexto(b.payAmount) ||
    !esBool(b.tips) ||
    !esBool(b.meal) ||
    !esBool(b.urgent) ||
    !esTexto(b.dressCode) ||
    !esTexto(b.city) ||
    !esNumOnull(b.latitude ?? null) ||
    !esNumOnull(b.longitude ?? null)
  ) {
    return null;
  }
  const servidor =
    b.servidor && esTexto(b.servidor.id)
      ? { id: b.servidor.id, saved: esTexto(b.servidor.saved) ? b.servidor.saved : null }
      : null;
  // Intento viejo (sin fecha o pasadas 24 h): la clave guardada ya puede no
  // valer en el servidor. Se conserva el formulario, no el intento.
  const desde = typeof b.intentoDesde === "number" ? b.intentoDesde : null;
  const vencido = (servidor !== null || b.pendingCreate) && (desde === null || ahora - desde > VIGENCIA_INTENTO_MS);
  if (vencido) borrarSesion(CLAVE_KEYS_TURNO);
  return {
    owner,
    position,
    startAt: b.startAt,
    endAt: b.endAt,
    payAmount: b.payAmount,
    tips: b.tips,
    meal: b.meal,
    urgent: b.urgent,
    dressCode: b.dressCode,
    city: b.city,
    latitude: b.latitude ?? null,
    longitude: b.longitude ?? null,
    locationId: esTexto(b.locationId) ? b.locationId : null,
    cuando:
      b.cuando && esTexto(b.cuando.dia) && esTexto(b.cuando.entra) && esTexto(b.cuando.sale)
        ? { dia: b.cuando.dia, entra: b.cuando.entra, sale: b.cuando.sale }
        : null,
    describeText: esTexto(b.describeText) ? b.describeText : "",
    tocados: Array.isArray(b.tocados) ? (b.tocados.filter(esTexto) as CampoTurno[]) : [],
    servidor: vencido ? null : servidor,
    pendingCreate:
      !vencido && b.pendingCreate && typeof b.pendingCreate === "object" ? b.pendingCreate : null,
    intentoDesde: vencido ? null : desde,
    asistente:
      b.asistente && typeof b.asistente === "object"
        ? {
            supuestos: Array.isArray(b.asistente.supuestos)
              ? b.asistente.supuestos.filter(esTexto)
              : [],
            aviso: esTexto(b.asistente.aviso) ? b.asistente.aviso : null,
            urgenteDe:
              b.asistente.urgenteDe && esTexto(b.asistente.urgenteDe.dia) && esBool(b.asistente.urgenteDe.antes)
                ? b.asistente.urgenteDe
                : null,
            conflictos: Array.isArray(b.asistente.conflictos)
              ? b.asistente.conflictos.filter(
                  (c) => c && esTexto(c.campo) && esTexto(c.nuevo) && Array.isArray(c.notas)
                )
              : [],
          }
        : null,
  };
}

/**
 * Qué le aplica la IA a un borrador ya parseado: sólo los campos que la
 * persona no tocó. Devuelve los valores resultantes (los tocados se mantienen).
 */
export interface ValoresTurno {
  position: WorkerSkill | null;
  startAt: string;
  endAt: string;
  payAmount: string;
  tips: boolean;
  meal: boolean;
  urgent: boolean;
  dressCode: string;
}

export interface ParseadoIA {
  position: WorkerSkill | null;
  startAt: string;
  endAt: string;
  payAmount: string | null;
  tips: boolean;
  meal: boolean;
  urgent: boolean;
  dressCode: string | null;
}

export function mezclarConIA(
  actual: ValoresTurno,
  ia: ParseadoIA,
  tocados: ReadonlySet<CampoTurno>
): ValoresTurno {
  const libre = (c: CampoTurno) => !tocados.has(c);
  return {
    position: libre("position") && ia.position ? ia.position : actual.position,
    startAt: libre("startAt") && ia.startAt ? ia.startAt : actual.startAt,
    endAt: libre("endAt") && ia.endAt ? ia.endAt : actual.endAt,
    payAmount: libre("payAmount") && ia.payAmount ? ia.payAmount : actual.payAmount,
    tips: libre("tips") ? ia.tips : actual.tips,
    meal: libre("meal") ? ia.meal : actual.meal,
    urgent: libre("urgent") ? ia.urgent : actual.urgent,
    dressCode: libre("dressCode") && ia.dressCode ? ia.dressCode : actual.dressCode,
  };
}
