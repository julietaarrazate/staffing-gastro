"use client";

import { puedeMarcarAusencia, puedeMarcarLlegada, tomoElTurnoEmpezado } from "@/lib/turno-reofrecido";
import { useState } from "react";
import { useNow } from "@/lib/use-now";
import Link from "next/link";
import { Button, Sheet } from "@/components/ui";
import ShareShiftButton from "@/components/ShareShiftButton";
import { AvisarProblema, EstadoDelProblema } from "@/components/HuboUnProblema";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  LogOutIcon,
  MessageIcon,
  PencilIcon,
  PlusIcon,
  UserCheckIcon,
  WalletIcon,
} from "@/components/icons";
import { isCancellable } from "@/lib/cancelar-turno";
import { ausenciaEnEspera, comercioDijoQueNo, llegadaAvisada } from "@/lib/llegada-avisada";
import { canceladoTrasLaLlegada } from "@/lib/plazos-turno";
import { enPausa, lineaDeLaPausa } from "@/lib/problema";
import { autoFinishPhrase, firstNameOf, nextStepFor, type PrimaryAction } from "@/lib/shift-next-step";
import type { Shift } from "@/lib/types";

/**
 * Acciones de un turno en el panel del comercio.
 *
 * Antes cada tarjeta apilaba hasta 7 botones al mismo nivel y el comercio
 * tenía que deducir cuál correspondía a esta altura del ciclo. Acá se muestra
 * en qué anda el turno + LA acción que le toca al comercio ahora (si le toca
 * alguna), y todo lo demás queda detrás de "Más".
 *
 * Esa acción ocupa siempre el mismo lugar y cambia con el estado («Cerrar
 * turno» pasa a ser «Marcar como pagado»). Por eso los botones se apagan con
 * `locked` (la guarda de `lib/use-tap-guard.ts`: una acción en curso o la
 * lista recién redibujada) y no sólo mientras carga el propio.
 *
 * Los botones son claros, con el biselado de Administración, y el color va
 * sólo en el ícono: tomate para elegir o publicar, verde para lo que avanza el
 * turno o el pago (`.panel-fino` en `globals.css`; Julieta, 2026-12-27).
 * Reemplaza el botón negro del 2026-11-20 y el tomate lleno de la acción más
 * urgente del 2026-12-19: abajo del bloque negro quedaba todo muy cargado.
 */

/** Cómo contesta cada acción: el ícono, qué dice mientras manda y qué dice
 *  cuando salió bien (`palabraDeListo`). */
const CONTESTA: Record<
  PrimaryAction | "yaLlego" | "siLlego",
  { Icono: typeof CheckIcon; tono: "tomate" | "verde"; va?: string; listo?: string }
> = {
  publish: { Icono: PlusIcon, tono: "tomate", va: "Publicando…", listo: "Publicado" },
  candidates: { Icono: UserCheckIcon, tono: "tomate" },
  checkOut: { Icono: LogOutIcon, tono: "verde", va: "Anotando…", listo: "Salida anotada" },
  finish: { Icono: CheckIcon, tono: "verde", va: "Cerrando…", listo: "Turno cerrado" },
  markPaid: { Icono: WalletIcon, tono: "verde", va: "Anotando…", listo: "Pagado" },
  yaLlego: { Icono: CheckIcon, tono: "verde", va: "Anotando…", listo: "Llegada anotada" },
  // «Sí, llegó»: confirma la llegada que la persona avisó sin ubicación (ADR-0061).
  siLlego: { Icono: CheckIcon, tono: "verde", va: "Anotando…", listo: "Llegada confirmada" },
};

/** Lo que dice el botón un instante después de una acción que salió bien. */
export function palabraDeListo(accion: string): string | null {
  return CONTESTA[accion as keyof typeof CONTESTA]?.listo ?? null;
}

function icono(accion: keyof typeof CONTESTA) {
  const { Icono, tono } = CONTESTA[accion];
  return <Icono size={18} aria-hidden className={`tono-${tono} shrink-0`} />;
}

/** «Chat» y «Más»: claros, sin color. */
const QUIETO =
  "boton boton-quieto inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-sm font-semibold";

// Sólo tiene sentido marcar no-show mientras el trabajador confirmado
// todavía no se presentó (antes del check-in) — ADR-0007.
const NO_SHOW_ELIGIBLE = ["confirmado", "en_camino"];
// ...y recién desde 10 minutos después del inicio (puntualidad real): antes, el trabajador todavía puede llegar. A quien tomó el
// turno ya empezado (U080) se le cuenta desde que confirmó. El servidor
// aplica la misma regla (`Shift.no_show`); `puedeMarcarAusencia` sólo evita
// ofrecer la opción antes.

/**
 * La línea de qué está pasando con el turno, en el idioma del comercio: la de
 * `nextStepFor`, salvo pasada la hora sin la llegada marcada (se dice lo que
 * falta) y, con la salida marcada, cuándo lo cierra Oído (decisión 24).
 * `conLlegada`: la pantalla ofrece «Ya llegó». Vacía si el chip ya lo dice.
 */
export function pistaDelTurno(shift: Shift, now: number, conLlegada: boolean): string {
  // En pausa por un aviso de problema (ADR-0057) no hay otra cosa que decir.
  if (enPausa(shift)) return lineaDeLaPausa(shift, "comercio", firstNameOf(shift.worker_name));
  const step = nextStepFor(shift, now);
  // Con un aviso de llegada sin contestar (ADR-0061) la línea es la del aviso,
  // no «todavía no marcó la llegada»: la persona ya dijo que está.
  const llegada =
    conLlegada &&
    !llegadaAvisada(shift) &&
    NO_SHOW_ELIGIBLE.includes(shift.status) &&
    puedeMarcarLlegada(shift, now);
  // Pasada la hora y sin llegada marcada, «Confirmó. Te avisamos cuando salga
  // para allá» ya no es lo que pasa: se dice lo que falta.
  const hint =
    llegada && !shift.en_route_at
      ? `${firstNameOf(shift.worker_name) ?? "La persona"} todavía no marcó la llegada.`
      : step.hint;
  if (!hint) return "";
  const autoFinish = shift.status === "check_out" ? autoFinishPhrase(shift.check_out_at, new Date(now)) : null;
  return autoFinish ? `${hint} Si no lo cerrás, se cierra solo ${autoFinish}.` : hint;
}

/** Los estados en los que la hora cambia lo que se ofrece: «Ya llegó» y «No se
 *  presentó», hasta cuándo puede confirmar quien se eligió y «Ya se fue». */
export const CON_RELOJ = ["asignado", ...NO_SHOW_ELIGIBLE, "check_in", "trabajando"];

export default function ShiftActions({
  shift,
  busy,
  locked,
  onRun,
  onMarkPaid,
  onNoShow,
  onCancel,
  onYaLlego,
  onLlegadaAvisada,
  onOtraPersona,
  onChanged,
  compacta = false,
  hecho = null,
}: {
  shift: Shift;
  /** Qué botón muestra el indicador de carga (`<id>:<acción>`). */
  busy: string | null;
  /** Hay una acción en curso o la lista se acaba de redibujar (`useTapGuard`):
   *  ningún botón de acción de la tarjeta acepta toques. */
  locked: boolean;
  /** `candidates` no pasa por acá (es un Link, no una mutación) y `markPaid`
   *  tampoco: no se puede deshacer, así que primero pide confirmación. */
  onRun: (id: string, action: Exclude<PrimaryAction, "candidates" | "markPaid"> | "cancel") => void;
  onMarkPaid: () => void;
  onNoShow: () => void;
  onCancel: () => void;
  /** «Ya llegó»: el comercio marca la llegada de quien no la marcó y dice si
   *  fue a horario (puntualidad real). Sin esto, la opción no se ofrece. */
  onYaLlego?: (aHorario: boolean) => void;
  /** Llegada avisada sin ubicación (ADR-0061): «Sí, llegó» (`true`) o
   *  «Todavía no llegó» (`false`). Sin esto, ninguna de las dos se ofrece. */
  onLlegadaAvisada?: (llego: boolean) => void;
  /** «Elegir a otra persona»: no esperar más a quien se eligió y todavía no
   *  confirmó (ADR-0053). Pregunta antes. Sin esto, la opción no se ofrece. */
  onOtraPersona?: () => void;
  /** Recarga la lista después de «Hubo un problema» (ADR-0057). Sin esto, la
   *  opción no se ofrece. */
  onChanged?: () => void | Promise<void>;
  /** La fila compacta del Panel en la compu (ADR-0033): sólo los botones, en
   *  una línea; la línea del estado (`pistaDelTurno`) la pone la fila. */
  compacta?: boolean;
  /** Lo que se acaba de hacer con este turno («Salida anotada»): el botón lo dice
   *  mientras la lista se asienta (`useTapGuard`), en lugar de la acción que sigue. */
  hecho?: string | null;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [llegadaOpen, setLlegadaOpen] = useState(false);
  const [problemaOpen, setProblemaOpen] = useState(false);
  // La hora corre mientras la tarjeta está abierta: se relee cada medio
  // minuto para que «Ya llegó» aparezca sola a la hora de inicio, «No se
  // presentó» a los 10 minutos y «Ya se fue» cuando termina el horario.
  // Sólo corre si la hora cambia algo (`CON_RELOJ`) y con la pestaña a la vista
  // (`useNow`): en el resto de las tarjetas no dibuja nada.
  const now = useNow(30_000, CON_RELOJ.includes(shift.status));
  const step = nextStepFor(shift, now);

  // La misma regla que el diálogo y el servidor (`isCancellable`): un turno que
  // ya se trabajó no se cancela, se finaliza y se paga (U081, ADR-0053).
  const canCancel = isCancellable(shift, now);
  // Con un aviso de llegada sin contestar (ADR-0061) no se ofrece «No se
  // presentó»: el comercio primero contesta el aviso. Tampoco en el rato que
  // se le da a la persona después de un «Todavía no llegó». El servidor exige
  // las dos cosas.
  const canNoShow =
    NO_SHOW_ELIGIBLE.includes(shift.status) &&
    puedeMarcarAusencia(shift, now) &&
    !llegadaAvisada(shift) &&
    !ausenciaEnEspera(shift, now);
  // Desde la hora de inicio, si la persona no marcó la llegada, el comercio
  // dice qué pasó: «Ya llegó» (acá) o «No se presentó» (en «Más»).
  // La persona avisó que llegó y su teléfono no pudo ubicarse (ADR-0061): el
  // comercio contesta con un toque. Gana sobre «Ya llegó», que es para quien
  // no dijo nada y por eso pregunta si fue a horario.
  const conAviso = Boolean(onLlegadaAvisada) && llegadaAvisada(shift);
  const canYaLlego =
    !conAviso && Boolean(onYaLlego) && NO_SHOW_ELIGIBLE.includes(shift.status) && puedeMarcarLlegada(shift, now);
  // Tomó el turno ya empezado (el reemplazo, o alguien a quien se eligió
  // tarde): no hay hora pactada, así que «Ya llegó» sólo confirma la llegada.
  const sinHoraPactada = tomoElTurnoEmpezado(shift);
  // En pausa, la línea la reemplaza la caja de `EstadoDelProblema`.
  const hint = compacta || enPausa(shift) ? "" : pistaDelTurno(shift, now, Boolean(onYaLlego));
  const canReportProblem = shift.can_report_problem === true && Boolean(onChanged);
  // Cancelado, el turno ya no tiene a nadie con quien hablar, salvo que la
  // persona ya hubiera llegado: queda por coordinar el pago (ADR-0053).
  const hasWorker =
    Boolean(shift.worker_profile_id) && (shift.status !== "cancelado" || canceladoTrasLaLlegada(shift));

  return (
    <div className={compacta ? "acciones-compu" : "flex flex-col gap-2.5"}>
      {hint && (
        <p className="text-sm text-ink-soft">
          {shift.status === "pagado" && (
            <CheckCircleIcon size={15} className="mr-1 inline-block align-[-2px] text-success-text" />
          )}
          {hint}
        </p>
      )}
      {!compacta && (
        <EstadoDelProblema shift={shift} soy="comercio" nombreDelOtro={firstNameOf(shift.worker_name)} />
      )}

      {/* La fila se parte si no entra: a 320 px «Marcar como pagado» se partía
          en tres renglones al lado de «Chat» y «Más»; ahora el principal pide
          11 rem (lo que mide en un renglón) y, si no los tiene, los otros dos
          bajan (revisión del 2026-11-19). A 390 px entran los tres. */}
      <div className={`flex items-center gap-2 ${compacta ? "flex-nowrap" : "flex-wrap"}`}>
        {hecho ? (
          <Button
            size="sm"
            variant="surface"
            className={compacta ? "shrink-0" : "flex-1 basis-44"}
            listo={hecho}
            avisa={false}
            disabled
          >
            {step.actionLabel ?? hecho}
          </Button>
        ) : step.action === "candidates" ? (
          <Link
            href={`/shifts/${shift.id}/candidates`}
            className={`boton boton-hondo flex min-h-[40px] items-center justify-center gap-2 px-4 py-2 text-center text-sm font-semibold ${compacta ? "shrink-0" : "flex-1 basis-44"}`}
          >
            <UserCheckIcon size={18} aria-hidden className="tono-tomate shrink-0" />
            {step.actionLabel}
          </Link>
        ) : step.action ? (
          <Button
            size="sm"
            variant="surface"
            className={`boton-hondo ${compacta ? "shrink-0" : "flex-1 basis-44"}`}
            leftIcon={icono(step.action)}
            textoCargando={CONTESTA[step.action].va}
            onClick={() =>
              step.action === "markPaid"
                ? onMarkPaid()
                : onRun(shift.id, step.action as Exclude<PrimaryAction, "candidates" | "markPaid">)
            }
            loading={busy === `${shift.id}:${step.action}`}
            disabled={locked}
          >
            {step.actionLabel}
          </Button>
        ) : conAviso ? (
          <Button
            size="sm"
            variant="surface"
            className={`boton-hondo ${compacta ? "shrink-0" : "flex-1 basis-44"}`}
            leftIcon={icono("siLlego")}
            textoCargando={CONTESTA.siLlego.va}
            onClick={() => onLlegadaAvisada?.(true)}
            loading={busy === `${shift.id}:siLlego`}
            disabled={locked}
          >
            Sí, llegó
          </Button>
        ) : canYaLlego ? (
          <Button
            size="sm"
            variant="surface"
            className={`boton-hondo ${compacta ? "shrink-0" : "flex-1 basis-44"}`}
            leftIcon={icono("yaLlego")}
            textoCargando={CONTESTA.yaLlego.va}
            onClick={() => setLlegadaOpen(true)}
            loading={busy === `${shift.id}:yaLlego`}
            disabled={locked}
          >
            Ya llegó
          </Button>
        ) : shift.status === "asignado" && onOtraPersona ? (
          // Quieto: lo normal es esperar la respuesta.
          <Button
            size="sm"
            variant="surface"
            className={`boton-quieto ${compacta ? "shrink-0" : "flex-1 basis-44"}`}
            onClick={onOtraPersona}
            loading={busy === `${shift.id}:unassign`}
            disabled={locked}
          >
            Elegir a otra persona
          </Button>
        ) : null}

        {/* «Chat» y «Más» van juntos: si no entran al lado del principal,
            bajan los dos (sueltos, en las tarjetas de la grilla de escritorio
            bajaba «Más» sola). */}
        <div className="flex shrink-0 gap-2">
          {hasWorker && (
            <Link
              href={`/chats/${shift.id}`}
              aria-label="Abrir chat con el trabajador"
              className={QUIETO}
            >
              <MessageIcon size={16} /> Chat
            </Link>
          )}

          <button
            type="button"
            aria-label="Más acciones"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className={QUIETO}
          >
            Más
          </button>
        </div>
      </div>

      {/* Antes era un dropdown `position: absolute` anclado al botón "Más":
          en mobile terminaba con la esquina fuera de la pantalla (recortado,
          casi ilegible) y en desktop se abría como una ventanita rara —
          dependía de cuánto lugar quedaba a la derecha del botón, que varía
          con el layout de cada tarjeta (bug real con captura, Julieta
          2026-07-31). `Sheet` es `position: fixed` a toda la pantalla — nunca
          se puede recortar ni desalinear, y es el mismo patrón que ya usan
          `/map` y `/shifts/new` para acciones desde una tarjeta. */}
      {/* A quien tomó el turno ya empezado no se le mide la puntualidad: no se
          pregunta «a horario o tarde», sólo se confirma que llegó (el servidor
          tampoco guarda esa respuesta). */}
      <Sheet
        open={llegadaOpen}
        onClose={() => setLlegadaOpen(false)}
        title={sinHoraPactada ? "¿Ya llegó?" : "¿Llegó a horario?"}
      >
        <p className="px-3.5 pb-2 text-sm text-ink-soft">
          {sinHoraPactada
            ? "Todavía no marcó la llegada en la app. La anotamos y le avisamos. Como tomó el turno ya empezado, no cuenta para su puntualidad."
            : "Todavía no marcó la llegada en la app. Lo que indiques queda registrado en su puntualidad, y le avisamos."}
        </p>
        <div className="flex flex-col gap-1 pb-2">
          <MenuButton
            disabled={locked}
            onClick={() => {
              setLlegadaOpen(false);
              onYaLlego?.(true);
            }}
          >
            {sinHoraPactada ? "Sí, ya llegó" : "Sí, llegó a horario"}
          </MenuButton>
          {!sinHoraPactada && (
            <MenuButton
              disabled={locked}
              onClick={() => {
                setLlegadaOpen(false);
                onYaLlego?.(false);
              }}
            >
              Llegó tarde
            </MenuButton>
          )}
        </div>
      </Sheet>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Más acciones">
        <div className="flex flex-col gap-1 pb-2">
          {hasWorker && (
            <MenuLink href={`/workers/${shift.worker_profile_id}`}>
              Ver perfil del trabajador
            </MenuLink>
          )}
          {shift.status === "publicado" && (
            <div className="px-3.5 py-1.5">
              <ShareShiftButton shift={shift} shiftId={shift.id} />
            </div>
          )}
          {shift.is_editable && (
            <MenuLink href={`/shifts/${shift.id}/edit`}>
              <PencilIcon size={15} /> Editar turno
            </MenuLink>
          )}
          <MenuLink href={`/shifts/new?duplicate=${shift.id}`}>
            <CopyIcon size={15} /> Duplicar turno
          </MenuLink>
          {conAviso && !comercioDijoQueNo(shift) && (
            <MenuButton
              disabled={locked}
              onClick={() => {
                setMenuOpen(false);
                onLlegadaAvisada?.(false);
              }}
            >
              <ClockIcon size={15} /> Todavía no llegó
            </MenuButton>
          )}
          {canNoShow && (
            <MenuButton
              disabled={locked}
              onClick={() => {
                setMenuOpen(false);
                onNoShow();
              }}
            >
              <AlertTriangleIcon size={15} /> No se presentó
            </MenuButton>
          )}
          {canReportProblem && (
            <MenuButton
              disabled={locked}
              onClick={() => {
                setMenuOpen(false);
                setProblemaOpen(true);
              }}
            >
              <AlertTriangleIcon size={15} /> Hubo un problema
            </MenuButton>
          )}
          {canCancel && (
            <MenuButton
              danger
              disabled={locked}
              onClick={() => {
                setMenuOpen(false);
                onCancel();
              }}
            >
              Cancelar turno
            </MenuButton>
          )}
        </div>
      </Sheet>

      {onChanged && (
        <AvisarProblema
          shift={shift}
          soy="comercio"
          open={problemaOpen}
          onClose={() => setProblemaOpen(false)}
          onAvisado={onChanged}
        />
      )}
    </div>
  );
}

function MenuLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="fila-hoja"
    >
      {children}
    </Link>
  );
}

function MenuButton({
  children,
  onClick,
  danger,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`fila-hoja ${danger ? "text-danger-text" : ""}`}
    >
      {children}
    </button>
  );
}
