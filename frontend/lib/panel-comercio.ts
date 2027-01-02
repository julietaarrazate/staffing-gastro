import { claveDeVista, claveDiaArgentina, enCaminoOLlego, diaEnPalabras, type DiaSemana } from "@/lib/semana";
import type { Shift, ShiftStatus } from "@/lib/types";
import { esCubierto } from "@/lib/evento-cobertura";
import { elegibles, pideInvitar, soloSinVerificar } from "@/lib/invitaciones";
import { canceladoTrasLaLlegada, faltaLaSalida, faltaPagarLoTrabajado } from "@/lib/plazos-turno";

// Familias de estado del panel (bug de la operadora, docs/planning/PULIDO_ROADMAP.md
// batch "panel-por-estados": "activos 2 pero abajo la lista completa con
// inactivos; buscando 1 y no muestra cuál; deberían estar agrupados por
// estado, cancelados con cancelados, finalizados con finalizados"). El estado
// real de cada turno decide en qué familia cae, y la familia decide qué
// pestaña lo muestra: el conteo de cada pestaña es siempre el largo real de
// esa familia, nunca un número desconectado de la lista.
export type Family = "borrador" | "buscando" | "en_marcha" | "terminado" | "cancelado";

export const FAMILY_STATUSES: Record<Family, ShiftStatus[]> = {
  borrador: ["borrador"],
  buscando: ["publicado", "buscando_personal"],
  // `confirmado` va en "en marcha", no en "terminado" (fix 2026-09). Estaba
  // agrupado con finalizado/pagado, así que un turno confirmado —que todavía
  // no pasó, y donde el trabajador ni siquiera llegó— aparecía bajo
  // "Terminados". Quedó a la vista con "va en camino": el trabajador viajando
  // al local y su turno figurando como terminado.
  //
  // El criterio de la familia es "¿queda algo por pasar?", no "¿está cerrado
  // el trato?": confirmado es exactamente el momento en que el turno está en
  // curso hacia su ejecución, igual que asignado o check_in.
  en_marcha: ["asignado", "confirmado", "en_camino", "check_in", "trabajando", "check_out"],
  terminado: ["finalizado", "pagado"],
  // `no_cubierto` (ADR-0015) entra en esta familia, no en una propia: por el
  // mismo criterio de arriba ("¿queda algo por pasar? No"), es tan terminal
  // como cancelado. La tarjeta lo distingue igual (estado y pasos propios):
  // comparten pestaña, no etiqueta.
  cancelado: ["cancelado", "no_cubierto"],
};

// Orden de despliegue en la pestaña "Todos": borradores primero (ni siquiera
// se publicaron todavía), buscando, en marcha, terminados y cancelados al
// final.
export const FAMILY_ORDER: Family[] = ["borrador", "buscando", "en_marcha", "terminado", "cancelado"];

export function familyOf(status: ShiftStatus): Family {
  return FAMILY_ORDER.find((family) => FAMILY_STATUSES[family].includes(status)) ?? "buscando";
}

/**
 * Lo que el cielo del panel responde (ADR-0028, «Identidad por pantalla»:
 * «¿Está cubierto?»). Sale sólo de lo que ya trae `GET /shifts/me`.
 *
 * - `enMarcha`: hay algún turno en curso (buscando o en marcha, de cualquier
 *   día). Es lo que vuelve hondo al cielo; sin eso, es el cielo de día.
 * - `elegir`: el turno que espera que el comercio elija (tiene postulaciones
 *   que se pueden elegir), el que empieza antes. Es el tomate de la pantalla.
 * - `sinVerificar`: sin ninguno para elegir, el turno que tiene postulantes
 *   pero a ninguno se lo puede elegir todavía (les falta verificar la
 *   identidad). Su botón es neutro: no hay nada que hacer con ellos ya.
 * - `nadie`: hay turnos buscando y ninguno tiene postulaciones; el que
 *   empieza antes.
 * - `invitar`: el turno de `nadie` (o de `sinVerificar`) ya esperó su plazo
 *   por urgencia: se ofrece invitar a gente cerca (ADR-0046).
 *
 * El número del cielo ya no sale de acá: cuenta los turnos de un día y
 * depende de la tira (`tituloDelDia`).
 */
export interface ResumenPanel {
  enMarcha: boolean;
  /** Algún turno está buscando: el punto de «Marchando» late. */
  marchando: boolean;
  elegir: Shift | null;
  sinVerificar: Shift | null;
  nadie: Shift | null;
  invitar: boolean;
}

const porInicio = (a: Shift, b: Shift) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime();

const enCurso = (s: Shift) => {
  const family = familyOf(s.status);
  return family === "buscando" || family === "en_marcha";
};

export function resumenPanel(shifts: Shift[], ahora: Date = new Date()): ResumenPanel {
  const activos = shifts.filter(enCurso);
  const buscandoTodos = activos.filter((s) => familyOf(s.status) === "buscando").sort(porInicio);
  const elegir = buscandoTodos.find((s) => elegibles(s) > 0) ?? null;
  const sinVerificar = elegir ? null : (buscandoTodos.find(soloSinVerificar) ?? null);
  const nadie = elegir || sinVerificar ? null : (buscandoTodos[0] ?? null);
  const delAviso = sinVerificar ?? nadie;
  return {
    enMarcha: activos.length > 0,
    marchando: buscandoTodos.length > 0,
    elegir,
    sinVerificar,
    nadie,
    invitar: delAviso ? pideInvitar(delAviso, ahora) || sinVerificar !== null : false,
  };
}

/** Lo que dice el cielo del día que se mira (`tituloDelDia`). */
export interface TituloDelDia {
  /** Lo de antes del número: «Hoy tenés», «El sábado tenés», «Hoy no tenés turnos». */
  antes: string;
  /** «3 turnos» / «1 turno»; vacío si no hay turnos. */
  destacado: string;
  /** Cuántos turnos cuenta el día (sin cancelados ni borradores). */
  cuenta: number;
  /** De esos, cuántos siguen buscando personal. */
  sinCubrir: number;
  /** Con hoy sin turnos: «El próximo es el viernes»; `null` si no hay otro. */
  proximo: string | null;
  /** El saludo («Hola, Julieta.») va sólo mirando hoy. */
  conSaludo: boolean;
}

/** Los turnos que cuentan para el número: ni cancelados (ni no cubiertos) ni borradores. */
const cuentaParaElDia = (s: Shift) => {
  const family = familyOf(s.status);
  return family !== "cancelado" && family !== "borrador";
};

const DIA_MS = 86_400_000;
const diasEntre = (desde: string, hasta: string) =>
  Math.round((Date.UTC(+hasta.slice(0, 4), +hasta.slice(5, 7) - 1, +hasta.slice(8)) - Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8))) / DIA_MS);

/** «el sábado» (de hoy a una semana) o «el sábado 28» (más lejos, o ya pasado hace rato). */
function nombreDelDia(clave: string, hoy: string): string {
  const palabras = diaEnPalabras(clave);
  const d = diasEntre(hoy, clave);
  return Math.abs(d) <= 6 ? `el ${palabras.split(" ")[0]}` : `el ${palabras}`;
}

const turnos = (n: number) => `${n} ${n === 1 ? "turno" : "turnos"}`;

/**
 * El título del cielo: cuántos turnos tiene el día que se mira. Sin día
 * elegido (`dia` = `null`) es hoy: «Hoy tenés 3 turnos»; con uno, ese día
 * («El sábado tenés 2 turnos», «Mañana tenés…», «El lunes tuviste…»). Un
 * turno de anoche que sigue en marcha cuenta como de hoy. Si hoy no hay
 * turnos, además dice cuál es el próximo.
 */
export function tituloDelDia(shifts: Shift[], dia: string | null, ahora: Date = new Date()): TituloDelDia {
  const hoy = claveDiaArgentina(ahora);
  const clave = dia ?? hoy;
  const esHoy = clave === hoy;
  const contados = shifts.filter(cuentaParaElDia);
  const delDia = contados.filter((s) => {
    // Con alguien en camino o ya ahí, es de hoy aunque empiece mañana.
    if ((enCaminoOLlego(s, ahora) ? hoy : claveDiaArgentina(s.start_at)) === clave) return true;
    // Empezó antes de hoy y sigue en curso (anoche, pasada la medianoche).
    return (
      esHoy &&
      familyOf(s.status) === "en_marcha" &&
      new Date(s.start_at).getTime() < ahora.getTime() &&
      new Date(s.end_at).getTime() > ahora.getTime()
    );
  });
  const cuenta = delDia.length;
  const sinCubrir = delDia.filter((s) => familyOf(s.status) === "buscando").length;

  const futuro = diasEntre(hoy, clave) >= 0;
  const cuando = esHoy ? "Hoy" : diasEntre(hoy, clave) === 1 ? "Mañana" : capitalizar(nombreDelDia(clave, hoy));
  const verbo = futuro ? (cuenta === 0 ? "no tenés" : "tenés") : cuenta === 0 ? "no tuviste" : "tuviste";
  const antes = cuenta === 0 ? `${cuando} ${verbo} turnos` : `${cuando} ${verbo}`;

  let proximo: string | null = null;
  if (esHoy && cuenta === 0) {
    const siguiente = contados
      .filter(enCurso)
      .map((s) => claveDiaArgentina(s.start_at))
      .filter((c) => c > hoy)
      .sort()[0];
    if (siguiente) {
      proximo = diasEntre(hoy, siguiente) === 1 ? "El próximo es mañana" : `El próximo es ${nombreDelDia(siguiente, hoy)}`;
    }
  }
  return { antes, destacado: cuenta === 0 ? "" : turnos(cuenta), cuenta, sinCubrir, proximo, conSaludo: dia === null || esHoy };
}

const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Los turnos que se ven: el día elegido o, sin día, la semana (`dias`). */
export function turnosEnLaVista(shifts: Shift[], dias: DiaSemana[], dia: string | null, ahora: Date = new Date()): Shift[] {
  const claves = new Set(dias.map((d) => d.clave));
  return shifts.filter((s) => {
    const c = claveDeVista(s, ahora);
    return dia ? c === dia : claves.has(c);
  });
}

/**
 * «Más adelante»: los turnos de semanas que vienen (después de `ultimoDia`),
 * los que buscan personal primero y después los demás, cada grupo por fecha.
 */
export function ordenMasAdelante(shifts: Shift[], ultimoDia: string, ahora: Date = new Date()): Shift[] {
  // El que ya se muestra hoy (en camino o ya ahí) no se repite acá.
  const futuros = shifts
    .filter((s) => claveDiaArgentina(s.start_at) > ultimoDia && !enCaminoOLlego(s, ahora))
    .sort(porInicio);
  const buscando = futuros.filter((s) => familyOf(s.status) === "buscando");
  return [...buscando, ...futuros.filter((s) => familyOf(s.status) !== "buscando")];
}

/**
 * Un enlace que lleva a un grupo («/shifts?tab=buscando», del asistente): si
 * en la semana que se ve no hay ninguno de esa familia, el día del que más
 * cerca está (el primero que viene; si no hay, el último que hubo) para saltar
 * a su semana. `null`: ya está a la vista, o no hay ninguno.
 */
export function diaParaFamilia(shifts: Shift[], family: Family, dias: DiaSemana[], ahora: Date = new Date()): string | null {
  const delGrupo = shifts.filter((s) => familyOf(s.status) === family).sort(porInicio);
  if (delGrupo.length === 0) return null;
  const claves = new Set(dias.map((d) => d.clave));
  if (delGrupo.some((s) => claves.has(claveDeVista(s, ahora)))) return null;
  const proximo = delGrupo.find((s) => new Date(s.start_at).getTime() >= ahora.getTime()) ?? delGrupo[delGrupo.length - 1];
  return claveDiaArgentina(proximo.start_at);
}

/**
 * Lo que dice la tarjeta «Esta semana» del cielo en la compu (ADR-0032): los
 * turnos de la semana que se ve, cuántos ya tienen a alguien confirmado y
 * cuántos siguen buscando. Sólo lo que ya trae `GET /shifts/me`. Con la
 * semana vacía, `proximo` es el que sigue más adelante (si hay).
 */
export interface EstaSemana {
  turnos: number;
  cubiertos: number;
  porCubrir: number;
  /** Asignados que todavía no confirmaron: Turnos = Cubiertos + Por cubrir + Sin confirmar. */
  sinConfirmar: number;
  proximo: Shift | null;
}

/** El turno que viene después de ahora (en curso, sin cancelados ni borradores), el que empieza antes. */
export function proximoTurno(shifts: Shift[], ahora: Date = new Date()): Shift | null {
  return (
    shifts
      .filter((s) => cuentaParaElDia(s) && enCurso(s) && new Date(s.start_at).getTime() >= ahora.getTime())
      .sort(porInicio)[0] ?? null
  );
}

/**
 * El último turno que ya empezó (sin cancelados ni borradores): el vacío del
 * Panel en la compu lo nombra cuando no hay ninguno por delante («Tu último
 * turno fue …»). `null` si no hay.
 */
export function ultimoTurno(shifts: Shift[], ahora: Date = new Date()): Shift | null {
  const pasados = shifts.filter((s) => cuentaParaElDia(s) && new Date(s.start_at).getTime() < ahora.getTime()).sort(porInicio);
  return pasados[pasados.length - 1] ?? null;
}

export function estaSemana(shifts: Shift[], dias: DiaSemana[], ahora: Date = new Date()): EstaSemana {
  const delaSemana = turnosEnLaVista(shifts, dias, null, ahora).filter(cuentaParaElDia);
  const proximo = delaSemana.length > 0 ? null : proximoTurno(shifts, ahora);
  return {
    turnos: delaSemana.length,
    cubiertos: delaSemana.filter((s) => esCubierto(s.status)).length,
    porCubrir: delaSemana.filter((s) => familyOf(s.status) === "buscando").length,
    sinConfirmar: delaSemana.filter((s) => s.status === "asignado").length,
    proximo,
  };
}

/** Los turnos que esperan que el comercio elija a alguien (con postulantes
 *  que se pueden elegir), el que empieza antes primero. */
export function paraAtender(shifts: Shift[]): Shift[] {
  return shifts
    .filter((s) => familyOf(s.status) === "buscando" && elegibles(s) > 0)
    .sort(porInicio);
}

/* ===== La compu en tarjetas (ADR-0033, 2026-12-01) =====
 * Lo que arma el Panel desde `lg`: la tarjeta protagonista, «En marcha», «Para
 * atender» y los indicadores. Todo sale de lo que ya trae `GET /shifts/me`.
 */

const HORA_MS = 3_600_000;

/** Está pasando ahora (o por empezar en las próximas 2 h, la ventana de «va en
 *  camino»): de la familia «en marcha» y sin terminar. */
function estaEnMarchaAhora(s: Shift, ahora: number): boolean {
  // Un asignado todavía no confirmó: no está «en marcha» para el comercio.
  if (familyOf(s.status) !== "en_marcha" || s.status === "asignado") return false;
  const inicio = new Date(s.start_at).getTime();
  const fin = new Date(s.end_at).getTime();
  return ahora >= inicio - 2 * HORA_MS && ahora < fin;
}

/** «En marcha»: los turnos que están pasando ahora, el que empieza antes primero. */
export function enMarchaAhora(shifts: Shift[], ahora: Date = new Date()): Shift[] {
  const t = ahora.getTime();
  return shifts.filter((s) => estaEnMarchaAhora(s, t)).sort(porInicio);
}

/** Cuántas personas esperan respuesta: la suma de las postulaciones pendientes
 *  de los turnos que siguen buscando. */
export function postulantesEsperando(shifts: Shift[]): number {
  return shifts
    .filter((s) => familyOf(s.status) === "buscando")
    .reduce((total, s) => total + elegibles(s), 0);
}

/** Por qué un turno es el protagonista del Panel (cambia los chips y la acción). */
export type MotivoProtagonista = "elegir-hoy" | "sin-cubrir" | "en-marcha" | "proximo";

/**
 * El turno que más importa ahora, en este orden: el de hoy sin cubrir que ya
 * tiene postulantes; el próximo sin cubrir; el que está en marcha; el próximo
 * turno. `null`: no hay nada por delante (la protagonista es el vacío).
 */
export function protagonista(shifts: Shift[], ahora: Date = new Date()): { shift: Shift; motivo: MotivoProtagonista } | null {
  const t = ahora.getTime();
  const hoy = claveDiaArgentina(ahora);
  const buscando = shifts
    .filter((s) => familyOf(s.status) === "buscando" && new Date(s.end_at).getTime() > t)
    .sort(porInicio);
  const elegirHoy = buscando.find((s) => claveDiaArgentina(s.start_at) === hoy && elegibles(s) > 0);
  if (elegirHoy) return { shift: elegirHoy, motivo: "elegir-hoy" };
  if (buscando[0]) return { shift: buscando[0], motivo: "sin-cubrir" };
  const marcha = enMarchaAhora(shifts, ahora)[0];
  if (marcha) return { shift: marcha, motivo: "en-marcha" };
  const proximo = proximoTurno(shifts, ahora);
  return proximo ? { shift: proximo, motivo: "proximo" } : null;
}

/** Lo que el comercio tiene que hacer con un turno, para «Para atender». */
export type Pendiente = "elegir" | "asistencia" | "salida" | "cerrar" | "pagar" | "publicar" | "problema";

/**
 * «Para atender» en la compu: los turnos con postulantes por elegir (los de
 * `paraAtender`, primero) y después los que esperan otra cosa del comercio,
 * por fecha: marcar si vino (confirmado y con el fin ya pasado: «Ya llegó» o
 * «No se presentó»), decir si ya se fue (terminó el horario y nadie marcó la
 * salida), cerrar el turno, marcar el pago (también el de lo trabajado en uno
 * que canceló con la persona ya en el local) y publicar un borrador que
 * todavía no empezó.
 *
 * Un turno en pausa por un aviso de problema (ADR-0057) no se cierra a mano:
 * no pide «cerrar». Si avisó la persona, lo que queda por hacer es contar su
 * versión («problema»); si avisó el comercio, no espera nada de él.
 */
export function pendientesDelComercio(shifts: Shift[], ahora: Date = new Date()): { shift: Shift; que: Pendiente }[] {
  const t = ahora.getTime();
  const otros: { shift: Shift; que: Pendiente }[] = [];
  for (const s of [...shifts].sort(porInicio)) {
    if ((s.status === "confirmado" || s.status === "en_camino") && new Date(s.end_at).getTime() < t) {
      otros.push({ shift: s, que: "asistencia" });
    } else if (faltaLaSalida(s, t)) otros.push({ shift: s, que: "salida" });
    else if (s.problem_open === true) {
      if (s.problem_reported_by === "persona") otros.push({ shift: s, que: "problema" });
    } else if (s.status === "check_out") otros.push({ shift: s, que: "cerrar" });
    else if (s.status === "finalizado" || faltaPagarLoTrabajado(s, t)) otros.push({ shift: s, que: "pagar" });
    else if (s.status === "borrador" && new Date(s.start_at).getTime() > t) otros.push({ shift: s, que: "publicar" });
  }
  return [...paraAtender(shifts).map((shift) => ({ shift, que: "elegir" as const })), ...otros];
}

/**
 * ¿Este turno va al renglón «Cancelados · N» (2027-01-01) en vez de tener su
 * tarjeta? Los cancelados y los que quedaron sin cubrir, salvo los que todavía
 * piden algo: falta pagar lo trabajado (cancelado con la persona ya en el
 * local) o hay un aviso de problema sin resolver. Lo que se pagó hoy sigue con
 * su tarjeta hasta mañana: no desaparece debajo del dedo.
 */
export function vaAlRenglonDeCancelados(s: Shift, ahora: number = Date.now()): boolean {
  if (familyOf(s.status) !== "cancelado" || s.problem_open === true) return false;
  if (faltaPagarLoTrabajado(s, ahora)) return false;
  // Marcado como pagado pero la persona avisó que no cobró: dos versiones, y
  // mientras no se resuelva (ella confirma) queda a la vista.
  if (s.worker_reported_unpaid_at && !s.worker_confirmed_paid_at) return false;
  const hoy = claveDiaArgentina(new Date(ahora));
  const resueltoHoy =
    canceladoTrasLaLlegada(s) &&
    [s.paid_at, s.worker_confirmed_paid_at].some((cuando) => cuando && claveDiaArgentina(cuando) === hoy);
  return !resueltoHoy;
}
