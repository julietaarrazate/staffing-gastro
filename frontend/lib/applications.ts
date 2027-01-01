import { api, ApiError, isEmailNotConfirmed } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import type { ApplicationStatus, Shift, ShiftApplication } from "@/lib/types";
import { medir } from "@/lib/analitica";
import { esTurnoCambio, loQueVio, type TurnoVisto } from "@/lib/lo-acordado";
import { avisarSiFaltaPerfil } from "@/lib/perfil-faltante";

/**
 * Estados en los que el trabajador ya está en la lista del comercio y no
 * puede postularse otra vez: espera la respuesta (`pendiente`), ya lo
 * eligieron (`aceptada`), o tuvo el turno asignado y lo dejó (`desasignada`:
 * sigue en la lista, al final, y es el comercio quien decide si lo vuelve a
 * elegir; el backend responde 409 si intenta postularse).
 *
 * Salvo a quien se le pasó el plazo para confirmar (`sin_respuesta`, ADR-0053):
 * no dijo que no, así que puede volver a postularse y el turno se le ofrece
 * como cualquier otro.
 *
 * Una `retirada` (la canceló él, o la app al confirmar otro turno del mismo
 * horario) ya no cuenta: mientras el turno siga abierto puede volver a
 * postularse, y el backend reactiva esa misma postulación. Una `rechazada`
 * tampoco es estar postulado.
 */
const ACTIVE_STATUSES: readonly ApplicationStatus[] = ["pendiente", "aceptada", "desasignada"];

/** Espejo de `Application.can_reapply` del backend para quien tuvo el turno. */
function sePuedeVolverAPostular(a: Pick<ShiftApplication, "status" | "motivo">): boolean {
  return a.status === "desasignada" && a.motivo === "sin_respuesta";
}

/**
 * Ids de los turnos a los que el trabajador está postulado hoy, a partir de
 * `GET /applications/mine`.
 *
 * Es la única definición de "ya me postulé" del frontend: Inicio, Buscar y
 * el Mapa esconden estos turnos, y el detalle (`/turno/[id]`) muestra "Ya te
 * postulaste" en vez de "Postularme". Antes cada pantalla armaba su propia
 * cuenta con todas las postulaciones, sin mirar el estado, y un turno con la
 * postulación retirada desaparecía para siempre.
 */
export function appliedShiftIds(
  applications: readonly Pick<ShiftApplication, "shift_id" | "status" | "motivo">[]
): Set<string> {
  return new Set(
    applications
      .filter((a) => ACTIVE_STATUSES.includes(a.status) && !sePuedeVolverAPostular(a))
      .map((a) => a.shift_id)
  );
}

/**
 * Ids de los turnos que el trabajador tuvo asignados y dejó (rechazó, canceló
 * o no se presentó) y a los que no puede volver a postularse. El detalle del
 * turno no dice «Ya te postulaste» sino
 * «Ya tuviste este turno asignado»: puede que nunca se haya postulado (lo
 * asignaron directo) y no hay una respuesta del comercio que esperar.
 */
export function unassignedShiftIds(
  applications: readonly Pick<ShiftApplication, "shift_id" | "status" | "motivo">[]
): Set<string> {
  return new Set(
    applications
      .filter((a) => a.status === "desasignada" && !sePuedeVolverAPostular(a))
      .map((a) => a.shift_id)
  );
}

/** Código que manda el servidor cuando el turno ya empieza en menos de 6 horas
 *  y la persona no reconoció «Puedo ir ya» (pantalla cargada antes). */
export const PUEDO_IR_YA_REQUERIDO = "puedo_ir_ya_requerido";

export function esPuedoIrYaRequerido(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === PUEDO_IR_YA_REQUERIDO;
}

/**
 * `POST /applications/shifts/{id}`: la única forma de postularse (ADR-0034).
 *
 * Quien llama ya preguntó «¿Podés ir a este turno?» si `shift.apply_commits`;
 * en ese caso se manda `{ puedo_ir_ya: true }` y el servidor GUARDA ese
 * reconocimiento. Si la pantalla se cargó antes de que el turno entrara en las
 * 6 horas, el servidor responde 409 `puedo_ir_ya_requerido` sin crear nada:
 * se abre la pregunta (`confirmar`) y se reintenta con el reconocimiento.
 * Con el reconocimiento viaja lo que la persona estaba viendo: si el comercio
 * cambió el horario en el medio, tampoco se crea nada; se relee el turno y se
 * vuelve a preguntar con lo nuevo (`lib/lo-acordado.ts`).
 * Devuelve `null` si no se postuló y la persona ya sabe por qué: dijo «Ahora
 * no», o le falta el perfil y se abrió el aviso para completarlo. Si no,
 * `ofrecido` es el `se_ofrecio_para_ya` que devolvió el servidor (lo que dice
 * «Te ofreciste…»).
 */
export async function enviarPostulacion(opts: {
  token: string;
  shift: Pick<Shift, "id"> & TurnoVisto & { apply_commits?: boolean };
  key: string;
  confirmar: (shift: TurnoVisto & { apply_commits?: boolean; cambio?: boolean }) => Promise<boolean>;
}): Promise<{ ofrecido: boolean; id?: string } | null> {
  const { token, shift, key, confirmar } = opts;
  let reconocido = Boolean(shift.apply_commits);
  let visto = loQueVio(shift);
  for (;;) {
    try {
      const respuesta = await api.post<{ id?: string; se_ofrecio_para_ya?: boolean } | null>(
        `/applications/shifts/${shift.id}`,
        reconocido ? { puedo_ir_ya: true, visto } : undefined,
        token,
        undefined,
        key
      );
      medir("postulacion_enviada");
      // Lo que el servidor GUARDÓ, no lo que la pantalla creyó mandar.
      return { ofrecido: Boolean(respuesta?.se_ofrecio_para_ya), id: respuesta?.id };
    } catch (err) {
      if (await avisarSiFaltaPerfil(err, token, shift.id)) return null;
      if (reconocido && esTurnoCambio(err)) {
        const ahora = await api.getFresco<Shift>(`/shifts/${shift.id}`, token);
        visto = loQueVio(ahora);
        // Corrido a más de 6 horas ya no compromete: se postula y después confirma.
        reconocido = Boolean(ahora.apply_commits);
        if (!(await confirmar({ ...visto, apply_commits: reconocido, cambio: true }))) return null;
        continue;
      }
      if (reconocido || !esPuedoIrYaRequerido(err)) throw err;
      // Con lo último que se leyó: la pregunta muestra lo mismo que se manda.
      if (!(await confirmar({ ...shift, ...visto, apply_commits: true }))) return null;
      reconocido = true;
    }
  }
}

/**
 * El aviso de «ya te postulaste», igual en las cinco pantallas donde se puede
 * postular (Inicio, Buscar, Mapa, Guardados y el detalle del turno). Primero
 * el dato: a qué local fue y qué pasa ahora (voz de la app, 2026-11-28).
 */
export function postulacionEnviada(comercio: string | null | undefined): string {
  return comercio
    ? `Postulación enviada a ${comercio}. Te avisamos apenas responda.`
    : "Postulación enviada. Te avisamos apenas el local responda.";
}

/** Los dos 409 de postularse que quieren decir «ya estás en la lista del
 *  comercio» (`application/api/routes.py`). */
const YA_POSTULADO = "ya_postulado";
const YA_TUVO_EL_TURNO = "ya_tuvo_el_turno";
/** Un servidor anterior a esos códigos (unos minutos durante un despliegue, o
 *  si hubo que volver a una versión anterior) sólo manda el texto. */
const TEXTO_YA_POSTULADO = "Ya te postulaste";
const TEXTO_YA_TUVO_EL_TURNO = "Ya tuviste este turno asignado";
/** El 409 de un turno que empezó hace más de cinco minutos: ya no acepta
 *  postulaciones (`ShiftAlreadyStartedError`). */
const TURNO_YA_EMPEZO = "turno_ya_empezo";

/**
 * Por qué no salió una postulación, igual en las cinco pantallas donde se
 * puede postular. Antes cada una leía cualquier 409 como «ya te habías
 * postulado», y el mapa no decía el motivo de ningún otro error.
 *
 * - `ya_estaba`: ya se había postulado, o ya tuvo el turno y lo dejó
 *   (`tuvoElTurno`). El turno deja de ofrecerse y se dice lo que dijo el
 *   servidor.
 * - `avisado`: falta confirmar el mail; el aviso con «Reenviar mail» ya se
 *   abrió y no hay nada más que decir.
 * - `error`: todo lo demás, con el motivo del servidor. Entra acá el 409 «Esta
 *   operación ya está en curso»: el primer pedido sigue viajando y todavía no
 *   es una postulación hecha, así que el turno queda donde está y la key del
 *   intento se conserva para el reintento. Con `yaNoSeOfrece` el turno ya
 *   empezó: reintentar no sirve, así que la pantalla deja de ofrecerlo
 *   (Inicio, Buscar y el mapa lo sacan; Guardados y el detalle cambian el
 *   botón por «ya empezó») en lugar de dejar un botón que va a volver con el
 *   mismo aviso.
 */
export type FalloDePostulacion =
  | { tipo: "ya_estaba"; tuvoElTurno: boolean; mensaje: string }
  | { tipo: "avisado" }
  | { tipo: "error"; mensaje: string; yaNoSeOfrece?: true };

export function falloDePostulacion(err: unknown): FalloDePostulacion {
  if (err instanceof ApiError && err.status === 409) {
    const tuvoElTurno =
      err.code === YA_TUVO_EL_TURNO || (!err.code && err.message.startsWith(TEXTO_YA_TUVO_EL_TURNO));
    const yaPostulado = err.code === YA_POSTULADO || (!err.code && err.message.startsWith(TEXTO_YA_POSTULADO));
    if (tuvoElTurno || yaPostulado) return { tipo: "ya_estaba", tuvoElTurno, mensaje: err.message };
    if (err.code === TURNO_YA_EMPEZO) return { tipo: "error", mensaje: err.message, yaNoSeOfrece: true };
  }
  if (isEmailNotConfirmed(err)) return { tipo: "avisado" };
  return { tipo: "error", mensaje: getErrorMessage(err, "No se pudo enviar tu postulación") };
}
