"use client";

import { useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CabezaDelMes, Taco, usePasarHoja } from "@/components/almanaque/Taco";
import { ChevronDownIcon } from "@/components/icons";
import HojitaFecha from "@/components/turno/HojitaFecha";
import { cn } from "@/lib/cn";
import { cuantoFalta, diaCompleto } from "@/lib/cuando";
import { grillaDelMes, mesDe, mesMas } from "@/lib/servicios";
import estilos from "@/components/almanaque/almanaque.module.css";
import propios from "./evento.module.css";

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
              data-fecha={celda.fecha}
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

/** El taco con sus días. Aparte, para que su hoja viva con él. */
function TacoDeDias({ hoy, dia, onElegir }: { hoy: string; dia: string; onElegir: (dia: string) => void }) {
  const hasta = mesMas(mesDe(hoy), MESES);
  // Un día guardado que ya pasó se ve en rojo abajo; el almanaque abre en hoy.
  const taco = usePasarHoja({ inicial: dia > hoy ? mesDe(dia) : mesDe(hoy), desde: mesDe(hoy), hasta });
  const comunes = { hoy, hasta, dia };
  return (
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
  );
}

/**
 * El día del evento, tocándolo en el almanaque: el mismo taco de
 * «Vencimientos», con su hoja que se pasa. Con el día ya elegido se achica a un
 * renglón, que lo vuelve a abrir. Arriba, el total de lo que se arma.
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
  // Sin día (o con uno que ya pasó) no hay nada que achicar.
  const sePuedeAchicar = dia !== "" && dia >= hoy;
  const [pedido, setPedido] = useState(false);
  const abierto = !sePuedeAchicar || pedido;
  // La hoja que se pasa sale del marco: sólo se recorta mientras se achica o agranda.
  const [quieto, setQuieto] = useState(true);
  const renglon = useRef<HTMLButtonElement>(null);
  const sinMovimiento = useReducedMotion();

  function mostrar(abrir: boolean) {
    setQuieto(false);
    setPedido(abrir);
  }

  function elegir(elegido: string) {
    onElegir(elegido);
    mostrar(false);
    // El día que se tocó queda escondido: el foco pasa al renglón que lo dice.
    requestAnimationFrame(() => renglon.current?.focus({ preventScroll: true }));
  }

  const idTaco = `${id}-almanaque`;
  return (
    <div className={cn(estilos.negro, estilos.deEvento, !abierto && propios.achicado)} id={id}>
      <h2 className={estilos.tiza}>Nuevo evento</h2>
      <div aria-live="polite">
        {sePuedeAchicar ? (
          <button
            ref={renglon}
            type="button"
            className={propios.diaElegido}
            aria-expanded={abierto}
            aria-controls={idTaco}
            onClick={(e) => {
              // Safari no enfoca un botón al tocarlo.
              e.currentTarget.focus({ preventScroll: true });
              mostrar(!abierto);
            }}
          >
            <span aria-hidden="true">
              <HojitaFecha dia={dia} />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block break-words first-letter:uppercase">{diaCompleto(dia)}</b>
              <span className={propios.falta}> {cuantoFalta(dia, hoy)}</span>
              <span className="sr-only">. {abierto ? "Cerrar" : "Cambiar el día en"} el almanaque</span>
            </span>
            <ChevronDownIcon size={20} aria-hidden="true" className={propios.flecha} />
          </button>
        ) : (
          <p className={estilos.rotulo}>
            {dia ? (
              <>
                <b className="inline-block first-letter:uppercase">{diaCompleto(dia)}</b> · {cuantoFalta(dia, hoy).toLowerCase()}
              </>
            ) : (
              "Tocá el día del evento"
            )}
          </p>
        )}
        <div className={estilos.montos}>{total}</div>
      </div>
      <motion.div
        id={idTaco}
        data-testid="almanaque-evento"
        inert={!abierto}
        initial={false}
        animate={
          abierto
            ? { height: "auto", opacity: 1, visibility: "visible" }
            : { height: 0, opacity: 0, transitionEnd: { visibility: "hidden" } }
        }
        transition={{ duration: sinMovimiento ? 0 : 0.22, ease: "easeOut" }}
        onAnimationComplete={() => setQuieto(true)}
        style={{ overflow: abierto && quieto ? "visible" : "clip" }}
      >
        {/* `flow-root`: el margen del taco queda adentro de lo que se mide. */}
        <div className="flow-root">
          <TacoDeDias hoy={hoy} dia={dia} onElegir={elegir} />
        </div>
      </motion.div>
    </div>
  );
}
