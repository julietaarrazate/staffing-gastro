import { AR_TIMEZONE } from "@/lib/datetime";
import { canceladoTrasLaLlegada, faltaPagarLoTrabajado } from "@/lib/plazos-turno";

/**
 * Las semanas (de lunes a domingo, en el día de Argentina) para la tira del
 * cielo, que usan Mis turnos y el Panel del comercio: qué día es hoy, cuál es
 * la semana que se ve y en cuáles hay un turno. Todo trabaja con claves
 * "YYYY-MM-DD" del día de Argentina; nunca con el día de la zona del
 * navegador.
 */
export interface DiaSemana {
  /** "YYYY-MM-DD" en Argentina. */
  clave: string;
  /** "lun", "mar"… */
  corto: string;
  /** "lunes", "martes"… (para lectores de pantalla). */
  largo: string;
  numero: number;
  esHoy: boolean;
}

const CORTOS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"] as const;
const LARGOS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const;

const CLAVE = new Intl.DateTimeFormat("en-CA", { timeZone: AR_TIMEZONE });

/** El día de Argentina de un instante, como "YYYY-MM-DD". */
export function claveDiaArgentina(fecha: Date | string): string {
  return CLAVE.format(typeof fecha === "string" ? new Date(fecha) : fecha);
}

/** Lo que `claveDeVista` mira de un turno. */
export interface TurnoParaLaVista {
  start_at: string;
  end_at?: string | null;
  status?: string;
  paid_at?: string | null;
  check_in_at?: string | null;
  worker_confirmed_paid_at?: string | null;
  worker_reported_unpaid_at?: string | null;
  en_route_at?: string | null;
  arrival_reported_at?: string | null;
}

/**
 * Los estados de un turno con alguien elegido que todavía no se pagó: falta
 * trabajarlo, cerrarlo o pagarlo.
 */
const SIN_CERRAR = new Set(["asignado", "confirmado", "en_camino", "check_in", "trabajando", "check_out", "finalizado"]);

/** Estados que ya dicen que la persona salió para el local o está adentro. */
const YA_SALIO = new Set(["en_camino", "check_in", "trabajando"]);

/**
 * ¿Alguien ya salió para allá o ya llegó, y el turno no terminó? Entonces es de
 * hoy aunque empiece pasadas las 12 de la noche del domingo (2027-01-01).
 */
export function enCaminoOLlego(turno: TurnoParaLaVista, ahora: Date = new Date()): boolean {
  const t = ahora.getTime();
  if (!turno.end_at || t >= new Date(turno.end_at).getTime()) return false;
  if (turno.status === "confirmado") return Boolean(turno.en_route_at || turno.arrival_reported_at);
  return YA_SALIO.has(turno.status ?? "") || faltaPagarLoTrabajado(turno, t);
}

/**
 * El día en que se muestra un turno en la tira (Mis turnos y el Panel): el de
 * su inicio, con tres salvedades que lo muestran hoy.
 *
 * - Está en curso ahora (empezó y todavía no terminó). Sin esto, un turno de
 *   21 a 3 que cruza la medianoche del domingo quedaba en la semana anterior
 *   y desaparecía de la vista justo mientras se trabaja (2026-11-21).
 * - Alguien ya salió para allá o ya llegó (`enCaminoOLlego`), aunque todavía
 *   no haya empezado.
 * - Es de una semana anterior, ya terminó y todavía pide algo (cerrarlo o
 *   pagarlo), o se pagó hoy (queda a la vista para calificar). Sin esto, el
 *   turno del domingo a la noche no estaba el lunes en la semana que se abre
 *   y había que ir a «Semana anterior» para cerrarlo (2026-12-14). Los de
 *   esta semana no se mueven: ya están a la vista en su día. También vale para
 *   uno cancelado con la persona ya en el local, mientras falte pagarle lo que
 *   trabajó (ADR-0053).
 */
export function claveDeVista(turno: TurnoParaLaVista, ahora: Date = new Date()): string {
  const t = ahora.getTime();
  const inicio = claveDiaArgentina(turno.start_at);
  if (!turno.end_at) return inicio;
  const fin = new Date(turno.end_at).getTime();
  const hoy = claveDiaArgentina(ahora);
  if ((new Date(turno.start_at).getTime() <= t && t < fin) || enCaminoOLlego(turno, ahora)) return hoy;
  if (t >= fin && turno.status && inicio < lunesDe(hoy)) {
    if (SIN_CERRAR.has(turno.status) || faltaPagarLoTrabajado(turno, t)) return hoy;
    // Lo que se resolvió hoy no desaparece debajo del dedo.
    const resuelto =
      turno.status === "pagado"
        ? [turno.paid_at]
        : canceladoTrasLaLlegada(turno)
          ? [turno.paid_at, turno.worker_confirmed_paid_at]
          : [];
    if (resuelto.some((cuando) => cuando && claveDiaArgentina(cuando) === hoy)) return hoy;
  }
  return inicio;
}

const DIA_MS = 86_400_000;

/** Mediodía UTC de una clave: sumar días no cruza ningún cambio de fecha. */
const mediodia = (clave: string) => {
  const [y, m, d] = clave.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12);
};
/** 0 = lunes … 6 = domingo. */
const desdeLunes = (t: number) => (new Date(t).getUTCDay() + 6) % 7;
/** El lunes de la semana de una clave, como clave. */
function lunesDe(clave: string): string {
  const m = mediodia(clave);
  return new Date(m - desdeLunes(m) * DIA_MS).toISOString().slice(0, 10);
}

/**
 * Los siete días (lunes a domingo) de la semana de `ahora` en Argentina;
 * `semanas` la corre hacia adelante (positivo) o hacia atrás (negativo).
 */
export function semanaArgentina(ahora: Date = new Date(), semanas = 0): DiaSemana[] {
  const hoy = claveDiaArgentina(ahora);
  const base = mediodia(hoy) + semanas * 7 * DIA_MS;
  const atras = desdeLunes(base);
  return CORTOS.map((corto, i) => {
    const dia = new Date(base + (i - atras) * DIA_MS);
    const clave = dia.toISOString().slice(0, 10);
    return { clave, corto, largo: LARGOS[i], numero: dia.getUTCDate(), esHoy: clave === hoy };
  });
}

/** El día de un turno para el bloque de fecha de su fila: «sáb» y «21». */
export function diaCortoArgentina(iso: string): { corto: string; numero: number } {
  const clave = claveDiaArgentina(iso);
  return { corto: CORTOS[desdeLunes(mediodia(clave))], numero: Number(clave.slice(8)) };
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;
const mesDe = (clave: string) => MESES[Number(clave.slice(5, 7)) - 1];

/** «16 – 22 nov» (o «30 nov – 6 dic» si la semana cruza de mes, o de año: «28 dic – 3 ene»). */
export function rotuloSemana(dias: DiaSemana[]): string {
  const a = dias[0];
  const b = dias[dias.length - 1];
  return mesDe(a.clave) === mesDe(b.clave)
    ? `${a.numero} – ${b.numero} ${mesDe(b.clave)}`
    : `${a.numero} ${mesDe(a.clave)} – ${b.numero} ${mesDe(b.clave)}`;
}

/** «martes 17», para el aviso de un día sin turnos («Nada el martes 17»). */
export function diaEnPalabras(clave: string): string {
  return `${LARGOS[desdeLunes(mediodia(clave))]} ${Number(clave.slice(8))}`;
}

/** «lun 23 nov»: la fecha corta de una fila de «Más adelante». */
export function fechaCorta(clave: string): string {
  return `${CORTOS[desdeLunes(mediodia(clave))]} ${Number(clave.slice(8))} ${mesDe(clave)}`;
}

/** Cuántas semanas (de lunes a lunes) separan el día `clave` de la semana de `ahora`. */
export function semanasHasta(clave: string, ahora: Date = new Date()): number {
  const lunes = (c: string) => mediodia(c) - desdeLunes(mediodia(c)) * DIA_MS;
  return Math.round((lunes(clave) - lunes(claveDiaArgentina(ahora))) / (7 * DIA_MS));
}

/** Cuántos turnos hay por día: de las claves de sus días a un conteo. */
export function turnosPorDia(claves: Iterable<string>): Map<string, number> {
  const cuenta = new Map<string, number>();
  for (const c of claves) cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
  return cuenta;
}
