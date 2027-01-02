"use client";

import { useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CabezaDelMes, Taco, usePasarHoja } from "@/components/almanaque/Taco";
import { ChevronDownIcon } from "@/components/icons";
import HojitaFecha from "@/components/turno/HojitaFecha";
import { cn } from "@/lib/cn";
import { cuantoFalta, diaCompleto } from "@/lib/cuando";
import { SECTOR_LABELS, type Sector } from "@/lib/sector-del-puesto";
import { grillaDelMes, mesDe, mesMas } from "@/lib/servicios";
import estilos from "@/components/almanaque/almanaque.module.css";
import propios from "./evento.module.css";

/** Días que ya tienen un pedido y de qué sectores («AAAA-MM-DD»). */
type Marcas = Record<string, readonly Sector[]>;

/** Hasta cuándo se puede elegir: un año para adelante. */
const MESES = 12;

function HojaDeDias({
  mes,
  hoy,
  hasta,
  dia,
  alPasar,
  alElegir,
  marcas,
}: {
  mes: string;
  hoy: string;
  hasta: string;
  dia: string;
  alPasar?: (paso: 1 | -1) => void;
  alElegir?: (dia: string) => void;
  marcas?: Marcas;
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
          const sectores = marcas?.[celda.fecha];
          const pedidos = sectores?.map((sector) => SECTOR_LABELS[sector]).join(", ");
          return (
            <button
              key={i}
              type="button"
              className={cn(clases, sectores && propios.marcado)}
              data-fecha={celda.fecha}
              data-sector={sectores?.[0]}
              aria-pressed={celda.fecha === dia}
              aria-label={`${diaCompleto(celda.fecha)}${celda.fecha === hoy ? ", hoy" : ""}${pedidos ? `, ya pediste: ${pedidos}` : ""}`}
              aria-current={celda.fecha === hoy ? "date" : undefined}
              onClick={() => alElegir?.(celda.fecha)}
            >
              {numero}
              {sectores && (
                <span className={propios.puntos} aria-hidden="true">
                  {sectores.map((sector) => (
                    <i key={sector} data-sector={sector} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** El taco con sus días. Aparte, para que su hoja viva con él. */
function TacoDeDias({
  hoy,
  dia,
  onElegir,
  etiqueta,
  marcas,
}: {
  hoy: string;
  dia: string;
  onElegir: (dia: string) => void;
  etiqueta: string;
  marcas?: Marcas;
}) {
  const hasta = mesMas(mesDe(hoy), MESES);
  // Un día guardado que ya pasó se ve en rojo abajo; el almanaque abre en hoy.
  const taco = usePasarHoja({ inicial: dia > hoy ? mesDe(dia) : mesDe(hoy), desde: mesDe(hoy), hasta });
  const comunes = { hoy, hasta, dia, marcas };
  return (
    <Taco taco={taco} etiqueta={etiqueta} molde={(mes) => <HojaDeDias {...comunes} mes={mes} />}>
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

/** Qué color es cada sector, sólo con los que están marcados. */
function Leyenda({ marcas }: { marcas: Marcas }) {
  const hay = new Set(Object.values(marcas).flat());
  return (
    <p className={propios.leyenda} data-testid="leyenda-del-almanaque">
      {(Object.keys(SECTOR_LABELS) as Sector[])
        .filter((sector) => hay.has(sector))
        .map((sector) => (
          <span key={sector}>
            <i data-sector={sector} aria-hidden="true" />
            {SECTOR_LABELS[sector]}
          </span>
        ))}
      <b>Lo que ya pediste</b>
    </p>
  );
}

/**
 * El día del evento (o del turno), tocándolo en el almanaque: el mismo taco de
 * «Vencimientos», con su hoja que se pasa. Con el día ya elegido se achica a un
 * renglón, que lo vuelve a abrir. Arriba, el total de lo que se arma.
 */
export default function AlmanaqueEvento({
  id,
  hoy,
  dia,
  onElegir,
  total,
  titulo = "Nuevo evento",
  pregunta = "Tocá el día del evento",
  etiqueta = "Día del evento",
  testId = "almanaque-evento",
  atajos,
  marcas,
}: {
  id: string;
  hoy: string;
  /** «AAAA-MM-DD»; "" si todavía no se eligió. */
  dia: string;
  onElegir: (dia: string) => void;
  /** Los montos de la derecha (`estilos.monto`). */
  total: ReactNode;
  titulo?: string;
  /** Lo que se pregunta mientras no hay día. */
  pregunta?: string;
  /** El nombre del almanaque para el lector de pantalla. */
  etiqueta?: string;
  testId?: string;
  /** Botones de un toque al lado de la pregunta («Hoy», «Mañana»). */
  atajos?: { texto: string; dia: string }[];
  /** Los días que ya tienen un pedido, con el color de su sector. */
  marcas?: Marcas;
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
      <h2 className={estilos.tiza}>{titulo}</h2>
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
          <div className={cn(atajos && propios.pregunta)}>
            <p className={estilos.rotulo}>
              {dia ? (
                <>
                  <b className="inline-block first-letter:uppercase">{diaCompleto(dia)}</b> · {cuantoFalta(dia, hoy).toLowerCase()}
                </>
              ) : (
                pregunta
              )}
            </p>
            {atajos && (
              <span className={propios.atajos}>
                {atajos.map((atajo) => (
                  <button key={atajo.texto} type="button" onClick={() => elegir(atajo.dia)}>
                    {atajo.texto}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}
        <div className={estilos.montos}>{total}</div>
      </div>
      <motion.div
        id={idTaco}
        data-testid={testId}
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
          <TacoDeDias hoy={hoy} dia={dia} onElegir={elegir} etiqueta={etiqueta} marcas={marcas} />
          {marcas && Object.keys(marcas).length > 0 && <Leyenda marcas={marcas} />}
        </div>
      </motion.div>
    </div>
  );
}
