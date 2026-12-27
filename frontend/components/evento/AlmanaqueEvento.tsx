"use client";

import type { ReactNode } from "react";
import { CabezaDelMes, Taco, usePasarHoja } from "@/components/almanaque/Taco";
import { cn } from "@/lib/cn";
import { cuantoFalta, diaCompleto } from "@/lib/cuando";
import { grillaDelMes, mesDe, mesMas } from "@/lib/servicios";
import estilos from "@/components/almanaque/almanaque.module.css";

/** Hasta cuándo se puede elegir: un año para adelante. */
const MESES = 12;

function HojaDeDias({
  mes,
  hoy,
  hasta,
  dia,
  alPasar,
  alElegir,
}: {
  mes: string;
  hoy: string;
  hasta: string;
  dia: string;
  alPasar?: (paso: 1 | -1) => void;
  alElegir?: (dia: string) => void;
}) {
  return (
    <>
      <CabezaDelMes mes={mes} desde={mesDe(hoy)} hasta={hasta} alPasar={alPasar} />
      <div className={estilos.dias}>
        {grillaDelMes(mes).map((celda, i) => {
          const pasado = celda.fecha < hoy;
          const clases = cn(
            estilos.dia,
            estilos.eleccion,
            celda.fuera && estilos.fuera,
            !celda.fuera && pasado && estilos.pasado,
            !celda.fuera && celda.fecha === hoy && estilos.hoy
          );
          const numero = <span className={estilos.n}>{celda.dia}</span>;
          if (celda.fuera || pasado) {
            return (
              <div key={i} className={clases} aria-hidden="true">
                {numero}
              </div>
            );
          }
          return (
            <button
              key={i}
              type="button"
              className={clases}
              aria-pressed={celda.fecha === dia}
              aria-label={`${diaCompleto(celda.fecha)}${celda.fecha === hoy ? ", hoy" : ""}`}
              aria-current={celda.fecha === hoy ? "date" : undefined}
              onClick={() => alElegir?.(celda.fecha)}
            >
              {numero}
            </button>
          );
        })}
      </div>
    </>
  );
}

/**
 * El día del evento, tocándolo en el almanaque: el mismo taco de
 * «Vencimientos», con su hoja que se pasa. Arriba, el total de lo que se arma.
 */
export default function AlmanaqueEvento({
  id,
  hoy,
  dia,
  onElegir,
  total,
}: {
  id: string;
  hoy: string;
  /** «AAAA-MM-DD»; "" si todavía no se eligió. */
  dia: string;
  onElegir: (dia: string) => void;
  /** Los montos de la derecha (`estilos.monto`). */
  total: ReactNode;
}) {
  const hasta = mesMas(mesDe(hoy), MESES);
  // Un día guardado que ya pasó se ve en rojo abajo; el almanaque abre en hoy.
  const taco = usePasarHoja({ inicial: dia > hoy ? mesDe(dia) : mesDe(hoy), desde: mesDe(hoy), hasta });
  const comunes = { hoy, hasta, dia };
  return (
    <div className={cn(estilos.negro, estilos.deEvento)} id={id}>
      <h2 className={estilos.tiza}>Nuevo evento</h2>
      <div aria-live="polite">
        <p className={estilos.rotulo}>
          {dia ? (
            <>
              <b className="inline-block first-letter:uppercase">{diaCompleto(dia)}</b> · {cuantoFalta(dia, hoy).toLowerCase()}
            </>
          ) : (
            "Tocá el día del evento"
          )}
        </p>
        <div className={estilos.montos}>{total}</div>
      </div>
      <Taco taco={taco} etiqueta="Día del evento" molde={(mes) => <HojaDeDias {...comunes} mes={mes} />}>
        {(mes) => (
          <HojaDeDias
            {...comunes}
            mes={mes}
            alPasar={taco.pasar}
            alElegir={(elegido) => {
              // Mientras la hoja está en el aire, los días de abajo son del mes que se va.
              if (!taco.enElAire()) onElegir(elegido);
            }}
          />
        )}
      </Taco>
    </div>
  );
}
