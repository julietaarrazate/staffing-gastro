/**
 * Lo escrito en «Editar perfil» y todavía sin guardar, en `sessionStorage`
 * (como el borrador de «Publicar»): sobrevive a salir de la pantalla y a una
 * recarga, queda atado a la cuenta y se borra al cerrar sesión. El CV no pasa
 * por acá: su nombre y su referencia quedan sólo en la memoria de la pantalla.
 */
import { PREFIJO_BORRADOR, borrarSesion, guardarSesion, leerSesion } from "@/lib/almacen-sesion";
import {
  CLAVES_DE_PARTE,
  valoresDe,
  type BorradorParte,
  type ParteDeTexto,
  type Valores,
} from "@/lib/perfil-partes";

export const CLAVE_BORRADOR_PERFIL = `${PREFIJO_BORRADOR}editar-perfil`;

export type BorradoresPerfil = Partial<Record<ParteDeTexto, BorradorParte>>;

/** Cada campo guardado tiene que tener la forma que la pantalla espera. */
function campoValido(clave: keyof Valores, v: unknown): boolean {
  if (clave === "skills") return Array.isArray(v) && v.every((s) => typeof s === "string");
  if (clave === "latitude" || clave === "longitude") return v === null || typeof v === "number";
  return typeof v === typeof valoresDe(null)[clave];
}

export function leerBorradoresPerfil(owner: string | null): BorradoresPerfil {
  const b = leerSesion<{ owner?: unknown; partes?: Record<string, BorradorParte> }>(CLAVE_BORRADOR_PERFIL);
  if (!b || typeof b !== "object" || (b.owner ?? null) !== owner || !b.partes) return {};
  const out: BorradoresPerfil = {};
  for (const [parte, claves] of Object.entries(CLAVES_DE_PARTE) as [ParteDeTexto, (keyof Valores)[]][]) {
    const x = b.partes[parte];
    if (claves.every((k) => campoValido(k, x?.base?.[k]) && campoValido(k, x?.valores?.[k]))) {
      out[parte] = x;
    }
  }
  return out;
}

export function guardarBorradoresPerfil(owner: string | null, partes: BorradoresPerfil): void {
  if (Object.keys(partes).length === 0) borrarSesion(CLAVE_BORRADOR_PERFIL);
  else guardarSesion(CLAVE_BORRADOR_PERFIL, { owner, partes });
}
