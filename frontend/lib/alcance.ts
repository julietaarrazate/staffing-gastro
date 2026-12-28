import { SKILL_LABELS, type EventResult } from "@/lib/types";

/**
 * A cuánta gente se le avisó de un turno (ADR-0054), como lo lee el comercio.
 *
 * Lo cuenta el servidor en `notified_count`: a quienes están cerca, tienen el
 * puesto y están libres a esa hora. `0` es que buscó, también más lejos, y no
 * había nadie. Sin el dato (un turno de antes, o un aviso que falló) no se
 * dice nada: no se inventa un número ni se afirma que no hay nadie.
 *
 * El número es de cuando salió el aviso, que puede haber sido hace días. Por eso
 * la frase cuenta lo que pasó («no encontramos») y no cómo está la zona ahora.
 *
 * Desde el 2026-12-28 (ADR-0059) el servidor dice además cuántas de esas
 * personas estaban «Disponible ahora» (`notified_live_count`): de esas se sabe
 * dónde estaban; el resto eligió la zona al registrarse. Con el dato la frase
 * lo separa; sin él (turnos de antes) dice sólo el total, como siempre.
 */
type ConAlcance = { notified_count?: number | null; notified_live_count?: number | null } | null | undefined;

/** Lo que sigue cuando no hay nadie cerca. Es cierto: el servidor le avisa a la
 *  administración en el momento de publicar. Lo que ayuda es que el turno circule. */
export const QUE_HACER_SIN_GENTE = "Ya le avisamos al equipo de Oído. Mientras, compartilo con quien conozcas.";

export function sinGenteCerca(turno: ConAlcance): boolean {
  return turno?.notified_count === 0;
}

const cuantas = (n: number) => (n === 1 ? "1 persona" : `${n} personas`);

/** Lo mismo, como título. */
export const SIN_GENTE_CERCA = "Todavía no encontramos gente cerca para este turno";

/**
 * «Le avisamos a 5 personas: 1 disponible ahora y 4 de la zona.», «Todavía no
 * encontramos gente cerca para este turno.» o `null`. Sin saber cuántas
 * estaban disponibles ahora, «Le avisamos a 12 personas cerca.».
 */
export function lineaDeAlcance(turno: ConAlcance): string | null {
  const personas = turno?.notified_count;
  if (personas == null) return null;
  if (personas === 0) return `${SIN_GENTE_CERCA}.`;
  const ahora = turno?.notified_live_count;
  if (ahora == null) return `Le avisamos a ${cuantas(personas)} cerca.`;
  // Nunca más que el total: los dos números son de la misma tanda.
  const disponibles = Math.min(Math.max(ahora, 0), personas);
  const deLaZona = personas - disponibles;
  if (disponibles === 0) return `Le avisamos a ${cuantas(personas)} de la zona.`;
  if (deLaZona === 0) {
    return `Le avisamos a ${cuantas(personas)} ${personas === 1 ? "disponible" : "disponibles"} ahora.`;
  }
  return `Le avisamos a ${cuantas(personas)}: ${disponibles} ${disponibles === 1 ? "disponible" : "disponibles"} ahora y ${deLaZona} de la zona.`;
}

/** Lo mismo adentro de la línea «Buscando · …» de un turno sin postulantes. */
export function buscandoSinNadie(turno: ConAlcance): string {
  if (sinGenteCerca(turno)) return "todavía no encontramos gente cerca";
  const personas = turno?.notified_count;
  return personas ? `le avisamos a ${cuantas(personas)} y todavía nadie se postuló` : "todavía nadie se postuló";
}

/** Lo que se dice al publicar un evento: a cuánta gente se le avisó y para qué
 *  puestos no había nadie. */
export function alcanceDelEvento(evento: EventResult): { linea: string | null; faltan: string | null } {
  const solos = evento.shifts.filter(sinGenteCerca);
  if (solos.length === 0) return { linea: lineaDeAlcance(evento), faltan: null };
  if (solos.length === evento.shifts.length) {
    return {
      linea: `Todavía no encontramos gente cerca para ${solos.length === 1 ? "este turno" : "estos turnos"}.`,
      faltan: "Ya le avisamos al equipo de Oído. Desde tu panel podés compartir cada turno con quien conozcas.",
    };
  }
  const porPuesto = new Map<string, number>();
  for (const { position } of solos) {
    const puesto = SKILL_LABELS[position];
    porPuesto.set(puesto, (porPuesto.get(puesto) ?? 0) + 1);
  }
  const puestos = [...porPuesto].map(([puesto, n]) => (n === 1 ? puesto : `${puesto} (${n})`)).join(", ");
  return {
    linea: lineaDeAlcance(evento),
    faltan: `Todavía no encontramos gente cerca para: ${puestos}. Ya le avisamos al equipo de Oído.`,
  };
}
