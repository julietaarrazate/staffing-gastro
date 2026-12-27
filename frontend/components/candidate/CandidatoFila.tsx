"use client";

import Link from "next/link";
import { Avatar, Button } from "@/components/ui";
import { ChevronRightIcon, ClockIcon, ShieldIcon, StarIcon, XCircleIcon } from "@/components/icons";
import { OCUPADA_A_ESA_HORA, PUEDE_IR_YA, textoElegir } from "@/lib/applicants";
import { datosCandidato, type CandidateSignals } from "./CandidateSignals";

/**
 * Una persona de la lista de Candidatos que no es la destacada (dirección
 * suave, ADR-0028): una fila que se toca. La foto, el nombre y sus datos en
 * un renglón llevan al perfil; a la derecha, «Elegir» (liso: el ámbar es de
 * la destacada). Sin poder elegir, la flecha del perfil.
 *
 * En la compu (`onSeleccionar`), tocar a la persona no se va al perfil: la
 * elige para verla en la ficha de al lado (`FichaCandidato`), y la fila
 * elegida se marca. El link sigue ahí (abrir en otra pestaña, teclado).
 *
 * ADR-0033 (2026-12-01): en la compu (`onSeleccionar`) la fila ya no es una
 * tecla: va en la tarjeta de la lista, separada de la anterior por una raya,
 * la elegida con el relleno del campo y un anillo azul hondo, y «Elegir» como
 * botón secundario chico (el ámbar es de «Elegir a <nombre>» en la ficha).
 */
export default function CandidatoFila({
  perfilId,
  nombre,
  foto,
  verificada,
  signals,
  disponible = false,
  marca,
  rotulo,
  motivos = [],
  seleccionada = false,
  onSeleccionar,
  onElegir,
  eligiendo = false,
  bloqueado = false,
  faltaVerificar = false,
  ocupada = false,
  puedeIrYa = false,
  invitar,
}: {
  perfilId: string;
  nombre: string;
  foto: string | null;
  verificada: boolean;
  signals: CandidateSignals;
  /** Prendió «Disponible» (sólo postulantes). */
  disponible?: boolean;
  /** Tuvo este turno y lo dejó: «Rechazó este turno», «Canceló»… */
  marca?: string | null;
  /** Por qué va primero («Mejor calificación»): sólo si la tarjeta destacada no está. */
  rotulo?: string | null;
  /** Lo que explica su lugar en la lista («Entre tus favoritos», «3 turnos en este puesto»). */
  motivos?: string[];
  /** La persona que se ve en la ficha de al lado (compu). */
  seleccionada?: boolean;
  /** Compu: tocar a la persona la elige en vez de abrir su perfil. */
  onSeleccionar?: () => void;
  onElegir?: () => void;
  eligiendo?: boolean;
  bloqueado?: boolean;
  /** No verificó su identidad y hace falta para elegirla: se dice, y no hay «Elegir». */
  faltaVerificar?: boolean;
  /** Ya tiene otro turno a esa hora (ADR-0053): se dice, y no hay «Elegir». */
  ocupada?: boolean;
  /** Se ofreció para ya (carril urgente): lleva la marca y «Aceptar». */
  puedeIrYa?: boolean;
  /** «Invitar» (ADR-0046), al lado de «Elegir» en «Recomendados». */
  invitar?: React.ReactNode;
}) {
  const datos = datosCandidato(signals);
  const enTarjeta = onSeleccionar !== undefined;
  const sePuedeElegir = !faltaVerificar && !ocupada;
  return (
    // Si «Elegir» no entra al lado (letra muy grande en un celular chico),
    // baja a su renglón: el nombre nunca queda en una columna de una letra.
    <div
      data-fila-candidato
      data-seleccionada={enTarjeta && seleccionada ? "" : undefined}
      className={
        enTarjeta
          ? "fila-candidato-compu flex min-w-0 flex-wrap items-center justify-end gap-2"
          : `tecla no-select flex min-w-0 flex-wrap items-center justify-end gap-2 p-2.5 pr-3 ${
              seleccionada ? "outline outline-2 outline-primary-text" : ""
            }`
      }
    >
      <Link
        href={`/workers/${perfilId}`}
        aria-current={seleccionada ? "true" : undefined}
        onClick={
          onSeleccionar
            ? (e) => {
                // Con la tecla modificadora («abrir en otra pestaña») va el link.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onSeleccionar();
              }
            : undefined
        }
        className="flex min-w-[min(100%,11rem)] flex-1 items-center gap-3 rounded-[14px]"
      >
        <Avatar src={foto} name={nombre} id={perfilId} cielo />
        <span className="block min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span data-nombre-candidato className="min-w-0 truncate text-[length:var(--text-fila)] font-bold text-ink">
              {nombre}
            </span>
            {verificada && (
              <span role="img" aria-label="Identidad verificada" title="Identidad verificada" className="shrink-0 text-trust-text">
                <ShieldIcon size={14} />
              </span>
            )}
          </span>
          {!marca && (puedeIrYa || rotulo || motivos.length > 0) && (
            <span data-motivos className="mt-1 flex flex-wrap gap-1">
              {puedeIrYa && (
                <span data-testid="puede-ir-ya" className="chip-suave">
                  {PUEDE_IR_YA}
                </span>
              )}
              {rotulo && !motivos.includes(rotulo) && <span className="chip-suave">{rotulo}</span>}
              {motivos.map((m) => (
                <span key={m} className="chip-suave">
                  {m}
                </span>
              ))}
            </span>
          )}
          {faltaVerificar && (
            <span
              data-testid="falta-verificar-candidato"
              className="mt-0.5 flex items-center gap-1.5 text-caption font-semibold text-ink-soft"
            >
              <ShieldIcon size={13} className="shrink-0" />
              Todavía no verificó su identidad
            </span>
          )}
          {ocupada && (
            <span
              data-testid="ocupada-a-esa-hora"
              className="mt-0.5 flex items-center gap-1.5 text-caption font-semibold text-ink-soft"
            >
              <ClockIcon size={13} className="shrink-0" />
              {OCUPADA_A_ESA_HORA}
            </span>
          )}
          {marca && (
            <span
              data-testid="postulante-desasignado"
              className="mt-0.5 flex items-center gap-1.5 text-caption font-semibold text-ink-soft"
            >
              <XCircleIcon size={13} className="shrink-0" />
              {marca}
            </span>
          )}
          <span className="mt-0.5 block text-caption leading-snug text-ink-soft">
            {disponible && !marca && !ocupada && (
              <>
                <span className="whitespace-nowrap">
                  <span className="font-semibold text-success-text">Disponible</span>
                  {datos.length > 0 && " ·"}
                </span>{" "}
              </>
            )}
            {datos.map((d, i) => (
              <span key={d.clave}>
                {i > 0 && " "}
                {/* El « ·» viaja pegado al dato anterior: no queda huérfano en un renglón.
                    El sello «Nuevo en Oído · identidad verificada» es largo: ese sí
                    baja de renglón, si no queda debajo de «Elegir» en el celular. */}
                <span className={d.clave === "nuevo" ? undefined : "whitespace-nowrap"}>
                  {d.clave === "nota" && (
                    <>
                      <StarIcon size={12} filled className="mr-0.5 inline-block -translate-y-px text-primary-text" />
                      <span className="sr-only">Calificación </span>
                    </>
                  )}
                  {d.clave === "distancia" ? d.texto.toLowerCase() : d.texto}
                  {i < datos.length - 1 && " ·"}
                </span>
              </span>
            ))}
          </span>
        </span>
      </Link>
      {invitar && sePuedeElegir && <span className="shrink-0">{invitar}</span>}
      {onElegir && sePuedeElegir && enTarjeta ? (
        <button
          type="button"
          onClick={onElegir}
          disabled={bloqueado || eligiendo}
          aria-busy={eligiendo}
          aria-label={textoElegir(puedeIrYa, nombre)}
          className="boton-compu boton-compu-chico boton-compu-sec"
        >
          {eligiendo ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              <span className="sr-only">Cargando…</span>
            </>
          ) : (
            textoElegir(puedeIrYa)
          )}
        </button>
      ) : onElegir && sePuedeElegir ? (
        <Button
          size="sm"
          variant="surface"
          onClick={onElegir}
          loading={eligiendo}
          textoCargando="Eligiendo…"
          disabled={bloqueado}
          aria-label={textoElegir(puedeIrYa, nombre)}
          className="boton-quieto min-h-[44px] shrink-0"
        >
          {textoElegir(puedeIrYa)}
        </Button>
      ) : (
        <ChevronRightIcon size={18} className="shrink-0 text-ink-mute" aria-hidden />
      )}
    </div>
  );
}
