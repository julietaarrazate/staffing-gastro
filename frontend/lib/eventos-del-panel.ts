import { isCancellable } from "@/lib/cancelar-turno";
import { coberturaPorEvento, esCubierto, CERRADOS } from "@/lib/evento-cobertura";
import { formatShiftTime } from "@/lib/datetime";
import { formatMoney, formatPayCompact } from "@/lib/pay";
import { claveDeVista, claveDiaArgentina, diaCortoArgentina, semanasHasta } from "@/lib/semana";
import type { Shift, WorkerSkill } from "@/lib/types";

/**
 * Los eventos del Panel del comercio como tarjetas que se abren (2027-01-01):
 * qué día es cada uno, sus puestos y qué turnos representa la tarjeta para que
 * no se repitan en la lista. Todo sale de lo que ya trae `GET /shifts/me`.
 * Los números de cobertura son los de `coberturaPorEvento`.
 */
export interface PuestoDelEvento {
  puesto: WorkerSkill;
  total: number;
  cubiertos: number;
  /** Quienes ya confirmaron (para las caras). */
  confirmados: Shift[];
  /** Los que siguen buscando y la tarjeta representa, el que empieza antes primero. */
  buscando: Shift[];
  /** «$50.000 c/u», o «desde …» si no todos pagan igual. */
  pago: string;
  propinas: boolean;
  comida: boolean;
  urgente: boolean;
  /** Día y horario del puesto, si en el evento no son todos iguales. */
  cuando: string | null;
}

export interface EventoDelPanel {
  id: string;
  nombre: string;
  /** El día en que se muestra («YYYY-MM-DD»): define en qué semana va. */
  clave: string;
  /**
   * Los días en los que la tarjeta tiene que estar: el suyo y el de cada turno
   * que representa. Ningún turno queda sacado de la lista por una tarjeta que
   * no se ve donde ese turno se habría visto.
   */
  claves: ReadonlySet<string>;
  /** «jue 7 – vie 8» si los turnos no son todos del mismo día; si no, `null`. */
  rango: string | null;
  /** El día en que empieza de verdad. */
  dia: string;
  inicio: string;
  fin: string;
  total: number;
  cubiertos: number;
  puestos: PuestoDelEvento[];
  lugar: string;
  totalPago: string;
  /** El que busca gente con más postulaciones sin responder («Ver postulantes»). */
  paraPostulantes: Shift | null;
  /** Los que la tarjeta representa: no se dibujan como tarjeta suelta. */
  absorbidos: ReadonlySet<string>;
  /** Los turnos del evento que caen en su semana (también los cancelados). */
  deSuSemana: ReadonlySet<string>;
  cancelable: boolean;
}

const BUSCANDO = new Set(["publicado", "buscando_personal"]);
const porInicio = (a: Shift, b: Shift) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime();

const diaCorto = (s: Shift) => {
  const d = diaCortoArgentina(s.start_at);
  return `${d.corto} ${d.numero}`;
};
const horario = (s: Shift) => `${formatShiftTime(s.start_at)} → ${formatShiftTime(s.end_at)}`;
const cuandoEs = (s: Shift) => `${diaCorto(s)} · ${horario(s)}`;

/** ¿La tarjeta del evento va en esta vista (los días de una semana, o uno)? */
export function eventoEnVista(e: Pick<EventoDelPanel, "claves">, dias: ReadonlySet<string>): boolean {
  return [...e.claves].some((c) => dias.has(c));
}

function pagoDelPuesto(turnos: Shift[]): string {
  const montos = turnos.map((t) => formatPayCompact(t));
  if (new Set(montos).size === 1) return `${montos[0]} c/u`;
  const menor = [...turnos].sort((a, b) => Number(a.pay_amount) - Number(b.pay_amount))[0];
  return `desde ${formatPayCompact(menor)}`;
}

export function eventosDelPanel(shifts: Shift[], ahora: Date = new Date()): EventoDelPanel[] {
  const t = ahora.getTime();
  const eventos = coberturaPorEvento(shifts).map(({ eventId, name, total, covered }) => {
    const todos = shifts.filter((s) => s.event_id === eventId);
    const vigentes = todos.filter((s) => s.status !== "cancelado").sort(porInicio);
    const abiertos = vigentes.filter((s) => !CERRADOS.has(s.status));
    const clave = abiertos.map((s) => claveDeVista(s, ahora)).sort()[0];
    const semana = semanasHasta(clave, ahora);
    // Con alguien ya en camino, la tarjeta se adelanta a hoy (domingo a la
    // noche) y sigue representando a los de la semana en que empieza.
    const semanaDeInicio = semanasHasta(claveDiaArgentina((abiertos[0] ?? vigentes[0]).start_at), ahora);
    const enSuSemana = (s: Shift) => {
      const w = semanasHasta(claveDiaArgentina(s.start_at), ahora);
      return w === semana || w === semanaDeInicio;
    };
    const representados = vigentes.filter((s) => BUSCANDO.has(s.status) && enSuSemana(s));
    const mezclado = new Set(vigentes.map((s) => `${claveDiaArgentina(s.start_at)} ${horario(s)}`)).size > 1;
    const posiciones = [...new Set(vigentes.map((s) => s.position))];
    const puestos = posiciones.map((puesto): PuestoDelEvento => {
      const del = vigentes.filter((s) => s.position === puesto);
      const confirmados = del.filter((s) => esCubierto(s.status));
      return {
        puesto,
        total: del.length,
        cubiertos: confirmados.length,
        confirmados,
        buscando: representados.filter((s) => s.position === puesto),
        pago: pagoDelPuesto(del),
        propinas: del.some((s) => s.tips),
        comida: del.some((s) => s.meal),
        urgente: representados.some((s) => s.position === puesto && s.urgent),
        cuando: mezclado ? [...new Set(del.map(cuandoEs))].join(" y ") : null,
      };
    });
    const conPostulantes = [...representados].sort(
      (a, b) => (b.pending_applicants_count ?? 0) - (a.pending_applicants_count ?? 0),
    );
    const primero = vigentes[0];
    const lugares = new Set(vigentes.map((s) => s.city ?? "Ubicación a confirmar"));
    const suma = vigentes.reduce((n, s) => n + Number(s.prorated_pay_amount ?? s.pay_amount), 0);
    return {
      id: eventId,
      nombre: name,
      clave,
      claves: new Set([clave, ...representados.map((s) => claveDeVista(s, ahora))]),
      rango:
        new Set(vigentes.map((s) => claveDiaArgentina(s.start_at))).size > 1
          ? `${diaCorto(primero)} – ${diaCorto(vigentes[vigentes.length - 1])}`
          : null,
      dia: claveDiaArgentina(primero.start_at),
      inicio: primero.start_at,
      fin: vigentes.map((s) => s.end_at).sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0],
      total,
      cubiertos: covered,
      puestos,
      lugar: [...lugares].join(" · "),
      totalPago: formatMoney(suma, primero.currency),
      paraPostulantes: conPostulantes[0] ?? null,
      absorbidos: new Set(representados.map((s) => s.id)),
      deSuSemana: new Set(todos.filter(enSuSemana).map((s) => s.id)),
      cancelable: todos.some((s) => isCancellable(s, t)),
    };
  });
  return eventos.sort((a, b) => a.clave.localeCompare(b.clave) || new Date(a.inicio).getTime() - new Date(b.inicio).getTime());
}

/** El estado del evento en una frase, con su palabra. */
export function estadoDelEvento(e: EventoDelPanel): { texto: string; completo: boolean } {
  const faltan = e.total - e.cubiertos;
  if (faltan <= 0) return { texto: "Completo", completo: true };
  const cuantos = faltan === 1 ? "falta 1" : `faltan ${faltan}`;
  const buscando = e.cubiertos === 0 && e.absorbidos.size > 0;
  const frase = `${cuantos} de ${e.total}`;
  return { texto: buscando ? `Buscando · ${frase}` : frase.charAt(0).toUpperCase() + frase.slice(1), completo: false };
}
