"use client";

import { useState } from "react";
import Link from "next/link";
import AIAssistantBar from "@/components/AIAssistantBar";
import SemanaTira from "@/components/SemanaTira";
import MasAdelante, { type FilaFutura } from "@/components/MasAdelante";
import { pistaDelTurno, CON_RELOJ } from "@/components/ShiftActions";
import { AvisoPagoBajo, ViajeDelTurno } from "@/components/employer/TurnoPanel";
import { TONO_ESTADO } from "@/components/worker/TurnoSuave";
import { DibujoAlmanaque, SinFoto } from "@/components/ui";
import {
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ClockIcon,
  HeartIcon,
  MessageIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/icons";
import { formatDuration, formatShiftStartPhrase, formatShiftTime, shiftDurationMinutes } from "@/lib/datetime";
import { formatPayCompact } from "@/lib/pay";
import { useNow } from "@/lib/use-now";
import { effectiveStatus, firstNameOf } from "@/lib/shift-next-step";
import { claveDeVista, claveDiaArgentina, diaEnPalabras, type DiaSemana } from "@/lib/semana";
import {
  enMarchaAhora,
  estaSemana,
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
  /** La lista está cargada y es de fiar (ni cargando, ni error, ni sin perfil). */
  cargado: boolean;
  /** Mientras no está cargado: el esqueleto, el error o el cartel del perfil. */
  estado: React.ReactNode;
  /** «Publicar evento» y «Publicar turno»: no van mientras carga ni sin perfil. */
  conAcciones: boolean;
  semana: DiaSemana[];
  semanaOffset: number;
  /** El día elegido en la tira (`null`: ninguno). */
  dia: string | null;
  /** El día cuya lista se ve: el elegido o, sin elegido, hoy (`null`: la semana). */
  diaLista: string | null;
  /** Los turnos de la lista (los de `diaLista`, o los de la semana). */
  vistos: Shift[];
  conteoPorDia: ReadonlyMap<string, number>;
  hayAntes: boolean;
  futuros: FilaFutura[];
  onElegirDia: (clave: string | null) => void;
  onSemana: (paso: -1 | 1) => void;
  onVolver: () => void;
  irADia: (clave: string) => void;
  /** Lleva a la semana y al día del turno y baja hasta su fila. */
  verTurno: (shift: Shift) => void;
  /** Los eventos con su cobertura y «Cancelar» (los arma la página). */
  eventos: React.ReactNode;
  /** Las acciones de la fila (`ShiftActions compacta`). */
  acciones: (shift: Shift) => React.ReactNode;
  /** Lo que va debajo de una fila terminada: el cobro (`CobroEnElTurno`). */
  cobro: (shift: Shift) => React.ReactNode;
  /** La calificación de una fila terminada (`ReviewBox`): se abre con
   *  «Calificar», para que la fila siga siendo de una línea. */
  calificar: (shift: Shift) => React.ReactNode;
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

/** «esta noche», «hoy», «mañana a la noche», «el sábado 21/11»: el final del título de la protagonista. */
function paraCuando(shift: Shift, now: Date): string {
  const d = diasEntre(claveDiaArgentina(now), claveDiaArgentina(shift.start_at));
  const noche = Number(formatShiftTime(shift.start_at).slice(0, 2)) >= 19;
  if (d === 0) return noche ? "esta noche" : "hoy";
  if (d === 1) return noche ? "mañana a la noche" : "mañana";
  return formatShiftStartPhrase(shift.start_at, now).replace(/ a las .*$/, "");
}

/** La pastilla de cuándo, arriba de la protagonista. */
function chipCuando(shift: Shift, now: Date): string {
  const t = now.getTime();
  const inicio = new Date(shift.start_at).getTime();
  if (t >= inicio) return `En curso · hasta las ${formatShiftTime(shift.end_at)}`;
  const d = diasEntre(claveDiaArgentina(now), claveDiaArgentina(shift.start_at));
  if (d === 0) {
    const min = Math.round((inicio - t) / 60_000);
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
  const n = shift.pending_applicants_count ?? 0;
  const conPersona = Boolean(shift.worker_name) && !buscando;
  const pago = `${formatPayCompact(shift)}${shift.tips ? " + propinas" : ""}`;
  const estado = buscando
    ? shift.urgent
      ? "Urgente · sin cubrir"
      : "Sin cubrir"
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
              <span className="text-fila font-semibold text-ink">Todavía nadie cantó «oído»</span>
            )
          ) : conPersona ? (
            <>
              <span className="block h-[38px] w-[38px] shrink-0 overflow-hidden rounded-full">
                <SinFoto nombre={shift.worker_name} id={shift.worker_profile_id} tamano={38} />
              </span>
              <span className="min-w-0 text-fila font-semibold text-ink">
                {shift.worker_name}
                <span className="block text-caption font-normal text-ink-soft">
                  {pistaDelTurno(shift, now.getTime(), false) || STATUS_LABELS[effectiveStatus(shift)]}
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
          {buscando ? (
            <Link href={`/shifts/${shift.id}/candidates`} className="boton-compu boton-hondo">
              Elegir a alguien
            </Link>
          ) : shift.worker_profile_id && shift.status !== "cancelado" ? (
            <Link href={`/chats/${shift.id}`} className="boton-compu boton-hondo">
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
  now,
  verTurno,
}: {
  semanaVacia: boolean;
  primerDia: boolean;
  ultimo: Shift | null;
  now: Date;
  verTurno: (shift: Shift) => void;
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
        {ultimo && !primerDia && (
          <button type="button" onClick={() => verTurno(ultimo)} className="boton-compu boton-compu-vidrio mt-5">
            Ver el último turno
          </button>
        )}
      </div>
    </section>
  );
}

const QUE: Record<Pendiente, { titulo: (s: Shift) => string; Icon: typeof CheckIcon }> = {
  elegir: { titulo: (s) => `Elegí para ${SKILL_LABELS[s.position]}`, Icon: UsersIcon },
  cerrar: { titulo: (s) => `Cerrá el turno de ${firstNameOf(s.worker_name) ?? SKILL_LABELS[s.position]}`, Icon: CheckIcon },
  pagar: { titulo: (s) => `Marcá el pago a ${firstNameOf(s.worker_name) ?? "quien trabajó"}`, Icon: WalletIcon },
  publicar: { titulo: (s) => `Publicá el borrador de ${SKILL_LABELS[s.position]}`, Icon: PencilIcon },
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
          const n = s.pending_applicants_count ?? 0;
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
              {que === "elegir" ? (
                <Link href={`/shifts/${s.id}/candidates`} className="fila-atender-compu">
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
                  {STATUS_LABELS[effectiveStatus(s)]} · {formatShiftTime(s.start_at)} – {formatShiftTime(s.end_at)}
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
  acciones,
  cobro,
  calificar,
}: {
  shift: Shift;
  /** La primera fila de su familia: el ancla de `/shifts?tab=<familia>`. */
  ancla: boolean;
  acciones: React.ReactNode;
  cobro: React.ReactNode;
  calificar: React.ReactNode;
}) {
  const [calificando, setCalificando] = useState(false);
  // La hora corre para «todavía no marcó la llegada» (como `ShiftActions`).
  const now = useNow(30_000, CON_RELOJ.includes(shift.status));
  const familia = familyOf(shift.status);
  const buscando = familia === "buscando";
  const tono: Tono = buscando ? "ambar" : (TONO_ESTADO[shift.status] ?? "azul");
  const n = shift.pending_applicants_count ?? 0;
  const pista = pistaDelTurno(shift, now, true);
  const conPersona = Boolean(shift.worker_name) && shift.status !== "cancelado";
  const nombre = firstNameOf(shift.worker_name);
  const linea = buscando
    ? `${shift.urgent ? "Urgente · " : ""}Buscando · ${pista || (n > 0 ? postulantes(n) : "todavía nadie se postuló")}`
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
      className={`fila-compu scroll-mt-24 ${APAGADOS.has(shift.status) ? "fila-compu-apagada" : ""}`}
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
            <h3 className="fila-compu-puesto">{SKILL_LABELS[shift.position]}</h3>
            {linea && <p className="fila-compu-linea">{linea}</p>}
          </div>
        </div>
        <div className="fila-compu-der">
          <span className={`pastilla-compu ${PASTILLA[shift.urgent && buscando ? "rojo" : tono]}`}>
            {tono === "verde" && <CheckIcon size={13} aria-hidden />}
            <span data-testid="shift-status">{STATUS_LABELS[shift.status]}</span>
          </span>
          {calificar && (
            <button
              type="button"
              aria-expanded={calificando}
              onClick={() => setCalificando((c) => !c)}
              className="boton boton-quieto inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-semibold"
            >
              <StarIcon size={15} /> Calificar
            </button>
          )}
          {acciones}
        </div>
      </div>
      <FilaExtra shift={shift}>
        {cobro}
        {calificando && calificar}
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
  numero: number;
  etiqueta: string;
  chip: string;
  tono?: string;
}) {
  const Icon = ICONOS[icono];
  return (
    <section data-testid="panel-indicador" aria-label={etiqueta} className="tarjeta-compu indicador-compu col-span-3">
      <div className="flex items-center justify-between gap-2">
        <span aria-hidden className="indicador-compu-icono">
          <Icon size={18} />
        </span>
        <span className={`pastilla-compu ${tono}`} data-testid={`${id}-chip`}>
          {chip}
        </span>
      </div>
      <p className="indicador-compu-numero" data-testid={id}>
        {numero}
      </p>
      <p className="indicador-compu-etiqueta">{etiqueta}</p>
    </section>
  );
}

export default function PanelCompu(p: PanelCompuProps) {
  const { shifts, now, cargado, verTurno } = p;
  const titulo = p.nombre ? `Hola, ${p.nombre}` : "Hola";

  // Lo que se dibuja sale de los turnos que ya están cargados.
  const hoy = cargado ? tituloDelDia(shifts, null, now) : null;
  const esperando = cargado ? postulantesEsperando(shifts) : 0;
  const principal = cargado ? elegirProtagonista(shifts, now) : null;
  const marcha = cargado ? enMarchaAhora(shifts, now).filter((s) => s.id !== principal?.shift.id) : [];
  const pendientes = cargado ? pendientesDelComercio(shifts) : [];
  const semanaCard = cargado ? estaSemana(shifts, p.semana, now) : null;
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

  // La lista de la semana, por día (con el día arriba si son varios).
  const ordenados = [...p.vistos].sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const dias = new Map<string, Shift[]>();
  for (const s of ordenados) {
    const c = claveDeVista(s, now);
    dias.set(c, [...(dias.get(c) ?? []), s]);
  }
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
  // El próximo turno (el más cercano), para el vacío de la lista.
  const siguiente = cargado ? proximoTurno(shifts, now) : null;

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
                      <b>{esperando === 1 ? "1 persona" : `${esperando} personas`}</b>{" "}
                      {esperando === 1 ? "espera" : "esperan"} tu respuesta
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

      {!cargado ? (
        <div className="tarjeta-compu">{p.estado}</div>
      ) : (
        <div className="grilla-compu">
          {/* Fila 1: la protagonista y lo que hay que atender. */}
          {principal ? (
            <Protagonista shift={principal.shift} motivo={principal.motivo} now={now} verTurno={verTurno} />
          ) : (
            <ProtagonistaVacia
              semanaVacia={(semanaCard?.turnos ?? 0) === 0}
              primerDia={primerDia}
              ultimo={ultimo}
              now={now}
              verTurno={verTurno}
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
                numero={semanaCard?.turnos ?? 0}
                etiqueta="Turnos publicados"
                chip={p.semanaOffset === 0 ? "Esta semana" : "Esa semana"}
              />
              <Indicador
                id="panel-semana-cubiertos"
                icono="cubiertos"
                numero={semanaCard?.cubiertos ?? 0}
                etiqueta="Cubiertos"
                chip={
                  (semanaCard?.sinConfirmar ?? 0) > 0
                    ? `${semanaCard!.sinConfirmar} sin confirmar`
                    : (semanaCard?.turnos ?? 0) === 0
                      ? "Sin turnos"
                      : `${semanaCard?.cubiertos ?? 0} de ${semanaCard?.turnos ?? 0}`
                }
                tono={
                  (semanaCard?.sinConfirmar ?? 0) > 0
                    ? "pastilla-compu-ambar"
                    : (semanaCard?.turnos ?? 0) === 0
                      ? ""
                      : "pastilla-compu-ok"
                }
              />
              <Indicador
                id="panel-semana-por-cubrir"
                icono="reloj"
                numero={semanaCard?.porCubrir ?? 0}
                etiqueta="Por cubrir"
                chip={
                  hoyPorCubrir > 0
                    ? `${hoyPorCubrir} hoy`
                    : (semanaCard?.porCubrir ?? 0) > 0
                      ? "Esta semana"
                      : (semanaCard?.turnos ?? 0) === 0
                        ? "Sin turnos"
                        : "Todo cubierto"
                }
                tono={
                  hoyPorCubrir > 0
                    ? "pastilla-compu-urg"
                    : (semanaCard?.porCubrir ?? 0) > 0 || (semanaCard?.turnos ?? 0) === 0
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
                aria-label={p.semanaOffset === 0 ? "Esta semana" : "Esa semana"}
                className="tarjeta-compu col-span-8 scroll-mt-24"
              >
                <div data-tour="shifts-tira">
                  <SemanaTira
                    compu={{ titulo: p.semanaOffset === 0 ? "Esta semana" : "Esa semana", marcado: p.diaLista }}
                    dias={p.semana}
                    turnosPorDia={p.conteoPorDia}
                    elegido={p.dia}
                    onElegir={p.onElegirDia}
                    onSemana={p.onSemana}
                    esActual={p.semanaOffset === 0}
                    hayAntes={p.hayAntes}
                    hayDespues={p.futuros.length > 0}
                    onVolver={p.onVolver}
                  />
                </div>
                {p.eventos}
                {ordenados.length === 0 ? (
                  <div data-testid="dia-vacio" role="status" className="vacio-semana-compu-tarjeta">
                    <p className="vacio-titulo text-fila font-bold text-ink">
                      {p.diaLista === claveDiaArgentina(now)
                        ? "Hoy no tenés turnos"
                        : p.diaLista
                          ? `Nada el ${diaEnPalabras(p.diaLista)}`
                          : "Nada en esta semana"}
                    </p>
                    {siguiente && (
                      <p className="mt-1 max-w-[68ch] text-body text-ink-soft" data-testid="dia-vacio-proximo">
                        Tu próximo turno es {formatShiftStartPhrase(siguiente.start_at, now)} · {SKILL_LABELS[siguiente.position]}.
                      </p>
                    )}
                    {siguiente && (
                      <div className="mt-4 flex flex-wrap gap-3" data-testid="dia-vacio-acciones">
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
                        {dias.size > 1 && (
                          <p className="dia-grupo-compu">
                            {capitalizar(diaEnPalabras(clave))}
                            {clave === claveDiaArgentina(now) && " · hoy"}
                          </p>
                        )}
                        {lista.map((s) => (
                          <FilaTurnoCompu
                            key={s.id}
                            shift={s}
                            ancla={anclas.has(s.id)}
                            acciones={p.acciones(s)}
                            cobro={p.cobro(s)}
                            calificar={p.calificar(s)}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                <MasAdelante filas={p.futuros} onElegir={p.irADia} />
              </section>

              <div className="costado-compu col-span-4" data-testid="panel-costado">
                {arriba !== "marcha" && marcha.length > 0 && <EnMarcha shifts={marcha} verTurno={verTurno} />}
                <Asistente className="flex-1" />
                {arriba !== "atajos" && <Atajos />}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
