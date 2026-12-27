/**
 * La lógica de «Publicar para un evento» (`/shifts/new-event`) sin React: los
 * renglones de puestos, los totales, el tope, el pedido que sale al servidor y
 * a qué paso lleva un error suyo.
 */
import { formatShiftTime, formatShiftWeekday, localInputToArgentinaISO } from "@/lib/datetime";
import { LIMITES } from "@/lib/limites";
import { SKILL_LABELS, type WorkerSkill } from "@/lib/types";
import { resolverHorario } from "@/lib/turno-horario";

/** Un renglón: «N de este puesto, a tal pago». Puede haber dos del mismo
 *  puesto (otro pago u otro horario). */
export interface RolEvento {
  key: string;
  position: WorkerSkill;
  count: number;
  payAmount: string;
  /** Horario propio del puesto («los bartenders desde las 18»). Apagado, usa
   *  el del evento. */
  propio: boolean;
  startAt: string;
  endAt: string;
  /** El horario propio sigue igual al del evento: si el evento se mueve, va con él. */
  sigueAlEvento?: boolean;
}

/** Los que se ofrecen a la vista; el resto está en «Ver todos los puestos». */
export const PUESTOS_A_LA_VISTA: readonly WorkerSkill[] = [
  "mozo",
  "bartender",
  "cocinero",
  "bachero",
  "runner",
  "cajero",
];

/** Cómo se nombra una persona de cada puesto en «Sumar …» y «Sacar …». */
const UNA_PERSONA: Record<WorkerSkill, string> = {
  mozo: "un mozo",
  bartender: "un bartender",
  barista: "un barista",
  runner: "un runner",
  cocinero: "un cocinero",
  cajero: "un cajero",
  recepcionista: "un recepcionista",
  personal_eventos: "una persona de eventos",
  ayudante_cocina: "un ayudante de cocina",
  personal_salon: "una persona de salón",
  bachero: "un bachero",
  parrillero: "un parrillero",
  pizzero: "un pizzero",
  pastelero: "un pastelero",
  panadero: "un panadero",
  sushiman: "un sushiman",
  ayudante_barra: "un ayudante de barra",
  sommelier: "un sommelier",
  encargado_salon: "un encargado de salón",
  maestranza: "una persona de maestranza",
};

export const unaPersona = (position: WorkerSkill) => UNA_PERSONA[position] ?? SKILL_LABELS[position] ?? position;

const cantidad = (rol: RolEvento) => Math.max(0, rol.count || 0);
const pago = (rol: RolEvento) => Math.max(0, Number(rol.payAmount) || 0);

export const totalPersonas = (roles: RolEvento[]) => roles.reduce((suma, r) => suma + cantidad(r), 0);
export const totalPagar = (roles: RolEvento[]) => roles.reduce((suma, r) => suma + cantidad(r) * pago(r), 0);

/** Queda lugar para una persona más (el tope de puestos de un evento). */
export const quedaLugar = (roles: RolEvento[]) => totalPersonas(roles) < LIMITES.puestosPorEventoMax;

export function rolNuevo(position: WorkerSkill, extra?: Partial<Omit<RolEvento, "key" | "position">>): RolEvento {
  return {
    key: crypto.randomUUID(),
    position,
    count: 1,
    payAmount: "",
    propio: false,
    startAt: "",
    endAt: "",
    ...extra,
  };
}

/** Otro renglón: sólo si queda lugar en personas y en renglones. */
export function otroGrupo(roles: RolEvento[], position: WorkerSkill): RolEvento[] {
  if (!quedaLugar(roles) || roles.length >= LIMITES.rolesPorEventoMax) return roles;
  return [...roles, rolNuevo(position)];
}

/** Tocar un puesto: si no está, suma su renglón; si está, una persona más en
 *  el último renglón de ese puesto. Con el tope lleno no cambia nada. */
export function tocarPuesto(roles: RolEvento[], position: WorkerSkill): RolEvento[] {
  if (!quedaLugar(roles)) return roles;
  const ultimo = [...roles].reverse().find((r) => r.position === position);
  return ultimo ? sumar(roles, ultimo.key) : otroGrupo(roles, position);
}

export function sumar(roles: RolEvento[], key: string): RolEvento[] {
  if (!quedaLugar(roles)) return roles;
  return roles.map((r) => (r.key === key ? { ...r, count: r.count + 1 } : r));
}

/** «−»: una persona menos; con una sola, sale el renglón. */
export function restar(roles: RolEvento[], key: string): RolEvento[] {
  return roles.flatMap((r) => {
    if (r.key !== key) return [r];
    return r.count > 1 ? [{ ...r, count: r.count - 1 }] : [];
  });
}

/** «viernes 5», a partir del valor de un `datetime-local`. */
export const diaEnPalabras = (local: string) =>
  `${formatShiftWeekday(localInputToArgentinaISO(local))} ${Number(local.slice(8, 10))}`;

/** El puesto empieza un día que no es ninguno de los del evento. */
export function esOtroDia(inicioDelPuesto: string, inicioDelEvento: string, finDelEvento: string): boolean {
  if (!inicioDelPuesto || !inicioDelEvento) return false;
  const dia = inicioDelPuesto.slice(0, 10);
  const primero = inicioDelEvento.slice(0, 10);
  const fin = (resolverHorario(inicioDelEvento, finDelEvento).fin || finDelEvento).slice(0, 10);
  return dia < primero || dia > (fin > primero ? fin : primero);
}

/**
 * Qué decir de un horario propio que no acompaña al del evento, o `null`. No
 * bloquea (puede ser el armado), pero se dice: otro día, o (en un evento que
 * pasa la medianoche) empieza cuando el evento ya terminó o termina antes de
 * que empiece.
 */
export function avisoDelPuesto(
  inicioDelPuesto: string,
  finDelPuesto: string,
  inicioDelEvento: string,
  finDelEvento: string
): string | null {
  if (!inicioDelPuesto || !inicioDelEvento) return null;
  if (esOtroDia(inicioDelPuesto, inicioDelEvento, finDelEvento)) {
    return `Otro día que el evento: ${diaEnPalabras(inicioDelPuesto)}`;
  }
  const finEvento = resolverHorario(inicioDelEvento, finDelEvento).fin;
  const finPuesto = resolverHorario(inicioDelPuesto, finDelPuesto).fin;
  const despues = finEvento !== "" && inicioDelPuesto >= finEvento;
  const antes = finPuesto !== "" && finPuesto <= inicioDelEvento;
  if (!despues && !antes) return null;
  const iso = localInputToArgentinaISO(inicioDelPuesto);
  return `Fuera del horario del evento: ${formatShiftWeekday(iso)} ${formatShiftTime(iso)}`;
}

/** El horario propio es el mismo que el del evento (nadie eligió otro). */
export function igualAlEvento(inicio: string, fin: string, inicioDelEvento: string, finDelEvento: string): boolean {
  return (
    inicio === inicioDelEvento &&
    resolverHorario(inicio, fin).fin === resolverHorario(inicioDelEvento, finDelEvento).fin
  );
}

/**
 * Al cambiar el horario del evento, se mueven con él los horarios propios que
 * seguían iguales; los editados quedan. Sin cambios devuelve la misma lista.
 */
export function seguirAlEvento(roles: RolEvento[], inicio: string, fin: string): RolEvento[] {
  const finResuelto = resolverHorario(inicio, fin).fin || fin;
  let cambio = false;
  const nuevos = roles.map((r) => {
    if (!r.propio || !r.sigueAlEvento) return r;
    const startAt = inicio || r.startAt;
    const endAt = finResuelto || r.endAt;
    if (startAt === r.startAt && endAt === r.endAt) return r;
    cambio = true;
    return { ...r, startAt, endAt };
  });
  return cambio ? nuevos : roles;
}

/** «viernes 5 · 18:00 → 02:00»: el horario propio, siempre con su día. */
export const horarioConDia = (inicio: string, fin: string) =>
  `${diaEnPalabras(inicio)} · ${formatShiftTime(localInputToArgentinaISO(inicio))} → ${formatShiftTime(localInputToArgentinaISO(fin))}`;

export interface PedidoEvento {
  name: string;
  startAt: string;
  endAt: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  dressCode: string;
  urgent: boolean;
  tips: boolean;
  meal: boolean;
  roles: RolEvento[];
}

/** El cuerpo de `POST /shifts/events`. */
export function armarPedido(p: PedidoEvento) {
  return {
    name: p.name,
    start_at: localInputToArgentinaISO(p.startAt),
    end_at: localInputToArgentinaISO(resolverHorario(p.startAt, p.endAt).fin),
    city: p.city || null,
    latitude: p.latitude,
    longitude: p.longitude,
    dress_code: p.dressCode || null,
    urgent: p.urgent,
    tips: p.tips,
    meal: p.meal,
    roles: p.roles.map((r) => ({
      position: r.position,
      count: r.count,
      pay_amount: r.payAmount,
      ...(r.propio
        ? {
            start_at: localInputToArgentinaISO(r.startAt),
            end_at: localInputToArgentinaISO(resolverHorario(r.startAt, r.endAt).fin),
          }
        : {}),
    })),
  };
}

/**
 * En qué paso (0 a 2) se arregla un rechazo del servidor; `null` si no se sabe
 * (el mensaje se muestra donde está la persona). El 422 llega sin el campo
 * aparte, así que se mira el texto, que el servidor manda en castellano.
 */
export function pasoDelError(status: number, mensaje: string): 0 | 1 | 2 | null {
  if (status !== 400 && status !== 422) return null;
  if (/puestos en total|cantidad|pago|posici[oó]n|puesto\b.*:/i.test(mensaje) && !/horario/i.test(mensaje)) return 0;
  if (/zona|ciudad|latitud|longitud|inicio|\bfin\b|horario|empez|termin|turno dura/i.test(mensaje)) return 1;
  if (/nombre|vestimenta/i.test(mensaje)) return 2;
  return null;
}
