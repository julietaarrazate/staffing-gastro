import type { ChatMessage } from "./types";

/**
 * Cuánto antes de que salga un pedido puede haber llegado un mensaje por el
 * canal en vivo para que todavía se lo cuide: el servidor lo difunde un
 * instante antes de terminar de guardarlo, así que el pedido que ese mismo
 * mensaje dispara puede no traerlo.
 */
export const MARGEN_EN_VIVO_MS = 5000;

/**
 * La conversación como la trajo el servidor, sin perder lo que llegó por el
 * canal en vivo mientras esa respuesta viajaba (`recienLlegados`: los ids que
 * entraron por el canal desde un instante antes de que saliera el pedido): un
 * mensaje que el servidor todavía no tenía cuando armó la lista sigue en
 * pantalla, y uno que ya se supo leído no vuelve a «enviado».
 *
 * Todo lo demás que haya en pantalla y no venga en la lista se va. El hilo de
 * un turno es el de la persona asignada HOY: si el comercio eligió a otra, la
 * lista que llega es de otro hilo y lo anterior no puede quedar debajo.
 */
export function conLoQueLlego(
  delServidor: ChatMessage[],
  enPantalla: ChatMessage[],
  recienLlegados: ReadonlySet<string>
): ChatMessage[] {
  const leidos = new Set(enPantalla.filter((m) => m.read).map((m) => m.id));
  const traidos = new Set(delServidor.map((m) => m.id));
  const lista = delServidor.map((m) => (!m.read && leidos.has(m.id) ? { ...m, read: true } : m));
  const nuevos = enPantalla.filter((m) => recienLlegados.has(m.id) && !traidos.has(m.id));
  return nuevos.length === 0 ? lista : [...lista, ...nuevos];
}

/** Los ids que llegaron por el canal desde `desde`; los anteriores se olvidan. */
export function llegadosDesde(llegadas: Map<string, number>, desde: number): Set<string> {
  const recien = new Set<string>();
  for (const [id, cuando] of llegadas) {
    if (cuando >= desde) recien.add(id);
    else llegadas.delete(id);
  }
  return recien;
}
