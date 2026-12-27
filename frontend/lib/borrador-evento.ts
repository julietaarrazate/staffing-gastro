/**
 * Borrador de «Publicar para un evento» en `sessionStorage`, como el del turno
 * (`lib/borrador-turno.ts`): sobrevive a salir y volver y a una recarga, y se
 * borra al publicar y al cerrar sesión.
 */
import { PREFIJO_BORRADOR, borrarSesion, guardarSesion, leerSesion } from "@/lib/almacen-sesion";
import type { ChequeoAsistente } from "@/lib/borrador-turno";
import { esDia, esFechaYHora, esHora, type Cuando } from "@/lib/cuando";
import type { PuestoNuevo, RolEvento } from "@/lib/evento";
import { WORKER_SKILLS } from "@/lib/types";
import type { LocationSelection } from "@/components/LocationPicker";

export const CLAVE_BORRADOR_EVENTO = `${PREFIJO_BORRADOR}publicar-evento`;
/** Keys de idempotencia del mismo intento (ver `useIdempotencyKeys`). */
export const CLAVE_KEYS_EVENTO = `${PREFIJO_BORRADOR}publicar-evento:keys`;

export interface BorradorEvento {
  /** Cuenta dueña: un borrador ajeno no se usa. */
  owner: string | null;
  name: string;
  startAt: string;
  endAt: string;
  /** Lo elegido a medias (día sin horas u horas sin día), que todavía no forma
   *  `startAt`/`endAt`. */
  medias?: Cuando;
  roles: RolEvento[];
  /** El puesto a medio cargar en su hoja, que todavía no se sumó. */
  puestoNuevo?: PuestoNuevo;
  dressCode: string;
  urgent: boolean;
  tips: boolean;
  meal: boolean;
  /** La zona elegida a mano (el local no se guarda: se vuelve a leer del perfil). */
  pickedPlace: LocationSelection | null;
  changingPlace: boolean;
  /** Lo cargó el asistente: una recarga no saltea el chequeo previo. */
  asistente: ChequeoAsistente | null;
  /** Se mandó a publicar y no llegó respuesta: puede estar publicado. */
  sinRespuesta: boolean;
}

export function guardarBorradorEvento(b: BorradorEvento): void {
  guardarSesion(CLAVE_BORRADOR_EVENTO, b);
}

export function borrarBorradorEvento(): void {
  borrarSesion(CLAVE_BORRADOR_EVENTO);
  borrarSesion(CLAVE_KEYS_EVENTO);
}

const texto = (v: unknown) => (typeof v === "string" ? v : "");
/** Una fecha rota no entra a la pantalla: queda sin elegir. */
const fecha = (v: unknown) => (esFechaYHora(texto(v)) ? texto(v) : "");
const parte = (es: (v: string) => boolean, v: unknown) => (es(texto(v)) ? texto(v) : "");

function leerRol(r: Partial<RolEvento> | null): RolEvento | null {
  if (!r || typeof r.key !== "string" || !(WORKER_SKILLS as readonly unknown[]).includes(r.position)) return null;
  if (typeof r.count !== "number" || !(r.count >= 1)) return null;
  return {
    key: r.key,
    position: r.position!,
    count: Math.floor(r.count),
    payAmount: texto(r.payAmount),
    propio: r.propio === true,
    startAt: fecha(r.startAt),
    endAt: fecha(r.endAt),
    ...(r.sigueAlEvento === true ? { sigueAlEvento: true } : {}),
  };
}

function leerPuestoNuevo(p: Partial<PuestoNuevo> | undefined): PuestoNuevo | null {
  if (!p || typeof p !== "object") return null;
  const position = (WORKER_SKILLS as readonly unknown[]).includes(p.position) ? p.position! : null;
  const count = typeof p.count === "number" && p.count >= 1 ? Math.floor(p.count) : 1;
  const payAmount = texto(p.payAmount);
  return position || payAmount || count > 1 ? { position, count, payAmount } : null;
}

/** Lee el borrador; `null` si no hay, está corrupto o es de otra cuenta. */
export function leerBorradorEvento(owner: string | null): BorradorEvento | null {
  const b = leerSesion<Partial<BorradorEvento>>(CLAVE_BORRADOR_EVENTO);
  if (!b || typeof b !== "object") return null;
  if ((b.owner ?? null) !== owner) {
    borrarSesion(CLAVE_KEYS_EVENTO);
    return null;
  }
  if (!Array.isArray(b.roles)) return null;
  const lugar = b.pickedPlace;
  const puestoNuevo = leerPuestoNuevo(b.puestoNuevo);
  return {
    owner,
    name: texto(b.name),
    startAt: fecha(b.startAt),
    endAt: fecha(b.endAt),
    ...(b.medias && typeof b.medias === "object"
      ? { medias: { dia: parte(esDia, b.medias.dia), entra: parte(esHora, b.medias.entra), sale: parte(esHora, b.medias.sale) } }
      : {}),
    roles: b.roles.map(leerRol).filter((r): r is RolEvento => r !== null),
    ...(puestoNuevo ? { puestoNuevo } : {}),
    dressCode: texto(b.dressCode),
    urgent: b.urgent === true,
    tips: b.tips === true,
    meal: b.meal === true,
    pickedPlace:
      lugar && typeof lugar.city === "string" && typeof lugar.latitude === "number" && typeof lugar.longitude === "number"
        ? lugar
        : null,
    changingPlace: b.changingPlace === true,
    sinRespuesta: b.sinRespuesta === true,
    asistente:
      b.asistente && typeof b.asistente === "object"
        ? {
            supuestos: Array.isArray(b.asistente.supuestos)
              ? b.asistente.supuestos.filter((s) => typeof s === "string")
              : [],
            aviso: typeof b.asistente.aviso === "string" ? b.asistente.aviso : null,
          }
        : null,
  };
}
