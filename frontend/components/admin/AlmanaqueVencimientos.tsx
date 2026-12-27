"use client";

// El almanaque de vencimientos de «Servicios»: un taco de hojas blancas con
// anillas sobre negro, con las fichas de cada servicio en el día en que
// vence, y abajo los próximos. Es el modelo que aprobó Julieta (2026-12-26)
// pasado a la app; los estilos van al lado, en el `.module.css`.
//
// React arma los datos y la estructura. La hoja que se pasa NO es de React:
// son tiras copiadas del mes (`cloneNode`) que un guion mueve a mano cuadro
// por cuadro, igual que en el modelo. Qué día vence cada cosa lo manda el
// backend (`fechas`); acá no se calcula ninguna repetición.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button, EmptyState } from "@/components/ui";
import { CalendarIcon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { CabezaDelMes, Taco, usePasarHoja } from "@/components/almanaque/Taco";
import { useEscapeLayer } from "@/lib/use-escape-layer";
import {
  cadaCuanto,
  cuandoVence,
  diaCorto,
  diaLargo,
  enCentavos,
  grillaDelMes,
  mesDe,
  nombreDelDia,
  nombreDelMes,
  proximosPorMes,
  resumenDelMes,
  textoImporte,
  textoTotales,
  totalesPorMoneda,
  vencimientosDelMes,
  type ResumenDelMes,
  type Vencimiento,
} from "@/lib/servicios";
import { DibujoDeServicio, marcaDe } from "./iconos-servicios";
import estilos from "@/components/almanaque/almanaque.module.css";

/** Nombre del servicio → su clave del catálogo, para saber qué ícono lleva. */
export type ClavesDeServicios = Record<string, string>;

const importeDe = (v: Vencimiento) => {
  const centavos = enCentavos(v.importe);
  return centavos === null ? null : textoImporte(centavos, v.moneda);
};

/** El ícono de un servicio. El tamaño lo pone quien la usa. */
export function Ficha({ servicio, claves, z, className }: { servicio: string; claves: ClavesDeServicios; z?: number; className?: string }) {
  const marca = marcaDe(claves[servicio]);
  return (
    <span
      aria-hidden="true"
      className={cn(estilos.ficha, marca.arriba === "#ffffff" && estilos.clara, className)}
      style={{ "--a1": marca.arriba, "--a2": marca.abajo, color: marca.tinta, zIndex: z } as CSSProperties}
    >
      <DibujoDeServicio marca={marca} nombre={servicio} />
    </span>
  );
}

function Tilde({ className }: { className?: string }) {
  return (
    <svg className={className} data-tilde="" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/**
 * La hoja de un mes: la cabecera con las flechas, los días de la semana y la
 * grilla. Se dibuja dos veces: la de verdad y, mientras se pasa de mes, el
 * molde quieto del que se copian las tiras (sin `alPasar` ni `alTocarDia`).
 */
function HojaDelMes({
  mes,
  hoy,
  desde,
  hasta,
  vencimientos,
  claves,
  elegido = null,
  deAbajo = false,
  alPasar,
  alTocarDia,
  children,
}: {
  mes: string;
  hoy: string;
  desde: string;
  hasta: string;
  vencimientos: Vencimiento[];
  claves: ClavesDeServicios;
  elegido?: string | null;
  deAbajo?: boolean;
  alPasar?: (paso: 1 | -1) => void;
  alTocarDia?: (fecha: string, boton: HTMLElement) => void;
  children?: ReactNode;
}) {
  const porDia = vencimientosDelMes(vencimientos, mes);
  return (
    <>
      <CabezaDelMes mes={mes} desde={mesDe(desde)} hasta={mesDe(hasta)} alPasar={alPasar} />
      <div className={estilos.dias}>
        {grillaDelMes(mes).map((celda, i) => {
          const delDia = celda.fuera ? [] : (porDia[celda.fecha] ?? []);
          const pasado = !celda.fuera && celda.fecha < hoy;
          // Lo que no se repite y ya pasó no se da por pagado (la app no sabe
          // si se pagó): su día no va apagado ni con tilde.
          const vencido = pasado && delDia.some((v) => v.repite === "no");
          const esHoy = !celda.fuera && celda.fecha === hoy;
          const abierto = elegido === celda.fecha;
          const clases = cn(
            estilos.dia,
            celda.fuera && estilos.fuera,
            pasado && estilos.pasado,
            esHoy && estilos.hoy,
            pasado && delDia.length > 0 && !vencido && estilos.pagado,
            abierto && estilos.elegido,
            abierto && deAbajo && estilos.deAbajo
          );
          if (delDia.length === 0) {
            return (
              // Los días de otro mes sólo completan la semana: no se leen.
              <div key={i} className={clases} aria-hidden={celda.fuera || undefined} aria-current={esHoy ? "date" : undefined}>
                <span className={estilos.n}>{celda.dia}</span>
                {esHoy && <span className="sr-only"> (hoy)</span>}
              </div>
            );
          }
          return (
            <button
              key={i}
              type="button"
              className={clases}
              data-fecha={celda.fecha}
              aria-label={`${nombreDelDia(celda.fecha, delDia.length)}${esHoy ? ", hoy" : vencido ? ", ya venció" : pasado ? ", ya pasó" : ""}`}
              aria-expanded={abierto}
              aria-current={esHoy ? "date" : undefined}
              onClick={(e) => alTocarDia?.(celda.fecha, e.currentTarget)}
            >
              <span className={estilos.n}>{celda.dia}</span>
              <span className={estilos.pila}>
                {delDia.slice(0, 2).map((v, j) => (
                  <Ficha key={v.id} servicio={v.servicio} claves={claves} z={3 - j} />
                ))}
                <span className={estilos.num}>{celda.dia}</span>
                {pasado && !vencido && <Tilde className={estilos.tilde} />}
              </span>
            </button>
          );
        })}
        {children}
      </div>
    </>
  );
}

/** Lo que dice arriba del taco: cuántos vencimientos tiene el mes que se ve. */
function Rotulo({ mes, resumen }: { mes: string; resumen: ResumenDelMes }) {
  const { cuando, cuantos, sinImporte, totales } = resumen;
  const nombre = nombreDelMes(mes);
  if (cuantos === 0) {
    const verbo = cuando === "pasado" ? "no tuviste" : cuando === "este" ? "no te queda" : "no tenés";
    return (
      <p className={estilos.rotulo}>
        En {nombre} {verbo} <b>ningún vencimiento</b>
      </p>
    );
  }
  const verbo = cuando === "pasado" ? "tuviste" : cuando === "este" ? (cuantos === 1 ? "te queda" : "te quedan") : "tenés";
  return (
    <p className={estilos.rotulo}>
      En {nombre} {verbo} <b>{cuantos === 1 ? "1 vencimiento" : `${cuantos} vencimientos`}</b>
      {totales.length > 0 && sinImporte > 0 && ` (${sinImporte} sin importe)`}
      {/* En el celular el total está arriba, al lado del título: el «por» no va. */}
      {totales.length > 0 && <span className={estilos.por}> por</span>}
    </p>
  );
}

/** El total del mes, **un número por moneda**: pesos y dólares nunca se suman. */
function Montos({ resumen }: { resumen: ResumenDelMes }) {
  const { cuantos, totales } = resumen;
  return (
    <div className={cn(estilos.montos, totales.length > 1 && estilos.dos)}>
      {totales.map((total) => (
        <div key={total.moneda} className={estilos.monto} data-moneda={total.moneda}>
          <b>{textoImporte(total.centavos, total.moneda)}</b>
          <span>{total.moneda === "USD" ? "en dólares" : "en pesos"}</span>
        </div>
      ))}
      {totales.length === 0 && (
        <div className={estilos.monto}>
          <b>{cuantos === 0 ? "Nada" : "Sin importe"}</b>
          <span>{cuantos === 0 ? "para pagar" : cuantos === 1 ? "es un recordatorio" : "son recordatorios"}</span>
        </div>
      )}
    </div>
  );
}

type Tarjeta = { fecha: string; abajo: boolean; ox: number; top: number | null; bottom: number | null };

/**
 * El bloque negro: cuánto hay que pagar en el mes que se ve y el taco del
 * almanaque. Tocar un día con fichas despliega su tarjeta; tocar un renglón
 * abre ese vencimiento para editarlo (`alEditar`).
 */
export default function AlmanaqueVencimientos({
  hoy,
  desde,
  hasta,
  vencimientos,
  claves,
  alEditar,
}: {
  /** El día de hoy en Argentina, como lo manda el backend (no el reloj del navegador). */
  hoy: string;
  /** El almanaque se mueve sólo entre estos dos días. */
  desde: string;
  hasta: string;
  vencimientos: Vencimiento[];
  claves: ClavesDeServicios;
  alEditar: (vencimiento: Vencimiento) => void;
}) {
  // El día desplegado. `tarjeta` guarda el último, para que no se vacíe mientras se cierra.
  const [abierto, setAbierto] = useState<string | null>(null);
  const [tarjeta, setTarjeta] = useState<Tarjeta | null>(null);
  const [entra, setEntra] = useState(false);

  const tarjetaRef = useRef<HTMLDivElement>(null);

  const taco = usePasarHoja({ inicial: mesDe(hoy), desde: mesDe(desde), hasta: mesDe(hasta), alDespegar: () => cerrar() });
  const { mesDelRotulo, cambiando, mesRef } = taco;

  function cerrar() {
    if (abierto === null) return;
    // Si el foco estaba adentro de la tarjeta, vuelve al día que la abrió.
    if (tarjetaRef.current?.contains(document.activeElement)) {
      mesRef.current?.querySelector<HTMLElement>(`[data-fecha="${abierto}"]`)?.focus({ preventScroll: true });
    }
    setAbierto(null);
    setEntra(false);
  }

  function tocarDia(fecha: string, boton: HTMLElement) {
    // Mientras la hoja está en el aire, los días de abajo son del mes que se
    // va: una tarjeta abierta ahí quedaría colgada sobre el mes nuevo.
    if (taco.enElAire()) return;
    if (abierto === fecha) {
      cerrar();
      return;
    }
    const dias = boton.parentElement;
    if (!dias) return;
    // En las dos primeras filas la tarjeta sale para abajo; en las demás, para arriba.
    const abajo = boton.offsetTop < boton.offsetHeight * 2;
    setTarjeta({
      fecha,
      abajo,
      ox: boton.offsetLeft + boton.offsetWidth / 2,
      top: abajo ? boton.offsetTop + boton.offsetHeight + 3 : null,
      bottom: abajo ? null : dias.offsetHeight - boton.offsetTop + 3,
    });
    setAbierto(fecha);
    setEntra(false);
  }

  // La tarjeta entra desde el día: primero queda cerrada en su lugar nuevo y
  // recién después se abre, para que la transición salga de ahí.
  useLayoutEffect(() => {
    if (abierto === null) return;
    void tarjetaRef.current?.offsetWidth;
    setEntra(true);
    tarjetaRef.current?.focus({ preventScroll: true });
  }, [abierto]);

  // Se cierra con Escape (sólo si no hay un diálogo encima) y tocando afuera.
  useEscapeLayer(abierto !== null, cerrar, 31);
  useEffect(() => {
    if (abierto === null) return;
    const alTocar = (e: MouseEvent) => {
      const donde = e.target instanceof Element ? e.target : null;
      if (donde?.closest(`[data-fecha], .${estilos.desplegado}`)) return;
      setAbierto(null);
      setEntra(false);
    };
    document.addEventListener("click", alTocar);
    return () => document.removeEventListener("click", alTocar);
  }, [abierto]);

  const resumen = resumenDelMes(vencimientos, mesDelRotulo, hoy);
  // Lo que no se repite y ya venció no entra en «te quedan»: se dice aparte,
  // para que «Nada para pagar» no tape algo que sigue sin resolver.
  const vencidos = vencimientos.filter((v) => v.repite === "no" && v.proximo < hoy).length;
  const delDia = tarjeta ? (vencimientosDelMes(vencimientos, mesDe(tarjeta.fecha))[tarjeta.fecha] ?? []) : [];
  const yaPaso = tarjeta !== null && tarjeta.fecha < hoy;
  const comunes = { hoy, desde, hasta, vencimientos, claves };

  return (
    <div className={cn(estilos.negro, abierto !== null && estilos.conAbierto, cambiando && estilos.cambiando)}>
      <div className={estilos.veloPantalla} aria-hidden="true" />
      <h2 className={estilos.tiza}>Vencimientos</h2>
      <div aria-live="polite">
        <Rotulo mes={mesDelRotulo} resumen={resumen} />
        <Montos resumen={resumen} />
        {resumen.cuando === "este" && vencidos > 0 && (
          <p className={cn(estilos.rotulo, estilos.vencidos)}>
            Además hay <b>{vencidos === 1 ? "1 que ya venció" : `${vencidos} que ya vencieron`}</b>: {vencidos === 1 ? "está" : "están"} abajo, en «Próximos».
          </p>
        )}
      </div>

      <Taco taco={taco} etiqueta="Almanaque de vencimientos" molde={(mes) => <HojaDelMes {...comunes} mes={mes} />}>
        {(mes) => (
          <HojaDelMes {...comunes} mes={mes} elegido={abierto} deAbajo={tarjeta?.abajo} alPasar={taco.pasar} alTocarDia={tocarDia}>
            <div
              ref={tarjetaRef}
              role="dialog"
              aria-label={tarjeta ? diaLargo(tarjeta.fecha) : undefined}
              aria-hidden={abierto === null || undefined}
              inert={abierto === null}
              tabIndex={-1}
              className={cn(estilos.desplegado, tarjeta?.abajo && estilos.abajo, entra && estilos.abierto)}
              style={
                tarjeta
                  ? ({
                      "--ox": `${tarjeta.ox}px`,
                      top: tarjeta.top === null ? "auto" : `${tarjeta.top}px`,
                      bottom: tarjeta.bottom === null ? "auto" : `${tarjeta.bottom}px`,
                    } as CSSProperties)
                  : undefined
              }
            >
              {tarjeta && (
                <>
                  <div className={estilos.despCabeza}>
                    <span>{diaLargo(tarjeta.fecha)}</span>
                    <span>{textoTotales(totalesPorMoneda(delDia))}</span>
                  </div>
                  {delDia.map((v, i) => (
                    <button
                      key={v.id}
                      type="button"
                      className={cn(estilos.renglon, yaPaso && v.repite !== "no" && estilos.yaPaso)}
                      style={{ "--i": i } as CSSProperties}
                      onClick={() => {
                        cerrar();
                        alEditar(v);
                      }}
                    >
                      <Ficha servicio={v.servicio} claves={claves} />
                      <span className={estilos.que}>
                        <b>
                          <span className="sr-only">Editar: </span>
                          {v.servicio}
                        </b>
                        <span className={estilos.linea}>
                          {[v.concepto, cadaCuanto(v.repite)].filter(Boolean).join(" · ")}
                          {yaPaso &&
                            (v.repite === "no" ? (
                              " · ya venció"
                            ) : (
                              <>
                                {" · "}
                                <Tilde />
                                ya pasó
                              </>
                            ))}
                        </span>
                      </span>
                      {importeDe(v) && <span className={estilos.precio}>{importeDe(v)}</span>}
                    </button>
                  ))}
                </>
              )}
            </div>
          </HojaDelMes>
        )}
      </Taco>
    </div>
  );
}

/**
 * «Próximos»: cada vencimiento en su próxima fecha, agrupados por mes, y la
 * acción de la pantalla. Tocar un renglón abre ese vencimiento para editarlo.
 */
export function ProximosVencimientos({
  hoy,
  vencimientos,
  claves,
  alEditar,
  alCargar,
}: {
  hoy: string;
  vencimientos: Vencimiento[];
  claves: ClavesDeServicios;
  alEditar: (vencimiento: Vencimiento) => void;
  alCargar: () => void;
}) {
  return (
    <div className={estilos.proximos}>
      <div className={estilos.proximosCabeza}>
        <h2>Próximos</h2>
        {vencimientos.length > 0 && <p>Llega un mail 30 y 7 días antes de cada fecha; de lo mensual, sólo 7 días antes.</p>}
      </div>
      {vencimientos.length === 0 && (
        <EmptyState
          icon={<CalendarIcon size={22} />}
          title="Todavía no hay vencimientos"
          queHacer="Cargá el dominio, una renovación anual o lo que se paga todos los meses. Llega un mail 30 y 7 días antes."
        />
      )}
      {proximosPorMes(vencimientos, hoy).map((grupo) => (
        <section key={grupo.mes} aria-label={grupo.titulo}>
          <h3 className={estilos.grupo}>{grupo.titulo}</h3>
          <ul>
            {grupo.vencimientos.map((v) => {
              // Lo que no se repite y ya pasó sigue en la lista hasta que se borra, y
              // sigue llamando la atención («Venció hace 3 días», semáforo en rojo):
              // la app no sabe si se pagó, así que no lo da por hecho con un tilde.
              return (
                <li key={v.id}>
                  <button type="button" className={estilos.proximo} onClick={() => alEditar(v)}>
                    <Ficha servicio={v.servicio} claves={claves} />
                    <span className={estilos.que}>
                      <b>
                        <span className="sr-only">Editar: </span>
                        {v.servicio}
                      </b>
                      <span className={estilos.linea}>{[v.concepto, cadaCuanto(v.repite)].filter(Boolean).join(" · ")}</span>
                      <span className={cn(estilos.linea, estilos.fecha)}>
                        {/* En el teléfono se ve la corta; la larga queda para quien no la ve. */}
                        <span className={estilos.larga}>{diaLargo(v.proximo)}</span>
                        <span className={estilos.corta} aria-hidden="true">
                          {diaCorto(v.proximo)}
                        </span>
                        {/* El apuro va con palabras: el fondo oscuro sólo lo subraya. */}
                        <span className={cn(estilos.cuando, v.semaforo !== "rojo" && estilos.lejos)} data-semaforo={v.semaforo}>
                          {cuandoVence(v.dias)}
                        </span>
                      </span>
                      {v.nota && <span className={estilos.linea}>{v.nota}</span>}
                    </span>
                    {importeDe(v) && <span className={estilos.precio}>{importeDe(v)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <Button fullWidth className={estilos.accion} onClick={alCargar}>
        Cargar un vencimiento
      </Button>
    </div>
  );
}
