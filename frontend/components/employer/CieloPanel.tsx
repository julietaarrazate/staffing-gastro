import Link from "next/link";
import { NubesCielo } from "@/components/ui";
import { CalendarPlusIcon, PlusIcon, ShareIcon } from "@/components/icons";
import Logo from "@/components/Logo";
import NotificationBell from "@/components/NotificationBell";
import { lineaDeAlcance, QUE_HACER_SIN_GENTE, SIN_GENTE_CERCA, sinGenteCerca } from "@/lib/alcance";
import { formatShiftStartPhrase } from "@/lib/datetime";
import { elegibles, hrefInvitar, lineaDeInvitaciones } from "@/lib/invitaciones";
import type { ResumenPanel, TituloDelDia } from "@/lib/panel-comercio";
import { compartirTurno } from "@/lib/shift-share";
import { SKILL_LABELS, type Shift } from "@/lib/types";

/** «Cocinero/a, hoy a las 21:00»: de qué turno habla el cielo. */
function cualTurno(shift: Shift): string {
  return `${SKILL_LABELS[shift.position]}, ${formatShiftStartPhrase(shift.start_at)}`;
}

/**
 * El cielo del panel del comercio (ADR-0028, maquetas `C-Panel`,
 * `C-Panel-vacio` y `C-Panel-nadie`; compacto desde el 2026-11-21). Responde
 * «¿está cubierto?» y es bajo, para que el primer turno se vea sin bajar:
 *
 * - Una fila de estado: «Marchando» (a la izquierda, si algo busca personal)
 *   y «Evento», un chip chico de vidrio (a la derecha).
 * - El saludo y el número en UNA línea. El número cuenta los turnos del día
 *   que se mira en la tira (hoy, o el día elegido): «Hola, Julieta. Hoy tenés
 *   3 turnos», con «1 sin cubrir» al lado si alguno busca personal; sin
 *   turnos hoy, «Hoy no tenés turnos» y debajo el próximo.
 * - La acción pendiente en una fila: a la izquierda de qué turno se trata, a
 *   la derecha el ámbar «Elegir a quién va». Si nadie se postuló, el texto
 *   («Todavía nadie cantó «oído»») y a cuánta gente se le avisó; si no había
 *   nadie cerca, «Compartir el turno» (ADR-0054).
 * - La tira de días (`tira`) abajo.
 *
 * Es el cielo hondo mientras hay turnos en curso y el de día si no. Un solo
 * ámbar: «Elegir a quién va»; **sin acción pendiente no hay «Publicar turno»
 * acá** (queda el «+» de la barra), salvo en el Panel vacío (`vacio`: ningún
 * turno todavía), donde es la acción de la pantalla; desde `md` ni ahí: el
 * ámbar de «Publicar turno» está en la barra de arriba (ADR-0032). `titulo` en `null`:
 * todavía no se sabe (cargando, error o comercio sin perfil) y el cielo sólo
 * saluda.
 *
 * En la compu (ADR-0032, patrón «tablero»; revisión del 2026-11-30): el cielo
 * lleva el título y la navegación de la pantalla, nada más. Desde `lg`, el
 * título (del tamaño de `.titulo-pantalla`) va en 8 columnas con la tarjeta de
 * elegir en las 4 de la derecha, y la tira de los siete días a lo ancho de las
 * 12. El resumen de la semana es `employer/TarjetaSemana`, en la hoja, y el
 * chip «Evento» se esconde desde `lg` (está en los atajos de la hoja).
 */
export default function CieloPanel({
  nombre,
  resumen,
  titulo,
  conAcciones,
  vacio = false,
  tira = null,
  elegirNeutro = false,
}: {
  nombre?: string;
  resumen: ResumenPanel | null;
  titulo: TituloDelDia | null;
  /** «Evento» (y «Publicar turno» en el Panel vacío): no van mientras carga ni sin perfil. */
  conAcciones: boolean;
  /** El primer día: ningún turno todavía. */
  vacio?: boolean;
  /** La semana que se toca (`SemanaTira`), debajo. */
  tira?: React.ReactNode;
  /** Hay algo más urgente (cerrar o cobrar un turno terminado) que lleva el
   *  tomate de la pantalla: «Elegir a quién va» va en negro. */
  elegirNeutro?: boolean;
}) {
  const hola = nombre ? `Hola, ${nombre}.` : "Hola.";
  const hondo = resumen?.enMarcha ?? false;
  const elegir = resumen?.elegir ?? null;
  const nadie = resumen?.nadie ?? null;
  const sinVerificar = resumen?.sinVerificar ?? null;
  const invitar = resumen?.invitar ?? false;
  // Se publicó y no había a quién avisarle: lo primero es compartirlo. Pasado el
  // plazo se ofrece mirar de nuevo, porque puede haberse sumado gente.
  const solo = sinGenteCerca(nadie);
  const postulados = elegir ? elegibles(elegir) : 0;
  const sinVerificarN = sinVerificar?.pending_applicants_count ?? 0;
  // Un solo tomate por pantalla: si algo más urgente lo lleva, va neutro.
  const claseInvitar = elegirNeutro ? "boton-hondo" : "bg-primary text-night";

  const chipEvento = conAcciones ? (
    // El área de toque llega a 44 px aunque el chip sea chico.
    <Link href="/shifts/new-event" className="chip-vidrio relative shrink-0 before:absolute before:-inset-2 before:content-[''] lg:hidden!">
      <CalendarPlusIcon size={15} /> Evento
    </Link>
  ) : null;
  const filaDeEstado = (
    // En la compu el chip «Evento» va junto a «Marchando»: con el título en
    // la columna de la izquierda, pegado al borde quedaba flotando en el medio.
    // Desde `lg` sin «Marchando» la fila queda vacía (el chip «Evento» pasa a
    // los atajos de la hoja): no se dibuja, para que el título arranque arriba.
    <div
      className={`flex min-h-[32px] items-center justify-between gap-2 md:justify-start ${
        resumen?.marchando ? "lg:mb-3" : "lg:hidden"
      }`}
    >
      {resumen?.marchando ? (
        <span className="chip-vidrio gap-2">
          <span aria-hidden className="pulso-cielo" />
          Buscando personal
        </span>
      ) : (
        <span className="md:hidden" />
      )}
      {chipEvento}
    </div>
  );

  return (
    <div
      data-testid="panel-cielo"
      data-cielo={hondo ? "hondo" : "dia"}
      className={`cielo-de-pantalla panel-cielo app-cielo cielo-limpio cielo-franja px-5 pb-11 pt-4 md:pt-6 ${
        hondo ? "cielo-hondo" : ""
      }`}
    >
      {/* Una nube grande que asoma arriba, lejos de la letra: a la derecha en
          el celular y, en la compu (donde a la derecha va lo que se elige),
          entre las dos columnas. */}
      <NubesCielo
        nubes={[
          { forma: "a", ancho: 230, pos: { right: -64, top: -58 }, className: "md:hidden" },
          { forma: "a", ancho: 250, pos: { left: "30%", top: -74 }, className: "hidden md:block lg:hidden" },
          // Desde `lg` el título mide 32 px y llega más lejos: la nube, más a la derecha.
          { forma: "a", ancho: 250, pos: { left: "45%", top: -74 }, className: "hidden lg:block" },
        ]}
      />

      {/* En el celular no hay encabezado: «oído» y la campanita van acá, sobre
          el cielo. En la compu están en la barra de arriba. */}
      <div className="mb-3 flex items-center justify-between md:hidden">
        <Logo size={44} />
        <NotificationBell variante="vidrio" />
      </div>

      <div className="min-w-0">
      {vacio && conAcciones ? (
        <div className="md:max-w-md lg:max-w-none">
          {filaDeEstado}
          <p aria-hidden className="mt-3 break-words text-body font-semibold lg:mt-0">
            {hola}
          </p>
          <h1
            className="panel-titulo-compu mt-1 text-[min(2.25rem,9.5vw)] font-extrabold leading-none tracking-[-0.035em]"
            data-testid="panel-titulo"
          >
            <span className="sr-only">{hola} </span>
            ¿Te falta alguien hoy?
          </h1>
          <p className="mt-2 text-sm font-semibold">Pedilo como lo dirías en la cocina.</p>
          <Link
            href="/shifts/new"
            data-tour="shifts-publish"
            className="boton-relieve mt-4 flex min-h-[52px] items-center justify-center gap-1.5 bg-primary px-4 text-body font-bold text-night md:hidden"
          >
            <PlusIcon size={18} /> Publicar turno
          </Link>
        </div>
      ) : !titulo || !resumen ? (
        <>
          {filaDeEstado}
          <h1 className="titulo-pantalla mt-3 break-words lg:mt-0">{nombre ? `Hola, ${nombre}` : "Hola"}</h1>
        </>
      ) : (
        <div className="md:grid md:grid-cols-2 md:items-end md:gap-10 lg:grid-cols-12 lg:gap-6 2xl:gap-8">
          <div className="min-w-0 lg:col-span-8">
            {filaDeEstado}
            <h1 className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 lg:mt-0" data-testid="panel-titulo">
              <span className="panel-titulo-compu min-w-0 break-words text-[min(1.375rem,5.6vw)] font-semibold leading-tight tracking-tight">
                {titulo.conSaludo ? `${hola} ` : ""}
                {titulo.antes}
                {titulo.destacado && (
                  <>
                    {" "}
                    <span className="font-extrabold">{titulo.destacado}</span>
                  </>
                )}
              </span>
              {titulo.sinCubrir > 0 && (
                <span className="chip-vidrio shrink-0 !px-2.5 !py-0.5 !text-caption font-bold" data-testid="panel-sin-cubrir">
                  {titulo.sinCubrir} sin cubrir
                </span>
              )}
            </h1>
            {titulo.proximo && (
              <p className="mt-1 text-sm font-semibold" data-testid="panel-proximo">
                {titulo.proximo}
              </p>
            )}
          </div>

          {(elegir || nadie || sinVerificar) && (
            <div className="mt-3 min-w-0 md:mt-0 lg:col-span-4">
              {elegir && (
                <div className="panel-vidrio flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="panel-elegir">
                  <div className="min-w-[min(100%,10rem)] flex-1">
                    <p className="break-words text-caption font-semibold leading-snug">Para elegir · {cualTurno(elegir)}</p>
                    <p className="text-body font-extrabold leading-snug tracking-tight">
                      {postulados === 1 ? "Ya se postuló 1" : `Ya se postularon ${postulados}`}
                    </p>
                  </div>
                  <Link
                    href={`/shifts/${elegir.id}/candidates`}
                    className={`boton-relieve flex min-h-[44px] max-w-full shrink-0 items-center justify-center px-4 text-center text-sm font-bold ${
                      elegirNeutro ? "boton-hondo" : "bg-primary text-night"
                    }`}
                  >
                    Elegir a quién va
                  </Link>
                </div>
              )}
              {sinVerificar && (
                <div className="panel-vidrio" data-testid="panel-sin-verificar">
                  <p className="break-words text-caption font-semibold leading-snug">{cualTurno(sinVerificar)}</p>
                  <p className="text-body font-extrabold leading-snug tracking-tight">
                    {sinVerificarN === 1 ? "Se postuló 1, sin verificar" : `Se postularon ${sinVerificarN}, sin verificar`}
                  </p>
                  <p className="mt-1 text-caption font-semibold leading-snug">
                    Les falta verificar la identidad para que puedas elegirlos. Mientras, invitá a gente verificada cerca.
                  </p>
                  {lineaDeInvitaciones(sinVerificar) && (
                    <p className="mt-1 text-caption font-semibold leading-snug" data-testid="panel-invitaciones">
                      {lineaDeInvitaciones(sinVerificar)}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link
                      href={`/shifts/${sinVerificar.id}/candidates`}
                      className="boton-relieve boton-hondo flex min-h-[44px] items-center justify-center px-4 text-sm font-bold"
                    >
                      Ver postulantes
                    </Link>
                    <Link
                      href={hrefInvitar(sinVerificar)}
                      className="chip-vidrio flex min-h-[44px] items-center justify-center px-4 text-sm font-bold"
                    >
                      Invitar gente cerca
                    </Link>
                  </div>
                </div>
              )}
              {nadie && (
                <div className="panel-vidrio" data-testid="panel-nadie">
                  <p className="break-words text-caption font-semibold leading-snug">{cualTurno(nadie)}</p>
                  <p className="text-body font-extrabold leading-snug tracking-tight">
                    {solo
                      ? SIN_GENTE_CERCA
                      : invitar
                        ? "Nadie se postuló todavía: invitá a gente cerca"
                        : "Todavía nadie cantó «oído»"}
                  </p>
                  {(solo || lineaDeAlcance(nadie)) && (
                    <p className="mt-1 text-caption font-semibold leading-snug" data-testid="panel-alcance">
                      {solo ? QUE_HACER_SIN_GENTE : lineaDeAlcance(nadie)}
                    </p>
                  )}
                  {lineaDeInvitaciones(nadie) && (
                    <p className="mt-1 text-caption font-semibold leading-snug" data-testid="panel-invitaciones">
                      {lineaDeInvitaciones(nadie)}
                    </p>
                  )}
                  {solo && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => compartirTurno(nadie)}
                        data-testid="panel-compartir"
                        className={`boton-relieve flex min-h-[44px] max-w-full items-center justify-center gap-1.5 px-4 text-center text-sm font-bold ${claseInvitar}`}
                      >
                        <ShareIcon size={16} aria-hidden /> Compartir el turno
                      </button>
                      {invitar && (
                        <Link
                          href={hrefInvitar(nadie)}
                          className="chip-vidrio flex min-h-[44px] items-center justify-center px-4 text-sm font-bold"
                        >
                          Buscar de nuevo
                        </Link>
                      )}
                    </div>
                  )}
                  {invitar && !solo && (
                    <Link
                      href={hrefInvitar(nadie)}
                      data-testid="panel-invitar"
                      className={`boton-relieve mt-2 flex min-h-[44px] max-w-full items-center justify-center px-4 text-center text-sm font-bold ${claseInvitar}`}
                    >
                      Invitar gente cerca
                    </Link>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {tira && <div className="mt-4 lg:mt-6">{tira}</div>}
      </div>
    </div>
  );
}
