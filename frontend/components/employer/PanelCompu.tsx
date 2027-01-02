"use client";

import { llegadaAvisada, rotuloDeEstado } from "@/lib/llegada-avisada";
import { useState } from "react";
import Link from "next/link";
import AIAssistantBar from "@/components/AIAssistantBar";
import SemanaTira from "@/components/SemanaTira";
import HistorialEnCamino, { type Historial } from "@/components/employer/HistorialEnCamino";
import MasAdelante, { type FilaFutura } from "@/components/MasAdelante";
import CanceladosPanel from "@/components/employer/CanceladosPanel";
import { pistaDelTurno, CON_RELOJ } from "@/components/ShiftActions";
import { reportShiftHref } from "@/lib/support-reference";
import { ARO_DEL_AVISO, AvisoPagoBajo, ViajeDelTurno } from "@/components/employer/TurnoPanel";
import { TONO_ESTADO } from "@/components/worker/TurnoSuave";
import { DibujoAlmanaque, ErrorBanner, SinFoto, Skeleton } from "@/components/ui";
import {
  ArrowRightIcon,
  AlertTriangleIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ClockIcon,
  HeartIcon,
  MessageIcon,
  PencilIcon,
  PlusIcon,
  RepeatIcon,
  SearchIcon,
  ShareIcon,
  StarIcon,
  UserCheckIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/icons";
import { hrefRepetir } from "@/components/employer/RepetirTurno";
import { formatDuration, formatShiftStartPhrase, formatShiftTime, shiftDurationMinutes } from "@/lib/datetime";
import { formatPayCompact, payView } from "@/lib/pay";
import { useNow } from "@/lib/use-now";
import { effectiveStatus, firstNameOf } from "@/lib/shift-next-step";
import { compartirTurno } from "@/lib/shift-share";
import {
  buscandoSinNadie,
  lineaDeAlcance,
  QUE_HACER_SIN_GENTE,
  SIN_GENTE_CERCA,
  sinGenteCerca,
} from "@/lib/alcance";
import { claveDeVista, claveDiaArgentina, diaEnPalabras, type DiaSemana } from "@/lib/semana";
import {
  enMarchaAhora,
  estaSemana,
  ordenMasAdelante,
  proximoTurno,
  familyOf,
  pendientesDelComercio,
  postulantesEsperando,
  protagonista as elegirProtagonista,
  tituloDelDia,
  ultimoTurno,
  type MotivoProtagonista,
  type Pendiente,
} from "@/lib/panel-comercio";
import { SKILL_LABELS, STATUS_LABELS, type Shift } from "@/lib/types";
import { plazoCerrado } from "@/lib/resenas";
import { elegibles, hrefInvitar, lineaDeInvitaciones, pideInvitar, soloSinVerificar } from "@/lib/invitaciones";

/**
 * El Panel del comercio en la compu (ADR-0033, desde `lg`; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/panel.html`). Sin cielo de
 * franja ni hoja: el lienzo y tarjetas de una sola familia en la grilla de 12.
 *
 * - El encabezado en una fila: «Hola, Julieta», la bajada con el día, y a la
 *   derecha «Publicar evento» y «Publicar turno» (el único ámbar fuerte; por
 *   eso la barra no lo repite en el Panel).
 * - Fila 1: la protagonista (8) con el turno que más importa
 *   (`protagonista`) y, al costado (4), «Para atender»; si no hay nada que
 *   atender, «En marcha» o los atajos, para que la fila no quede con un hueco.
 * - Fila 2: los cuatro indicadores.
 * - Fila 3: «Esta semana» (8) con la tira compacta y los turnos como filas
 *   (todas las acciones de siempre, `ShiftActions compacta`) y el costado (4):
 *   «En marcha», «Pedile a Oído» y «Atajos», hasta la misma altura.
 *
 * Todo sale de lo que el Panel ya cargó (`GET /shifts/me`): ningún pedido
 * nuevo. La página decide qué se ve (la semana, el día) y las acciones; esto
 * sólo lo dibuja.
 */
export interface PanelCompuProps {
  nombre?: string;
  shifts: Shift[];
  now: Date;
  /** Quedó un turno a medio cargar en la pestaña (`useHayBorradorTurno`). */
  borrador: boolean;
  /** En qué está la lista: `listo` (cargada y de fiar), `cargando`, `error`
   *  (con `error` y `onReintentar`) o `sin-perfil` (el comercio no se terminó
   *  de crear: `perfilHref` lleva a completarlo). */
  estado: "listo" | "cargando" | "error" | "sin-perfil";
  error: string | null;
  onReintentar: () => void;
  perfilHref: string;
  /** «Publicar evento» y «Publicar turno»: no van mientras carga ni sin perfil. */
  conAcciones: boolean;
  semana: DiaSemana[];
  semanaOffset: number;
  /** El día elegido en la tira (`null`: la semana entera). */
  dia: string | null;
  /** Los turnos de la lista: los del día elegido o los de la semana. */
  vistos: Shift[];
  conteoPorDia: ReadonlyMap<string, number>;
  hayAntes: boolean;
  /** A una semana de antes le pueden faltar turnos por llegar. */
  historial: Historial;
  futuros: FilaFutura[];
  onElegirDia: (clave: string | null) => void;
  onSemana: (paso: -1 | 1) => void;
  onVolver: () => void;
  irADia: (clave: string) => void;
  /** Lleva a la semana y al día del turno y baja hasta su fila. */
  verTurno: (shift: Shift) => void;
  /** El turno del que habló un aviso: su fila queda marcada unos segundos. */
  resaltado: string | null;
  /** Las tarjetas de los eventos de lo que se ve y de las semanas que vienen
   *  (las arma la página), y cuántas son. */
  eventos: React.ReactNode;
  cuantosEventos: number;
  eventosDespues: React.ReactNode;
  cuantosDespues: number;
  /** ¿La flecha de «Semana siguiente» lleva a algo? */
  hayDespues: boolean;
  /** Los que van al renglón «Cancelados» (no vienen en `vistos`). */
  cancelados: Shift[];
  canceladosAbiertos: boolean;
  onCancelados: (abierto: boolean) => void;
  canceladoAbierto: string | null;
  onCancelado: (id: string | null) => void;
  /** Las acciones de la fila (`ShiftActions compacta`). */
  acciones: (shift: Shift) => React.ReactNode;
  /** Lo que va debajo de una fila terminada: el cobro (`CobroEnElTurno`). */
  cobro: (shift: Shift) => React.ReactNode;
  /** La calificación de una fila terminada (`ReviewBox`), o `null`. Se pide
   *  al cargar, como antes, y avisa la nota con `onMiNota` (`null`: falta);
   *  se abre con «Calificar» / «Tu calificación» para que la fila siga
   *  siendo de una línea, y al cerrarse no se desmonta (no se pierde lo escrito). */
  calificar: (shift: Shift, onMiNota: (nota: number | null) => void) => React.ReactNode;
}

const MAX_ATENDER = 3;

const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const DIA_MS = 86_400_000;
const diasEntre = (desde: string, hasta: string) =>
  Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / DIA_MS);

/** «Hoy», «Mañana», «Ayer» o el día corto («Sáb»), para una pastilla. */
function diaCorto(iso: string, now: Date): string {
  const d = diasEntre(claveDiaArgentina(now), claveDiaArgentina(iso));
  if (d === 0) return "Hoy";
  if (d === 1) return "Mañana";
  if (d === -1) return "Ayer";
  const palabras = diaEnPalabras(claveDiaArgentina(iso));
  return Math.abs(d) <= 6 ? capitalizar(palabras.slice(0, 3)) : capitalizar(palabras);
}

/** «hoy a las 23:00» → «Hoy 23:00»; «el sábado 21/11 a las 20:00» → «Sábado 21/11 · 20:00». */
function cuandoCorto(iso: string, now: Date): string {
  const frase = formatShiftStartPhrase(iso, now).replace(/^el /, "");
  return capitalizar(frase.replace(/^(hoy|mañana) a las /, "$1 ").replace(/ a las /, " · "));
}

const HORA_MS = 3_600_000;

/**
 * «esta noche», «hoy», «mañana a la noche», «el sábado 21/11»: el final del
 * título de la protagonista. Un turno que arranca de 00:00 a 05:59 es la
 * noche del día anterior («esta noche» a las 02:00 del viernes, si hoy es
 * jueves).
 */
function paraCuando(shift: Shift, now: Date): string {
  const hora = Number(formatShiftTime(shift.start_at).slice(0, 2));
  const madrugada = hora < 6;
  const ref = madrugada ? new Date(new Date(shift.start_at).getTime() - 6 * HORA_MS).toISOString() : shift.start_at;
  const d = diasEntre(claveDiaArgentina(now), claveDiaArgentina(ref));
  const noche = madrugada || hora >= 19;
  if (d === 0 || (madrugada && d === -1)) return noche ? "esta noche" : "hoy";
  if (d === 1) return noche ? "mañana a la noche" : "mañana";
  const dia = formatShiftStartPhrase(ref, now).replace(/ a las .*$/, "");
  return madrugada ? `la noche del ${dia.replace(/^el /, "")}` : dia;
}

/** La pastilla de cuándo, arriba de la protagonista. */
function chipCuando(shift: Shift, now: Date): string {
  const t = now.getTime();
  const inicio = new Date(shift.start_at).getTime();
  if (t >= inicio) {
    // Uno que busca y ya empezó no está «en curso»: empezó sin nadie.
    const empezo = familyOf(shift.status) === "buscando" ? "Empezó sin cubrir" : "En curso";
    return `${empezo} · hasta las ${formatShiftTime(shift.end_at)}`;
  }
  const d = diasEntre(claveDiaArgentina(now), claveDiaArgentina(shift.start_at));
  if (d === 0) {
    const min = Math.round((inicio - t) / 60_000);
    if (min < 1) return "Hoy · empieza ahora";
    return min < 60 ? `Hoy · empieza en ${min} min` : `Hoy · empieza en ${Math.round(min / 60)} h`;
  }
  return cuandoCorto(shift.start_at, now);
}

const postulantes = (n: number) => `${n} ${n === 1 ? "postulante" : "postulantes"}`;

function Protagonista({
  shift,
  motivo,
  now,
  verTurno,
}: {
  shift: Shift;
  motivo: MotivoProtagonista;
  now: Date;
  verTurno: (shift: Shift) => void;
}) {
  const buscando = familyOf(shift.status) === "buscando";
  const n = elegibles(shift);
  const sinVerificar = soloSinVerificar(shift);
  const invitaciones = lineaDeInvitaciones(shift);
  // Nadie se postuló: a cuánta gente se le avisó y, si no había nadie, compartirlo (ADR-0054).
  const nadie = buscando && n === 0 && !sinVerificar;
  const solo = nadie && sinGenteCerca(shift);
  const alcance = solo ? QUE_HACER_SIN_GENTE : nadie ? lineaDeAlcance(shift) : null;
  const conPersona = Boolean(shift.worker_name) && !buscando;
  const pago = `${formatPayCompact(shift)}${shift.tips ? " + propinas" : ""}`;
  const estado = buscando
    ? shift.urgent
      ? "Urgente · sin cubrir"
      : "Sin cubrir"
    : llegadaAvisada(shift)
      ? rotuloDeEstado(shift, "comercio")
      : STATUS_LABELS[effectiveStatus(shift)];
  return (
    <section
      data-testid="panel-protagonista"
      data-motivo={motivo}
      aria-label="El turno que más importa"
      className="tarjeta-compu tarjeta-protagonista col-span-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="pastilla-compu pastilla-compu-blanca">
          <span aria-hidden className="pastilla-compu-punto" />
          {chipCuando(shift, now)}
        </span>
        <span className="pastilla-compu pastilla-compu-blanca" data-testid="protagonista-estado">
          {estado}
        </span>
      </div>
      <h2 className="protagonista-titulo">
        {SKILL_LABELS[shift.position]} para {paraCuando(shift, now)}
      </h2>
      <p className="protagonista-meta">
        <span>
          {formatShiftTime(shift.start_at)} – {formatShiftTime(shift.end_at)}
        </span>
        <span>{shift.city ?? "Ubicación a confirmar"}</span>
        <span>{pago}</span>
      </p>
      <div className="protagonista-pie">
        <div className="flex min-w-0 items-center gap-3">
          {buscando ? (
            n > 0 ? (
              <>
                <span aria-hidden className="cuenta-compu">
                  {n}
                </span>
                <span className="text-fila font-semibold text-ink">{postulantes(n)} esperan que elijas</span>
              </>
            ) : (
              <span className="text-fila font-semibold text-ink">
                {sinVerificar
                  ? `${postulantes(shift.pending_applicants_count ?? 0)} sin verificar la identidad todavía`
                  : solo
                    ? SIN_GENTE_CERCA
                    : pideInvitar(shift, now)
                      ? "Nadie se postuló todavía: invitá a gente cerca"
                      : "Todavía nadie cantó «oído»"}
                {alcance && (
                  <span className="block text-caption font-normal text-ink-soft" data-testid="protagonista-alcance">
                    {alcance}
                  </span>
                )}
                {invitaciones && <span className="block text-caption font-normal text-ink-soft">{invitaciones}</span>}
              </span>
            )
          ) : conPersona ? (
            <>
              <span className="block h-[38px] w-[38px] shrink-0 overflow-hidden rounded-full">
                <SinFoto nombre={shift.worker_name} id={shift.worker_profile_id} tamano={38} />
              </span>
              <span className="min-w-0 text-fila font-semibold text-ink">
                {shift.worker_name}
                <span className="block text-caption font-normal text-ink-soft">
                  {pistaDelTurno(shift, now.getTime(), true) || STATUS_LABELS[effectiveStatus(shift)]}
                </span>
              </span>
            </>
          ) : (
            <span className="text-fila font-semibold text-ink">{STATUS_LABELS[shift.status]}</span>
          )}
        </div>
        <div className="flex gap-2.5">
          <button type="button" onClick={() => verTurno(shift)} className="boton-compu boton-compu-vidrio">
            Ver turno
          </button>
          {/* Sin nadie cerca al publicar, pasado el plazo: puede haberse sumado gente. */}
          {buscando && n === 0 && (!solo || pideInvitar(shift, now)) && (
            <Link href={hrefInvitar(shift)} className="boton-compu boton-compu-vidrio" data-testid="protagonista-invitar">
              {solo ? "Buscar de nuevo" : "Invitar gente cerca"}
            </Link>
          )}
          {solo ? (
            <button
              type="button"
              onClick={() => compartirTurno(shift)}
              className="boton-compu boton-hondo"
              data-testid="protagonista-compartir"
            >
              <ShareIcon size={18} aria-hidden className="tono-tomate shrink-0" />
              Compartir el turno
            </button>
          ) : buscando ? (
            <Link href={`/shifts/${shift.id}/candidates`} className="boton-compu boton-hondo">
              <UserCheckIcon size={18} aria-hidden className="tono-tomate shrink-0" />
              {sinVerificar ? "Ver postulantes" : "Elegir a alguien"}
            </Link>
          ) : shift.worker_profile_id && shift.status !== "cancelado" ? (
            <Link href={`/chats/${shift.id}`} className="boton-compu boton-hondo">
              <MessageIcon size={18} aria-hidden className="shrink-0" />
              Mensaje
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Sin turnos por delante: el vacío compuesto, con la forma de la protagonista. */
function ProtagonistaVacia({
  semanaVacia,
  primerDia,
  ultimo,
  borrador,
  now,
  verTurno,
  proximoDia,
  irADia,
}: {
  semanaVacia: boolean;
  primerDia: boolean;
  ultimo: Shift | null;
  /** Quedó un turno a medio cargar: en vez de repetir, se sigue con ése. */
  borrador: boolean;
  now: Date;
  verTurno: (shift: Shift) => void;
  /** El día del turno más cercano de las semanas que vienen («Más adelante»), si hay. */
  proximoDia: string | null;
  irADia: (clave: string) => void;
}) {
  return (
    <section
      data-testid="panel-protagonista"
      data-vacio=""
      aria-label="Tus turnos"
      className="tarjeta-compu tarjeta-protagonista protagonista-vacia col-span-8"
    >
      <DibujoAlmanaque />
      <div className="min-w-0" data-testid={primerDia ? "panel-vacio-compu" : undefined}>
        <h2 className="protagonista-titulo">
          {primerDia ? "Todavía no publicaste turnos" : semanaVacia ? "Nada en esta semana" : "No tenés turnos por delante"}
        </h2>
        <p className="max-w-[68ch] text-fila text-ink-soft" data-testid="protagonista-frase">
          {primerDia
            ? "Cuando publiques un turno, lo vas a ver acá: quién se postula, a quién elegiste y cuándo llega."
            : ultimo
              ? `Tu último turno fue ${formatShiftStartPhrase(ultimo.start_at, now)} · ${SKILL_LABELS[ultimo.position]}.`
              : "Cuando publiques un turno, lo vas a ver acá."}
        </p>
        {!primerDia && (proximoDia || ultimo) && (
          <div className="mt-5 flex flex-wrap gap-2.5">
            {/* Como en la tablet: al día del turno más cercano, aunque esté a varias semanas. */}
            {proximoDia && (
              <button type="button" onClick={() => irADia(proximoDia)} className="boton-compu boton-compu-vidrio">
                Ver el próximo turno
              </button>
            )}
            {ultimo &&
              (borrador ? (
                <Link href="/shifts/new" className="boton-compu boton-hondo" data-testid="protagonista-seguir">
                  <ArrowRightIcon size={18} aria-hidden className="tono-tomate shrink-0" />
                  Seguir con el que dejaste
                </Link>
              ) : (
                <Link href={hrefRepetir(ultimo)} className="boton-compu boton-hondo" data-testid="protagonista-repetir">
                  <RepeatIcon size={18} aria-hidden className="tono-tomate shrink-0" />
                  Repetir el último
                </Link>
              ))}
            {ultimo && (
              <button type="button" onClick={() => verTurno(ultimo)} className="boton-compu boton-compu-vidrio">
                Ver el último turno
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const QUE: Record<Pendiente, { titulo: (s: Shift) => string; Icon: typeof CheckIcon }> = {
  elegir: { titulo: (s) => `Elegí para ${SKILL_LABELS[s.position]}`, Icon: UsersIcon },
  cerrar: { titulo: (s) => `Cerrá el turno de ${firstNameOf(s.worker_name) ?? SKILL_LABELS[s.position]}`, Icon: CheckIcon },
  asistencia: { titulo: (s) => `Marcá si vino ${firstNameOf(s.worker_name) ?? "la persona"}`, Icon: ClockIcon },
  salida: { titulo: (s) => `Marcá si ya se fue ${firstNameOf(s.worker_name) ?? "la persona"}`, Icon: ClockIcon },
  pagar: { titulo: (s) => `Marcá el pago a ${firstNameOf(s.worker_name) ?? "quien trabajó"}`, Icon: WalletIcon },
  publicar: { titulo: (s) => `Publicá el borrador de ${SKILL_LABELS[s.position]}`, Icon: PencilIcon },
  // ADR-0057: el turno está en pausa; al comercio le queda contar su versión.
  problema: { titulo: (s) => `${firstNameOf(s.worker_name) ?? "La persona"} avisó un problema: contá tu versión`, Icon: AlertTriangleIcon },
};

function ParaAtender({
  pendientes,
  now,
  verTurno,
}: {
  pendientes: { shift: Shift; que: Pendiente }[];
  now: Date;
  verTurno: (shift: Shift) => void;
}) {
  const [todos, setTodos] = useState(false);
  const vistos = todos ? pendientes : pendientes.slice(0, MAX_ATENDER);
  return (
    <section data-testid="panel-para-atender" aria-label="Para atender" className="tarjeta-compu col-span-4 flex flex-col">
      <div className="tarjeta-compu-cabeza">
        <h2 className="tarjeta-compu-titulo">Para atender</h2>
        <span className="pastilla-compu pastilla-compu-ambar" data-testid="para-atender-cuenta">
          {pendientes.length}
        </span>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
      <ul role="list" className="lista-compu">
        {vistos.map(({ shift: s, que }) => {
          const { titulo, Icon } = QUE[que];
          const n = elegibles(s);
          const detalle =
            que === "elegir"
              ? `${cuandoCorto(s.start_at, now)} · ${postulantes(n)}`
              : `${SKILL_LABELS[s.position]} · ${cuandoCorto(s.start_at, now)}`;
          const contenido = (
            <>
              <span aria-hidden className={`punto-compu ${que === "elegir" ? "punto-compu-ambar" : ""}`}>
                {que === "elegir" ? n : <Icon size={15} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-fila font-semibold text-ink">{titulo(s)}</span>
                <span className="mt-0.5 block text-caption text-ink-soft">{detalle}</span>
              </span>
              <span className="pastilla-compu">{diaCorto(s.start_at, now)}</span>
            </>
          );
          return (
            <li key={`${s.id}:${que}`}>
              {que === "elegir" || que === "problema" ? (
                <Link
                  href={que === "elegir" ? `/shifts/${s.id}/candidates` : reportShiftHref(s.id)}
                  className="fila-atender-compu"
                >
                  {contenido}
                </Link>
              ) : (
                <button type="button" onClick={() => verTurno(s)} className="fila-atender-compu">
                  {contenido}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {pendientes.length > MAX_ATENDER && (
        <button type="button" onClick={() => setTodos((t) => !t)} className="enlace-compu mt-auto self-start pt-2.5">
          {todos ? "Ver menos" : `Ver todo (${pendientes.length})`} <span aria-hidden>{todos ? "↑" : "→"}</span>
        </button>
      )}
    </section>
  );
}

function EnMarcha({
  shifts,
  verTurno,
  className = "",
}: {
  shifts: Shift[];
  verTurno: (shift: Shift) => void;
  className?: string;
}) {
  return (
    <section data-testid="panel-en-marcha" aria-label="En marcha" className={`tarjeta-compu flex flex-col ${className}`}>
      <div className="tarjeta-compu-cabeza">
        <h2 className="tarjeta-compu-titulo">En marcha</h2>
        <span className="pastilla-compu pastilla-compu-ok">
          <span aria-hidden className="pastilla-compu-punto" /> Ahora
        </span>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
      <ul role="list" className="lista-compu">
        {shifts.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => verTurno(s)} className="fila-atender-compu items-center">
              <span className="block h-9 w-9 shrink-0 overflow-hidden rounded-full">
                <SinFoto nombre={s.worker_name} id={s.worker_profile_id ?? s.id} tamano={36} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-fila font-semibold text-ink">
                  {s.worker_name ? `${s.worker_name} · ` : ""}
                  {SKILL_LABELS[s.position]}
                </span>
                <span className="block text-caption text-ink-soft">
                  {llegadaAvisada(s) ? rotuloDeEstado(s, "comercio") : STATUS_LABELS[effectiveStatus(s)]} ·{" "}
                  {formatShiftTime(s.start_at)} – {formatShiftTime(s.end_at)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Atajos({ apilados = false, className = "" }: { apilados?: boolean; className?: string }) {
  return (
    <nav aria-label="Atajos" className={`tarjeta-compu flex flex-col ${className}`}>
      <div className="tarjeta-compu-cabeza">
        <h2 className="tarjeta-compu-titulo">Atajos</h2>
      </div>
      <div className={`grid gap-2.5 ${apilados ? "grid-cols-1" : "grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]"}`}>
        <Link href="/favorites" className="boton-compu boton-compu-sec">
          <HeartIcon size={17} /> Favoritos
        </Link>
        <Link href="/search" className="boton-compu boton-compu-sec">
          <SearchIcon size={17} /> Buscar personal
        </Link>
        {apilados && (
          <Link href="/chats" className="boton-compu boton-compu-sec">
            <MessageIcon size={17} /> Mensajes
          </Link>
        )}
      </div>
    </nav>
  );
}

function Asistente({ className = "" }: { className?: string }) {
  return (
    <section aria-label="Pedile a Oído" className={`tarjeta-compu tarjeta-cielo ${className}`}>
      <div className="tarjeta-compu-cabeza">
        <h2 className="tarjeta-compu-titulo">Pedile a Oído</h2>
        <span className="pastilla-compu pastilla-compu-blanca">Asistente</span>
      </div>
      <p className="mb-3.5 max-w-[68ch] text-body text-ink-soft">
        Contale lo que te falta como se lo dirías a alguien de la cocina: «un mozo para el sábado a la noche».
      </p>
      <div className="asistente-compu">
        <AIAssistantBar />
      </div>
    </section>
  );
}

const PRIMER_DIA = [
  { titulo: "Cantás el pedido", detalle: "Puesto, horario y cuánto pagás. Lleva un minuto." },
  { titulo: "Les avisamos a quienes están cerca", detalle: "Acá vas viendo quién se postula y cómo le fue antes." },
  { titulo: "Elegís y te contestan «¡oído!»", detalle: "Se escriben por el chat y ves cuando sale para tu local." },
];

function AsiSaleUnTurno() {
  return (
    <section data-testid="panel-primer-dia" aria-label="Así sale un turno" className="tarjeta-compu col-span-4">
      <div className="tarjeta-compu-cabeza">
        <h2 className="tarjeta-compu-titulo">Así sale un turno</h2>
      </div>
      <ol className="flex flex-col gap-4">
        {PRIMER_DIA.map((paso, i) => (
          <li key={paso.titulo} className="flex gap-3">
            <span aria-hidden className="punto-compu">
              {i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-fila font-semibold text-ink">{paso.titulo}</span>
              <span className="block text-caption text-ink-soft">{paso.detalle}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

type Tono = "ambar" | "verde" | "rojo" | "gris" | "azul";
const PASTILLA: Record<Tono, string> = {
  ambar: "pastilla-compu-ambar",
  verde: "pastilla-compu-ok",
  rojo: "pastilla-compu-urg",
  gris: "",
  azul: "pastilla-compu-hondo",
};
const APAGADOS = new Set(["cancelado", "pagado", "no_cubierto"]);

/** Un turno de la semana como fila compacta (la maqueta): la hora, la barrita
 *  del estado, el puesto con su línea, la pastilla y las acciones de siempre. */
function FilaTurnoCompu({
  shift,
  ancla,
  resaltado,
  acciones,
  cobro,
  calificar,
}: {
  shift: Shift;
  /** La primera fila de su familia: el ancla de `/shifts?tab=<familia>`. */
  ancla: boolean;
  resaltado: boolean;
  acciones: React.ReactNode;
  cobro: React.ReactNode;
  calificar: PanelCompuProps["calificar"];
}) {
  const [calificando, setCalificando] = useState(false);
  // La nota que ya puso el comercio: `undefined` mientras se carga, `null` si falta.
  const [miNota, setMiNota] = useState<number | null | undefined>(undefined);
  const caja = calificar(shift, setMiNota);
  const idCaja = `calificar-${shift.id}`;
  const pay = payView(shift);
  const extras = [shift.tips && "propinas", shift.meal && "comida"].filter(Boolean) as string[];
  // La hora corre para lo que falta marcar (como `ShiftActions`).
  const now = useNow(30_000, CON_RELOJ.includes(shift.status));
  const familia = familyOf(shift.status);
  const buscando = familia === "buscando";
  const tono: Tono = buscando ? "ambar" : (TONO_ESTADO[shift.status] ?? "azul");
  const n = elegibles(shift);
  const invitaciones = lineaDeInvitaciones(shift);
  // El alcance va adentro de la frase «Buscando · …» (`buscandoSinNadie`), no como pista aparte.
  const pistaSola = pistaDelTurno(shift, now, true);
  const pista = pistaSola === lineaDeAlcance(shift) ? "" : pistaSola;
  const conPersona = Boolean(shift.worker_name) && shift.status !== "cancelado";
  const nombre = firstNameOf(shift.worker_name);
  const linea = buscando
    ? `${shift.urgent ? "Urgente · " : ""}Buscando · ${
        pista ||
        (n > 0
          ? postulantes(n)
          : soloSinVerificar(shift)
            ? `${postulantes(shift.pending_applicants_count ?? 0)} sin verificar`
            : buscandoSinNadie(shift))
      }${invitaciones ? ` · ${invitaciones}` : ""}`
    : conPersona
      ? pista && nombre && pista.includes(nombre)
        ? pista
        : [shift.worker_name, pista].filter(Boolean).join(" · ")
      : pista || (shift.city ?? "");
  const durationMin = shiftDurationMinutes(shift.start_at, shift.end_at);
  return (
    <article
      data-testid="shift-card"
      data-shift-id={shift.id}
      data-turno="fila-compu"
      data-family={ancla ? familia : undefined}
      className={`fila-compu scroll-mt-24 ${APAGADOS.has(shift.status) ? "fila-compu-apagada" : ""} ${resaltado ? ARO_DEL_AVISO : ""}`}
    >
      <div className="fila-compu-principal">
        <div className="fila-compu-izq">
          <div className="fila-compu-hora">
            <p>{formatShiftTime(shift.start_at)}</p>
            <p>
              a {formatShiftTime(shift.end_at)}
              {durationMin != null && ` · ${formatDuration(durationMin)}`}
            </p>
          </div>
          <span aria-hidden className="fila-compu-barrita" data-tono={tono} />
          <div className="min-w-0">
            <h3 className="fila-compu-puesto">
              {SKILL_LABELS[shift.position]}
              {/* El pago y sus extras, como en la fila del celular. */}
              <span className="fila-compu-pago">
                <span className="sr-only">Pago: </span>
                {pay.amount}
                {pay.suffix && ` ${pay.suffix}`}
                {extras.length > 0 && <span className="fila-compu-extras"> + {extras.join(" + ")}</span>}
              </span>
            </h3>
            {linea && <p className="fila-compu-linea">{linea}</p>}
            {shift.event_name && (
              <p className="fila-compu-evento">
                <CalendarPlusIcon size={12} aria-hidden /> {shift.event_name}
              </p>
            )}
          </div>
        </div>
        <div className="fila-compu-der">
          <span className={`pastilla-compu ${PASTILLA[shift.urgent && buscando ? "rojo" : tono]}`}>
            {tono === "verde" && <CheckIcon size={13} aria-hidden />}
            <span data-testid="shift-status">{rotuloDeEstado(shift, "comercio")}</span>
          </span>
          {caja && (
            <button
              type="button"
              aria-expanded={calificando}
              aria-controls={idCaja}
              onClick={() => setCalificando((c) => !c)}
              className="boton boton-quieto inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-semibold"
            >
              {typeof miNota === "number" ? (
                <>
                  Tu calificación
                  <span className="sr-only">({miNota} de 5)</span>
                  <span aria-hidden className="inline-flex">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <StarIcon key={i} size={12} filled={i <= miNota} className={i <= miNota ? "text-rating" : "text-ink/25"} />
                    ))}
                  </span>
                </>
              ) : shift.my_review == null && plazoCerrado(shift.review_closes_at) ? (
                // Ya no se puede calificar; la caja queda sólo para responder
                // por la llegada, que no tiene plazo.
                <>¿Llegó a horario?</>
              ) : (
                <>
                  <StarIcon size={15} /> Calificar
                </>
              )}
            </button>
          )}
          {acciones}
        </div>
      </div>
      <FilaExtra shift={shift}>
        {cobro}
        {caja && (
          <div id={idCaja} hidden={!calificando}>
            {caja}
          </div>
        )}
      </FilaExtra>
    </article>
  );
}

/** Lo que va debajo de la fila sólo cuando hace falta: el aviso de pago bajo,
 *  el viaje, el cobro y la calificación. Sin nada, no se dibuja. */
function FilaExtra({ shift, children }: { shift: Shift; children: React.ReactNode }) {
  return (
    <div className="fila-compu-extra">
      <AvisoPagoBajo shift={shift} />
      <ViajeDelTurno shift={shift} />
      {children}
    </div>
  );
}

/** Mientras carga: esqueletos con la forma de las tarjetas. */
function EsqueletoCompu() {
  const caja = (clase: string, alto: string) => (
    <div className={`tarjeta-compu ${clase}`}>
      <Skeleton className={`${alto} w-full`} />
    </div>
  );
  return (
    <div className="grilla-compu" role="status" aria-busy="true" data-testid="panel-cargando">
      <span className="sr-only">Cargando tus turnos…</span>
      {caja("col-span-8", "h-56")}
      {caja("col-span-4", "h-56")}
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="contents">
          {caja("col-span-3", "h-24")}
        </div>
      ))}
      {caja("col-span-8", "h-72")}
      {caja("col-span-4", "h-72")}
    </div>
  );
}

const ICONOS = { calendario: CalendarIcon, cubiertos: CheckIcon, reloj: ClockIcon, gente: UsersIcon };

function Indicador({
  id,
  icono,
  numero,
  etiqueta,
  chip,
  tono = "",
}: {
  id: string;
  icono: keyof typeof ICONOS;
  /** `null`: todavía no se sabe. */
  numero: number | null;
  etiqueta: string;
  chip: string;
  tono?: string;
}) {
  const Icon = ICONOS[icono];
  return (
    // Un `div`, no una región: la etiqueta visible ya dice qué es.
    <div data-testid="panel-indicador" className="tarjeta-compu indicador-compu col-span-3">
      <div className="flex items-center justify-between gap-2">
        <span aria-hidden className="indicador-compu-icono">
          <Icon size={18} />
        </span>
        <span className={`pastilla-compu ${tono}`} data-testid={`${id}-chip`}>
          {chip}
        </span>
      </div>
      <p className="indicador-compu-numero" data-testid={id}>
        {numero ?? <Skeleton className="h-[1em] w-[1.25em]" />}
      </p>
      <p className="indicador-compu-etiqueta">{etiqueta}</p>
    </div>
  );
}

export default function PanelCompu(p: PanelCompuProps) {
  const { shifts, now, verTurno } = p;
  const cargado = p.estado === "listo";
  const titulo = p.nombre ? `Hola, ${p.nombre}` : "Hola";

  // Lo que se dibuja sale de los turnos que ya están cargados.
  const hoy = cargado ? tituloDelDia(shifts, null, now) : null;
  const esperando = cargado ? postulantesEsperando(shifts) : 0;
  const principal = cargado ? elegirProtagonista(shifts, now) : null;
  const marcha = cargado ? enMarchaAhora(shifts, now).filter((s) => s.id !== principal?.shift.id) : [];
  const pendientes = cargado ? pendientesDelComercio(shifts, now) : [];
  const semanaCard = cargado && !p.historial.falta ? estaSemana(shifts, p.semana, now) : null;
  const cualSemana = p.semanaOffset === 0 ? "Esta semana" : "Esa semana";
  const primerDia = cargado && shifts.length === 0;
  const ultimo = cargado && !principal ? ultimoTurno(shifts, now) : null;
  // Al costado de la protagonista: lo que hay que atender; si no hay, lo que
  // está en marcha; si tampoco, los atajos (la fila no queda con un hueco).
  const arriba: "atender" | "marcha" | "atajos" | "primer-dia" = primerDia
    ? "primer-dia"
    : pendientes.length > 0
      ? "atender"
      : marcha.length > 0
        ? "marcha"
        : "atajos";
  const hoyPorCubrir = cargado
    ? shifts.filter(
        (s) => familyOf(s.status) === "buscando" && claveDiaArgentina(s.start_at) === claveDiaArgentina(now)
      ).length
    : 0;

  // La lista: la semana entera agrupada por día o, con un día elegido, ese
  // día. Primero hoy, después los días que vienen y al final, bajo «Antes en
  // la semana», los que ya pasaron (cada tramo en orden).
  const hoyClave = claveDiaArgentina(now);
  const porFecha = [...p.vistos].sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const porDia = new Map<string, Shift[]>();
  for (const s of porFecha) {
    const c = claveDeVista(s, now);
    porDia.set(c, [...(porDia.get(c) ?? []), s]);
  }
  const claves = [...porDia.keys()];
  const dias = new Map<string, Shift[]>(
    [...claves.filter((c) => c >= hoyClave), ...claves.filter((c) => c < hoyClave)].map((c) => [c, porDia.get(c)!])
  );
  const primerPasado = !p.dia && p.semanaOffset === 0 ? claves.find((c) => c < hoyClave) : undefined;
  const ordenados = [...dias.values()].flat();
  // La primera fila de cada familia lleva `data-family`: el enlace
  // `/shifts?tab=<familia>` (el asistente) baja hasta ahí.
  const anclas = new Set<string>();
  const familiasVistas = new Set<string>();
  for (const s of ordenados) {
    const f = familyOf(s.status);
    if (!familiasVistas.has(f)) {
      familiasVistas.add(f);
      anclas.add(s.id);
    }
  }
  // El próximo turno (el más cercano), para el vacío de la lista; y el día
  // del más cercano de las semanas que vienen, para la protagonista vacía.
  const siguiente = cargado ? proximoTurno(shifts, now) : null;
  const ultimoDeLaSemana = p.semana[p.semana.length - 1].clave;
  const proximoDia =
    ordenMasAdelante(shifts, ultimoDeLaSemana, now)
      .map((s) => claveDiaArgentina(s.start_at))
      .sort()[0] ?? null;
  // Con algo para mirar abajo, la semana vacía se dice en una línea.
  const algoAbajo = p.cuantosDespues > 0 || p.futuros.length > 0 || p.cancelados.length > 0;

  return (
    <div className="app-ancho panel-compu" data-testid="panel-compu">
      <div className="encabezado-compu">
        <div className="min-w-0">
          <h1 className="encabezado-compu-titulo" data-testid="panel-titulo">
            {titulo}
          </h1>
          {cargado && hoy && (
            <p className="encabezado-compu-bajada" data-testid="panel-bajada">
              {primerDia ? (
                "¿Te falta alguien hoy? Pedilo como lo dirías en la cocina."
              ) : (
                <>
                  {hoy.cuenta > 0 ? (
                    <>
                      Hoy tenés <b>{hoy.destacado}</b>
                      {hoy.sinCubrir > 0 && ` · ${hoy.sinCubrir} sin cubrir`}
                    </>
                  ) : (
                    <>
                      Hoy no tenés turnos
                      {hoy.proximo && ` · ${hoy.proximo.charAt(0).toLowerCase()}${hoy.proximo.slice(1)}`}
                    </>
                  )}
                  {esperando > 0 && (
                    <>
                      {" · "}
                      {/* Postulaciones, no personas: una persona puede postularse a dos turnos. */}
                      <b>{esperando === 1 ? "1 postulación" : `${esperando} postulaciones`}</b> sin responder
                    </>
                  )}
                </>
              )}
            </p>
          )}
        </div>
        {p.conAcciones && (
          <div className="encabezado-compu-acciones">
            <Link href="/shifts/new-event" className="boton-compu boton-compu-sec">
              <CalendarPlusIcon size={18} /> Publicar evento
            </Link>
            <Link href="/shifts/new" data-tour="shifts-publish" className="boton-compu boton-compu-ambar">
              <PlusIcon size={18} strokeWidth={2.4} /> Publicar turno
            </Link>
          </div>
        )}
      </div>

      {p.estado === "cargando" ? (
        <EsqueletoCompu />
      ) : p.estado !== "listo" ? (
        <div className="grilla-compu">
          {p.estado === "sin-perfil" ? (
            <section
              data-testid="panel-protagonista"
              data-sin-perfil=""
              aria-label="Tu comercio"
              className="tarjeta-compu tarjeta-protagonista protagonista-vacia col-span-8"
            >
              <DibujoAlmanaque />
              <div className="min-w-0">
                <h2 className="protagonista-titulo">Te falta completar tu comercio</h2>
                <p className="max-w-[68ch] text-fila text-ink-soft">
                  Cargá el nombre y la ubicación para publicar turnos y que te encuentren los candidatos.
                </p>
                <Link href={p.perfilHref} className="boton-compu boton-hondo mt-5">
                  Completar mi comercio
                </Link>
              </div>
            </section>
          ) : (
            <section data-testid="panel-protagonista" data-error="" aria-label="Tus turnos" className="tarjeta-compu col-span-8">
              <ErrorBanner message={p.error ?? "Error al cargar tus turnos"} onRetry={p.onReintentar} />
            </section>
          )}
          {p.estado === "sin-perfil" ? <AsiSaleUnTurno /> : <Atajos apilados className="col-span-4" />}
        </div>
      ) : (
        <div className="grilla-compu">
          {/* Fila 1: la protagonista y lo que hay que atender. */}
          {principal ? (
            <Protagonista shift={principal.shift} motivo={principal.motivo} now={now} verTurno={verTurno} />
          ) : (
            <ProtagonistaVacia
              semanaVacia={semanaCard?.turnos === 0}
              primerDia={primerDia}
              ultimo={ultimo}
              borrador={p.borrador}
              now={now}
              verTurno={verTurno}
              proximoDia={proximoDia}
              irADia={p.irADia}
            />
          )}
          {arriba === "atender" && <ParaAtender pendientes={pendientes} now={now} verTurno={verTurno} />}
          {arriba === "marcha" && <EnMarcha shifts={marcha} verTurno={verTurno} className="col-span-4" />}
          {arriba === "atajos" && <Atajos apilados className="col-span-4" />}
          {arriba === "primer-dia" && <AsiSaleUnTurno />}

          {primerDia ? (
            <>
              {/* El primer día no hay semana ni números: el asistente y los atajos. */}
              <Asistente className="col-span-8" />
              <Atajos className="col-span-4" />
            </>
          ) : (
            <>
              {/* Fila 2: los cuatro indicadores. */}
              <Indicador
                id="panel-semana-turnos"
                icono="calendario"
                numero={semanaCard?.turnos ?? null}
                etiqueta="Turnos publicados"
                chip={cualSemana}
              />
              <Indicador
                id="panel-semana-cubiertos"
                icono="cubiertos"
                numero={semanaCard?.cubiertos ?? null}
                etiqueta="Cubiertos"
                chip={
                  !semanaCard
                    ? cualSemana
                    : semanaCard.sinConfirmar > 0
                      ? `${semanaCard.sinConfirmar} sin confirmar`
                      : semanaCard.turnos === 0
                        ? "Sin turnos"
                        : `${semanaCard.cubiertos} de ${semanaCard.turnos}`
                }
                tono={
                  !semanaCard || semanaCard.turnos === 0
                    ? ""
                    : semanaCard.sinConfirmar > 0
                      ? "pastilla-compu-ambar"
                      : "pastilla-compu-ok"
                }
              />
              <Indicador
                id="panel-semana-por-cubrir"
                icono="reloj"
                numero={semanaCard?.porCubrir ?? null}
                etiqueta="Por cubrir"
                chip={
                  hoyPorCubrir > 0
                    ? `${hoyPorCubrir} hoy`
                    : !semanaCard || semanaCard.porCubrir > 0
                      ? cualSemana
                      : semanaCard.turnos === 0
                        ? "Sin turnos"
                        : "Todo cubierto"
                }
                tono={
                  hoyPorCubrir > 0
                    ? "pastilla-compu-urg"
                    : !semanaCard || semanaCard.porCubrir > 0 || semanaCard.turnos === 0
                      ? ""
                      : "pastilla-compu-ok"
                }
              />
              <Indicador
                id="panel-postulantes-esperando"
                icono="gente"
                numero={esperando}
                etiqueta="Postulantes esperando"
                chip={esperando > 0 ? "Sin responder" : "Al día"}
                tono={esperando > 0 ? "pastilla-compu-hondo" : ""}
              />

              {/* Fila 3: la semana y su costado. */}
              <section
                data-testid="panel-semana-compu"
                aria-label={cualSemana}
                className="tarjeta-compu col-span-8 scroll-mt-24"
              >
                <div data-tour="shifts-tira">
                  <SemanaTira
                    compu={{ titulo: cualSemana }}
                    dias={p.semana}
                    turnosPorDia={p.conteoPorDia}
                    elegido={p.dia}
                    onElegir={p.onElegirDia}
                    onSemana={p.onSemana}
                    esActual={p.semanaOffset === 0}
                    hayAntes={p.hayAntes}
                    hayDespues={p.hayDespues}
                    onVolver={p.onVolver}
                  />
                </div>
                {p.cuantosEventos > 0 && <div className="mb-4 flex flex-col gap-2.5">{p.eventos}</div>}
                {ordenados.length === 0 && p.historial.falta ? null : ordenados.length === 0 && p.cuantosEventos === 0 ? (
                  <div
                    data-testid="dia-vacio"
                    role="status"
                    className={algoAbajo ? "flex flex-wrap items-center gap-x-4 gap-y-2" : "vacio-semana-compu-tarjeta"}
                  >
                    {algoAbajo ? (
                      <p className="flex items-center gap-2 text-body text-ink-soft">
                        <CalendarIcon size={18} aria-hidden className="shrink-0" />
                        {p.dia === hoyClave
                          ? "Hoy no hay turnos"
                          : p.dia
                            ? `Nada el ${diaEnPalabras(p.dia)}`
                            : p.semanaOffset === 0
                              ? "Esta semana no hay turnos"
                              : "Esa semana no hay turnos"}
                      </p>
                    ) : (
                      <>
                        <p className="vacio-titulo text-fila font-bold text-ink">
                          {p.dia === hoyClave
                            ? "Hoy no tenés turnos"
                            : p.dia
                              ? `Nada el ${diaEnPalabras(p.dia)}`
                              : "Nada en esta semana"}
                        </p>
                        {siguiente && (
                          <p className="mt-1 max-w-[68ch] text-body text-ink-soft" data-testid="dia-vacio-proximo">
                            Tu próximo turno es {formatShiftStartPhrase(siguiente.start_at, now)} · {SKILL_LABELS[siguiente.position]}.
                          </p>
                        )}
                      </>
                    )}
                    {siguiente && (
                      <div className={algoAbajo ? "flex gap-3" : "mt-4 flex flex-wrap gap-3"} data-testid="dia-vacio-acciones">
                        <button
                          type="button"
                          onClick={() => verTurno(siguiente)}
                          className="boton-compu boton-compu-chico boton-compu-sec"
                        >
                          Ver el próximo turno
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div data-testid="shifts-panel-list">
                    {[...dias.entries()].map(([clave, lista]) => (
                      <div key={clave} className="grupo-dia-compu">
                        {clave === primerPasado && (
                          <p className="antes-compu" data-testid="antes-en-la-semana">
                            Antes en la semana
                          </p>
                        )}
                        {!p.dia && (
                          <p className="dia-grupo-compu" data-testid="dia-grupo">
                            {clave === hoyClave ? `Hoy, ${diaEnPalabras(clave)}` : capitalizar(diaEnPalabras(clave))}
                          </p>
                        )}
                        {lista.map((s) => (
                          <FilaTurnoCompu
                            key={s.id}
                            shift={s}
                            ancla={anclas.has(s.id)}
                            resaltado={p.resaltado === s.id}
                            acciones={p.acciones(s)}
                            cobro={p.cobro(s)}
                            calificar={p.calificar}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                <HistorialEnCamino historial={p.historial} />
                <CanceladosPanel
                  turnos={p.cancelados}
                  abierto={p.canceladosAbiertos}
                  onAbierto={p.onCancelados}
                  turnoAbierto={p.canceladoAbierto}
                  onTurno={p.onCancelado}
                  tarjeta={(s) => (
                    <FilaTurnoCompu
                      shift={s}
                      ancla={false}
                      resaltado={p.resaltado === s.id}
                      acciones={p.acciones(s)}
                      cobro={p.cobro(s)}
                      calificar={p.calificar}
                    />
                  )}
                />
                <MasAdelante
                  filas={p.futuros}
                  onElegir={p.irADia}
                  eventos={p.eventosDespues}
                  cuantosEventos={p.cuantosDespues}
                />
              </section>

              <div className="costado-compu col-span-4" data-testid="panel-costado">
                {arriba !== "marcha" && marcha.length > 0 && <EnMarcha shifts={marcha} verTurno={verTurno} />}
                <Asistente />
                {arriba !== "atajos" && <Atajos />}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
