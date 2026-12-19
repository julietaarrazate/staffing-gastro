/**
 * «Sesiones abiertas» en Ajustes (2026-12-19): en qué dispositivos está
 * abierta la cuenta y cómo se le cuenta a la persona. La lista y el cierre
 * los resuelve el servidor (`GET /auth/sessions`,
 * `POST /auth/sessions/revoke-others`); acá vive lo que no necesita pantalla.
 */
import { AR_TIMEZONE } from "./datetime";
import { plural } from "./format";

/** Una sesión abierta, como la manda el servidor. `device` ya viene en
 * palabras («Chrome en Android»); `last_used_at` es la última vez que ese
 * dispositivo renovó la sesión. */
export type SesionAbierta = {
  id: string;
  device: string;
  started_at: string | null;
  last_used_at: string | null;
  current: boolean;
};

export type SesionesAbiertas = { sessions: SesionAbierta[] };
export type OtrasSesionesCerradas = { closed: number; sessions: SesionAbierta[] };

/** Las sesiones de una respuesta, o ninguna si no vino lo esperado. */
export function sesionesDe(respuesta: unknown): SesionAbierta[] {
  const lista = (respuesta as Partial<SesionesAbiertas> | null)?.sessions;
  return Array.isArray(lista) ? lista : [];
}

/** «12 dic», en hora de Argentina. */
function diaCorto(fecha: Date): string {
  return fecha
    .toLocaleDateString("es-AR", { timeZone: AR_TIMEZONE, day: "numeric", month: "short" })
    .replace(/\./g, "");
}

/** Hace cuánto fue algo, en grueso: «recién», «hace 20 min», «hace 3 h»,
 * «ayer», «hace 5 días» y, pasado el mes, el día («el 12 nov»). */
export function haceCuanto(iso: string, ahora: Date = new Date()): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const minutos = Math.max(0, Math.floor((ahora.getTime() - fecha.getTime()) / 60_000));
  if (minutos < 1) return "recién";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias === 1) return "ayer";
  if (dias < 30) return `hace ${dias} días`;
  return `el ${diaCorto(fecha)}`;
}

/** El renglón de abajo de cada sesión: cuál es y desde cuándo está abierta. */
export function detalleDeLaSesion(sesion: SesionAbierta, ahora: Date = new Date()): string {
  const partes: string[] = [];
  if (sesion.current) partes.push("Este dispositivo");
  else if (sesion.last_used_at) {
    const cuanto = haceCuanto(sesion.last_used_at, ahora);
    if (cuanto) partes.push(`Última actividad: ${cuanto}`);
  }
  const inicio = sesion.started_at ? new Date(sesion.started_at) : null;
  if (inicio && !Number.isNaN(inicio.getTime())) partes.push(`Abierta el ${diaCorto(inicio)}`);
  return partes.join(" · ");
}

/** Cuántas hay abiertas en otros dispositivos. */
export function cuantasOtras(sesiones: SesionAbierta[]): number {
  return sesiones.filter((s) => !s.current).length;
}

/** Lo que se le pregunta antes de cerrar. */
export function preguntaDeCierre(otras: number): string {
  const donde = otras === 1 ? "el otro dispositivo" : `los otros ${otras} dispositivos`;
  return `Tu cuenta se va a cerrar en ${donde}. Para volver a entrar ahí va a hacer falta ingresar de nuevo. En este dispositivo seguís adentro.`;
}

/** El aviso después de cerrar, con lo que contó el servidor. */
export function avisoDeCierre(cerradas: number): string {
  if (cerradas <= 0) return "No había otras sesiones abiertas.";
  return `Listo: se ${cerradas === 1 ? "cerró" : "cerraron"} ${plural(cerradas, "sesión", "sesiones")}.`;
}
