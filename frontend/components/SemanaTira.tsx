"use client";

import { useLayoutEffect, useRef } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { rotuloSemana, type DiaSemana } from "@/lib/semana";

/**
 * La semana del cielo, que se toca: siete días de lunes a domingo. Tocar uno
 * lo elige (la tecla blanca) y tocarlo otra vez lo suelta; hoy, sin elegir,
 * lleva un aro fino. Un punto marca los días con turnos. Las flechas cambian
 * de semana (con un puntito si del otro lado hay turnos) y, estando en otra,
 * «Volver a esta semana».
 *
 * Es una pieza compartida (Mis turnos y el Panel del comercio): no sabe qué
 * son los turnos ni filtra nada, sólo avisa qué se tocó. Quien la usa decide
 * qué hacer con el día elegido (y soltarlo al cambiar de semana). Se pinta
 * sobre un `.app-cielo` dentro de `.estilo-suave`.
 */
export interface SemanaTiraProps {
  /** Los siete días de la semana que se ve (`semanaArgentina`). */
  dias: DiaSemana[];
  /** Cuántos turnos hay por día (clave "YYYY-MM-DD"); sin entrada, ninguno. */
  turnosPorDia: ReadonlyMap<string, number>;
  /** La clave del día elegido, o `null` con la semana entera. */
  elegido: string | null;
  /** Se tocó un día: su clave para elegirlo, `null` si era el elegido. */
  onElegir: (clave: string | null) => void;
  /** Se tocó una flecha: -1 la semana anterior, 1 la siguiente. */
  onSemana: (paso: -1 | 1) => void;
  /** La semana que se ve es la de hoy (cambia el rótulo y esconde «Volver»). */
  esActual: boolean;
  /** Hay turnos en semanas anteriores / siguientes: un puntito en la flecha. */
  hayAntes?: boolean;
  hayDespues?: boolean;
  /** Estando en otra semana: «Volver a esta semana». Sin esto no se muestra. */
  onVolver?: () => void;
  /** En la compu (ADR-0032): ocupa todo el ancho de su columna y cada día es
   *  una tecla más alta, con cuántos turnos tiene. Sin esto, la tira de siempre. */
  ancha?: boolean;
  /** El Panel en la compu (ADR-0033): la tira compacta de la tarjeta «Esta
   *  semana». El título de la tarjeta a la izquierda y las flechas con la
   *  semana a la derecha; los días como teclas del campo, el marcado (el
   *  elegido o, sin elegido, hoy) con su aro ámbar. Lleva el título. */
  compu?: { titulo: string; marcado?: string | null };
  /** Mis turnos en la compu (ADR-0033): la semana a todo el ancho de su tarjeta,
   *  las flechas a los costados y los siete días como recuadros iguales (día,
   *  número y cuántos turnos), el elegido (o, sin elegir, hoy) con el borde
   *  ámbar fino. No lleva rótulo ni «Volver»: van en el encabezado de la
   *  pantalla. Sin esto, la tira de siempre. */
  tarjeta?: boolean;
}

/** El círculo del día marcado corre hasta el nuevo cuando se elige otro de la
 *  misma semana (Julieta, 2026-12-27). Al soltarlo, al cambiar de semana o con
 *  «reducir movimiento» no corre. Devuelve la lista de días. */
function useMarcaQueCorre(dias: DiaSemana[], elegido: string | null) {
  const lista = useRef<HTMLOListElement>(null);
  const antes = useRef<{ semana: string; lugar: number } | null>(null);
  const semana = dias[0]?.clave ?? "";
  const lugar = dias.findIndex((d) => (elegido ? d.clave === elegido : d.esHoy));
  useLayoutEffect(() => {
    const previo = antes.current;
    antes.current = lugar < 0 ? null : { semana, lugar };
    if (!elegido || !previo || lugar < 0 || previo.semana !== semana || previo.lugar === lugar) return;
    const [de, a] = [previo.lugar, lugar].map((i) => lista.current?.children[i] as HTMLElement | undefined);
    const marca = a?.querySelector<HTMLElement>(".dia-cielo");
    if (!de || !a || !marca?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Hasta que llega su copia (`::before`), el día sigue como los demás: número blanco sobre el negro. Las
    // dos cosas cambian en el mismo cuadro, así el número se lee siempre.
    const { backgroundColor, color } = getComputedStyle(marca);
    const sinMarcar = { backgroundColor: "transparent", color: "#ffffff" };
    marca.animate([sinMarcar, { ...sinMarcar, offset: 0.55 }, { backgroundColor, color, offset: 0.55 }, { backgroundColor, color }], 360);
    marca.animate(
      { opacity: [1, 1], transform: [`translateX(${de.offsetLeft - a.offsetLeft}px)`, "none"] },
      { duration: 360, easing: "cubic-bezier(0.3, 1.2, 0.5, 1)", pseudoElement: "::before" },
    );
  }, [semana, lugar, elegido]);
  return lista;
}

function nombreDia(d: DiaSemana, n: number): string {
  const turnos = n === 0 ? "" : `, ${n} ${n === 1 ? "turno" : "turnos"}`;
  return `${d.largo} ${d.numero}${d.esHoy ? ", hoy" : ""}${turnos}`;
}

export default function SemanaTira({
  dias,
  turnosPorDia,
  elegido,
  onElegir,
  onSemana,
  esActual,
  hayAntes = false,
  hayDespues = false,
  onVolver,
  ancha = false,
  compu,
  tarjeta = false,
}: SemanaTiraProps) {
  const lista = useMarcaQueCorre(dias, elegido);
  if (tarjeta) {
    const marcado = elegido ?? dias.find((d) => d.esHoy)?.clave ?? null;
    return (
      <div data-testid="semana-tira" className="semana-tarjeta-compu">
        <button
          type="button"
          onClick={() => onSemana(-1)}
          className="boton-compu boton-compu-sec boton-compu-cuadrado relative"
          aria-label={hayAntes ? "Semana anterior, con turnos" : "Semana anterior"}
        >
          <ChevronLeftIcon size={18} />
          {hayAntes && <span aria-hidden data-punto="antes" className="flecha-punto" />}
        </button>
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
        <ol role="list" aria-label="Días de la semana" className="dias-compu">
          {dias.map((d) => {
            const n = turnosPorDia.get(d.clave) ?? 0;
            const es = elegido === d.clave;
            return (
              <li key={d.clave} data-dia={d.clave}>
                <button
                  type="button"
                  aria-pressed={es}
                  aria-label={nombreDia(d, n)}
                  onClick={() => onElegir(es ? null : d.clave)}
                  className="dia-compu"
                  data-marcado={marcado === d.clave ? "" : undefined}
                  data-hoy={d.esHoy ? "" : undefined}
                >
                  <span aria-hidden className="dia-compu-nombre">
                    {d.corto}
                  </span>
                  <span aria-hidden className="dia-compu-numero">
                    {d.numero}
                  </span>
                  <span aria-hidden className="dia-compu-cuenta">
                    {n === 0 ? "Sin turnos" : n === 1 ? "1 turno" : `${n} turnos`}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          onClick={() => onSemana(1)}
          className="boton-compu boton-compu-sec boton-compu-cuadrado relative"
          aria-label={hayDespues ? "Semana siguiente, con turnos" : "Semana siguiente"}
        >
          <ChevronRightIcon size={18} />
          {hayDespues && <span aria-hidden data-punto="despues" className="flecha-punto" />}
        </button>
      </div>
    );
  }
  if (compu) {
    // El día marcado: el que dice quien la usa o, si no, el elegido u hoy.
    const marcado = compu.marcado !== undefined ? compu.marcado : (elegido ?? dias.find((d) => d.esHoy)?.clave ?? null);
    return (
      <div data-testid="semana-tira" className="semana-compu">
        <div className="tarjeta-compu-cabeza">
          <h2 className="tarjeta-compu-titulo">{compu.titulo}</h2>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!esActual && onVolver && (
              <button type="button" onClick={onVolver} className="pastilla-compu pastilla-compu-hondo cursor-pointer">
                Volver a esta semana
              </button>
            )}
            <button
              type="button"
              onClick={() => onSemana(-1)}
              className="flecha-compu relative"
              aria-label={hayAntes ? "Semana anterior, con turnos" : "Semana anterior"}
            >
              <ChevronLeftIcon size={16} />
              {hayAntes && <span aria-hidden data-punto="antes" className="flecha-punto" />}
            </button>
            <p className="pastilla-compu pastilla-compu-hondo" aria-live="polite">
              <span className="sr-only">{esActual ? "Esta semana" : "Semana"} · </span>
              {rotuloSemana(dias)}
            </p>
            <button
              type="button"
              onClick={() => onSemana(1)}
              className="flecha-compu relative"
              aria-label={hayDespues ? "Semana siguiente, con turnos" : "Semana siguiente"}
            >
              <ChevronRightIcon size={16} />
              {hayDespues && <span aria-hidden data-punto="despues" className="flecha-punto" />}
            </button>
          </div>
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
        <ol role="list" aria-label="Días de la semana" className="dias-compu">
          {dias.map((d) => {
            const n = turnosPorDia.get(d.clave) ?? 0;
            const es = elegido === d.clave;
            return (
              <li key={d.clave} data-dia={d.clave}>
                <button
                  type="button"
                  aria-pressed={es}
                  aria-label={nombreDia(d, n)}
                  onClick={() => onElegir(es ? null : d.clave)}
                  className="dia-compu"
                  data-marcado={marcado === d.clave ? "" : undefined}
                  data-hoy={d.esHoy ? "" : undefined}
                >
                  <span aria-hidden className="dia-compu-nombre">
                    {d.corto}
                  </span>
                  <span aria-hidden className="dia-compu-numero">
                    {d.numero}
                  </span>
                  <span aria-hidden className="dia-compu-cuenta">
                    {n === 0 ? "—" : n === 1 ? "1 turno" : `${n} turnos`}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }
  return (
    <div data-testid="semana-tira" className={`semana-tira ${ancha ? "semana-tira-ancha" : "md:max-w-md"}`}>
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onSemana(-1)}
          className="flecha-vidrio relative"
          aria-label={hayAntes ? "Semana anterior, con turnos" : "Semana anterior"}
        >
          <ChevronLeftIcon size={16} />
          {hayAntes && <span aria-hidden data-punto="antes" className="flecha-punto" />}
        </button>
        {/* Las flechas quedan arriba: al aparecer «Volver», no se corren de debajo del dedo. */}
        <div className="flex min-w-0 flex-col items-center gap-1.5 pt-1.5 text-center">
          <p className="text-caption font-bold" aria-live="polite">
            {esActual ? "Esta semana" : "Semana"} · {rotuloSemana(dias)}
          </p>
          {!esActual && onVolver && (
            <button type="button" onClick={onVolver} className="chip-vidrio volver-semana">
              Volver a esta semana
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => onSemana(1)}
          className="flecha-vidrio relative"
          aria-label={hayDespues ? "Semana siguiente, con turnos" : "Semana siguiente"}
        >
          <ChevronRightIcon size={16} />
          {hayDespues && <span aria-hidden data-punto="despues" className="flecha-punto" />}
        </button>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- sin viñetas, Safari le saca el rol de lista */}
      <ol ref={lista} role="list" aria-label="Días de la semana" className="mt-2 grid grid-cols-7 text-center">
        {dias.map((d) => {
          const n = turnosPorDia.get(d.clave) ?? 0;
          const es = elegido === d.clave;
          return (
            <li key={d.clave} data-dia={d.clave} className="flex flex-col items-center">
              <button
                type="button"
                aria-pressed={es}
                aria-label={nombreDia(d, n)}
                onClick={() => onElegir(es ? null : d.clave)}
                className="dia-boton"
              >
                <span aria-hidden className={`dia-nombre ${d.esHoy ? "font-bold" : "font-semibold"}`}>
                  {d.corto}
                </span>
                <span aria-hidden className={`dia-cielo ${es ? "dia-cielo-hoy" : d.esHoy ? "dia-cielo-aro" : ""}`}>
                  {d.numero}
                </span>
                {ancha && (
                  <span aria-hidden className="dia-cuenta">
                    {n === 0 ? "Sin turnos" : n === 1 ? "1 turno" : `${n} turnos`}
                  </span>
                )}
                <span aria-hidden data-con-turno={n > 0 ? "" : undefined} className={`dia-cielo-punto ${n > 0 ? "" : "opacity-0"}`} />
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
