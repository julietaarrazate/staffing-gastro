/**
 * «Tus datos» en Ajustes (2026-12-19): descargar lo que la cuenta cargó o
 * generó y eliminar la cuenta. Acá vive lo que no necesita pantalla: qué se
 * le manda al servidor y qué se le explica a la persona antes de confirmar.
 */

/** Cómo confirma la baja esta cuenta: con su contraseña, o escribiendo la
 * palabra si entra con Google y nunca tuvo una. Lo dice el servidor
 * (`GET /auth/me/delete`). */
export type ConfirmacionDeBaja = "contrasena" | "palabra";

/** Respuesta de `GET /auth/me/delete`: cómo se confirma y, si hoy no se
 * puede eliminar, por qué (el texto lo pone el servidor). */
export type ChequeoDeBaja = { confirmacion: ConfirmacionDeBaja; impedimento: string | null };

export const PALABRA_DE_BAJA = "ELIMINAR";

export const AVISO_CUENTA_ELIMINADA = "Tu cuenta fue eliminada.";

/** ¿Ya escribió lo que hace falta para confirmar? */
export function puedeConfirmarLaBaja(confirmacion: ConfirmacionDeBaja, valor: string): boolean {
  if (confirmacion === "palabra") return valor.trim().toUpperCase() === PALABRA_DE_BAJA;
  return valor.length > 0;
}

/** Lo que viaja en `POST /auth/me/delete`. La contraseña va tal cual (un
 * espacio puede ser parte de ella); la palabra, sin los espacios de los
 * costados. */
export function cuerpoDeLaBaja(
  confirmacion: ConfirmacionDeBaja,
  valor: string
): { password: string } | { confirmacion: string } {
  return confirmacion === "palabra" ? { confirmacion: valor.trim() } : { password: valor };
}

/** Nombre del archivo de la descarga, con la fecha de hoy en el dispositivo. */
export function nombreDelArchivoDeDatos(hoy: Date = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, "0");
  return `oido-mis-datos-${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}.json`;
}

/** Qué se borra y qué queda sin el nombre, según la cuenta. Tiene que decir
 * lo mismo que hace el servidor (`backend/.../account_data.py` de cada módulo). */
export function loQuePasaConLaBaja(rol: string): { seBorra: string; queda: string } {
  const queda =
    "Los turnos que ya pasaron, las reseñas, los mensajes de chat y tus consultas a soporte siguen existiendo para la otra parte, a nombre de «Cuenta eliminada».";
  if (rol === "employer") {
    return {
      seBorra:
        "Los datos y las fotos de tu comercio, los turnos que no llegaron a tener a nadie, tus favoritos, tus avisos y tu plan.",
      queda,
    };
  }
  return {
    seBorra:
      "Tu perfil con tu foto y tu CV, las fotos de tu documento, tus postulaciones, tus turnos guardados y tus avisos.",
    queda,
  };
}

/** Baja `datos` como un archivo `.json`, desde el navegador. */
export function descargarJson(datos: unknown, nombre: string): void {
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  // Se suelta un instante después: soltarla en el mismo tick puede cortar la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
