/**
 * «Cuándo es», sin React: el día, la hora de entrada y la de salida sueltos (lo
 * que se toca en `components/turno/CuandoEs.tsx`) y los dos textos
 * «AAAA-MM-DDTHH:mm» que guardan los formularios.
 */
import { argentinaDateOf, localInputToArgentinaISO } from "@/lib/datetime";

export interface Cuando {
  /** «AAAA-MM-DD», el día en que se entra; "" si no se eligió. */
  dia: string;
  /** «HH:mm»; "" si no se eligió. */
  entra: string;
  sale: string;
}

export const FRANJAS = [
  { id: "manana", nombre: "Mañana", entra: "08:00", sale: "16:00" },
  { id: "mediodia", nombre: "Mediodía", entra: "11:00", sale: "16:00" },
  { id: "tarde", nombre: "Tarde", entra: "16:00", sale: "20:00" },
  { id: "noche", nombre: "Noche", entra: "20:00", sale: "02:00" },
] as const;

/** Un «AAAA-MM-DD» que existe en el calendario (un borrador roto o un año de
 *  cinco cifras tecleado en la compu no lo son). */
export function esDia(dia: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
  const d = new Date(`${dia}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dia;
}

export const esHora = (hora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);

/** Un «AAAA-MM-DDTHH:mm» entero y sano. */
export const esFechaYHora = (texto: string) =>
  texto[10] === "T" && esDia(texto.slice(0, 10)) && esHora(texto.slice(11));

/** La franja que coincide justo con esas horas, o `null`. */
export const franjaDe = (entra: string, sale: string) =>
  FRANJAS.find((f) => f.entra === entra && f.sale === sale)?.id ?? null;

/** Lo guardado manda; `medias` completa lo que todavía no llegó a guardarse. */
export function partesDe(inicio: string, fin: string, medias?: Cuando | null): Cuando {
  const sano = (es: (v: string) => boolean, ...valores: (string | undefined)[]) =>
    valores.find((v) => !!v && es(v)) ?? "";
  return {
    dia: sano(esDia, inicio.slice(0, 10), medias?.dia),
    entra: sano(esHora, inicio.slice(11, 16), medias?.entra),
    sale: sano(esHora, fin.slice(11, 16), medias?.sale),
  };
}

/** "" si el día está roto o el resultado se sale de las cuatro cifras. */
export function sumarDias(dia: string, cuantos: number): string {
  if (!esDia(dia)) return "";
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + cuantos);
  const otro = d.toISOString().slice(0, 10);
  return esDia(otro) ? otro : "";
}

/** Los textos que se guardan. Sin las partes que hacen falta, "": no se inventa
 *  un horario. Si sale antes de lo que entra, es al día siguiente. */
export function armarCuando({ dia, entra, sale }: Cuando): { inicio: string; fin: string } {
  const inicio = esDia(dia) && esHora(entra) ? `${dia}T${entra}` : "";
  const diaFin = sale < entra ? sumarDias(dia, 1) : dia;
  const fin = inicio && diaFin && esHora(sale) ? `${diaFin}T${sale}` : "";
  return { inicio, fin };
}

/** Media hora para atrás o adelante, dando la vuelta a la medianoche. */
export function correrHora(hora: string, minutos: number): string {
  if (!esHora(hora)) return "";
  const [h, m] = hora.split(":").map(Number);
  const total = (((h * 60 + m + minutos) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** «−»/«+» de «Entra»: al cruzar la medianoche el día va con la hora. */
export function correrEntrada(valor: Cuando, minutos: number): Cuando {
  const entra = correrHora(valor.entra, minutos);
  const cruzo = minutos < 0 ? entra > valor.entra : entra < valor.entra;
  const dia = cruzo ? sumarDias(valor.dia, Math.sign(minutos)) || valor.dia : valor.dia;
  return { ...valor, dia, entra };
}

export const hoyEnArgentina = (ahora: Date = new Date()) => argentinaDateOf(ahora.toISOString());

const enArgentina = (dia: string, opciones: Intl.DateTimeFormatOptions) =>
  esDia(dia)
    ? new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", ...opciones })
        .format(new Date(localInputToArgentinaISO(`${dia}T12:00`)))
        .replace(/[.,]/g, "")
    : "";

const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** «DIC» */
export const mesCorto = (dia: string) => enArgentina(dia, { month: "short" }).slice(0, 3).toUpperCase();
/** «31» */
export const numeroDeDia = (dia: string) => (esDia(dia) ? String(Number(dia.slice(8, 10))) : "");
/** «Jue» */
export const diaCorto = (dia: string) => mayuscula(enArgentina(dia, { weekday: "short" }));
/** «Jueves» */
export const diaDeSemana = (dia: string) => mayuscula(enArgentina(dia, { weekday: "long" }));
/** «jueves 31 de diciembre» */
export const diaCompleto = (dia: string) => enArgentina(dia, { weekday: "long", day: "numeric", month: "long" });

/** «Hoy», «Mañana», «Faltan 4 días» o «Ya pasó». */
export function cuantoFalta(dia: string, hoy: string): string {
  if (!esDia(dia) || !esDia(hoy)) return "";
  const dias = Math.round((Date.parse(`${dia}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000);
  if (dias < 0) return "Ya pasó";
  if (dias === 0) return "Hoy";
  return dias === 1 ? "Mañana" : `Faltan ${dias} días`;
}
