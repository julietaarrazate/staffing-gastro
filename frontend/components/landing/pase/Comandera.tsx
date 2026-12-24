"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { PEDIDO, PEDIDOS, PUESTOS } from "./datos";

/** Si el papel no se pudo bajar (la señal, o una pestaña abierta mientras salía otra versión), queda la comanda de siempre. */
function NoBajo({ alFallar }: { alFallar: () => void }) {
  useEffect(alFallar, [alFallar]);
  return null;
}
const ComandaDePapel = dynamic<ComponentProps<typeof import("./ComandaDePapel").default>>(
  () => import("./ComandaDePapel").then((m) => m.default, () => NoBajo),
  { ssr: false }
);

/** Dónde el papel es de verdad: sólo en la compu (Julieta, 2026-12-24), y si no se pidió menos movimiento. */
const CON_PAPEL = "(min-width: 1024px) and (prefers-reduced-motion: no-preference)";
const mirarPantalla = (avisar: () => void) => {
  const mq = window.matchMedia(CON_PAPEL);
  mq.addEventListener("change", avisar);
  return () => mq.removeEventListener("change", avisar);
};

/** Al cambiar de puesto: cuánto tarda en subir el papel viejo y en salir el nuevo, antes del sello. */
const SUBE = 300;
const BAJA = 850;

/**
 * El pedido que se escribe solo. `fase`: 0 esperando · 1 escribiendo ·
 * 2 imprimiendo · 3 «¡Oído!». Arranca cuando `activa` pasa a verdadero; con
 * «reducir movimiento» aparece ya impresa.
 */
function useComanda(activa: boolean) {
  const [letras, setLetras] = useState(0);
  const [fase, setFase] = useState(0);

  useEffect(() => {
    if (!activa) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLetras(PEDIDO.length);
      setFase(3);
      return;
    }
    setFase(1);
    let n = 0;
    const esperas: ReturnType<typeof setTimeout>[] = [];
    const tecla = setInterval(() => {
      n += 1;
      setLetras(n);
      if (n >= PEDIDO.length) {
        clearInterval(tecla);
        esperas.push(setTimeout(() => setFase(2), 500));
        esperas.push(setTimeout(() => setFase(3), 2600));
      }
    }, 48);
    return () => {
      clearInterval(tecla);
      esperas.forEach(clearTimeout);
    };
  }, [activa]);

  return { letras, fase };
}

/**
 * Con la primera comanda ya sellada, cada vez que el título pasa a otro puesto
 * sube el papel viejo y sale el del puesto nuevo, con su sello. Devuelve qué
 * puesto dice el papel y en qué momento del cambio está.
 */
function useCambioDePuesto(puesto: string, lista: boolean) {
  const [enPapel, setEnPapel] = useState(PUESTOS[0]);
  const [cambia, setCambia] = useState<"sube" | "baja" | undefined>();

  useEffect(() => {
    if (!lista || puesto === enPapel) return;
    setCambia("sube");
    const nuevo = setTimeout(() => {
      setEnPapel(puesto);
      setCambia("baja");
    }, SUBE);
    return () => clearTimeout(nuevo);
  }, [puesto, enPapel, lista]);

  useEffect(() => {
    if (cambia !== "baja") return;
    const sello = setTimeout(() => setCambia(undefined), BAJA);
    return () => clearTimeout(sello);
  }, [cambia, enPapel]);

  return { enPapel, cambia };
}

/** En dos renglones: lo que se busca, y lo que se paga. */
const enRenglones = (dicho: string) => dicho.replace(", pago", ",\npago");

/** El pedido con sus tres datos (puesto, horario, pago) subrayados cuando ya se leyó. */
function Pedido({ texto, partes, marcado }: { texto: string; partes: string[]; marcado: boolean }) {
  if (!marcado) return <>{texto}</>;
  const trozos: { t: string; dato: boolean }[] = [];
  let resto = texto;
  for (const parte of partes) {
    const i = resto.indexOf(parte);
    if (i < 0) continue;
    trozos.push({ t: resto.slice(0, i), dato: false }, { t: parte, dato: true });
    resto = resto.slice(i + parte.length);
  }
  trozos.push({ t: resto, dato: false });
  return (
    <>
      {trozos.map((x, i) =>
        x.dato ? (
          <span key={i} className="font-semibold underline decoration-pase-tomate decoration-2 underline-offset-4">
            {x.t}
          </span>
        ) : (
          x.t
        )
      )}
    </>
  );
}

/**
 * La pieza propia de Oído: el pedido, dicho como en el salón, se escribe
 * solo; la comandera lo imprime y cae el sello «¡Oído!». Es un ejemplo que
 * se mira, no un campo: acá no se escribe. Va sobre fondo oscuro. El pedido y
 * el papel tienen el mismo ancho y el mismo margen adentro: lo que se dice
 * es lo que sale impreso.
 *
 * `puesto` es el que dice el título de al lado: después del primer sello, la
 * comanda lo acompaña (Julieta, 2026-12-22). Quien usa lector de pantalla
 * escucha sólo el primer pedido.
 *
 * En la compu el papel es de papel (`ComandaDePapel`): cuando el título pasa a
 * otro puesto se hace un bollo y se cae. Tarda más que uno que sube y baja, así
 * que se avisa (`alUsarPapel`) y el título le da ese tiempo. En una tablet, sin
 * placa de video o con «reducir movimiento», es el de siempre.
 */
export default function Comandera({
  activa,
  puesto = PUESTOS[0],
  alSellar,
  alUsarPapel,
}: {
  activa: boolean;
  puesto?: string;
  alSellar?: () => void;
  alUsarPapel?: (si: boolean) => void;
}) {
  const { letras, fase } = useComanda(activa);
  const lugar = useRef<HTMLDivElement>(null);
  const entra = useSyncExternalStore(mirarPantalla, () => window.matchMedia(CON_PAPEL).matches, () => false);
  const [noPuede, setNoPuede] = useState(false);
  const [imprime, setImprime] = useState(false);
  const alFallar = useCallback(() => setNoPuede(true), []);
  const dePapel = entra && !noPuede;
  const { enPapel, cambia } = useCambioDePuesto(puesto, fase >= 3);
  const pedido = PEDIDOS[fase >= 3 ? puesto : enPapel];
  const papel = PEDIDOS[enPapel];
  /** El primer pedido se escribe letra por letra; los que siguen aparecen enteros. */
  const deOtroPuesto = fase >= 3 && (puesto !== PUESTOS[0] || enPapel !== PUESTOS[0]);

  useEffect(() => {
    if (fase === 3) alSellar?.();
  }, [fase, alSellar]);
  useEffect(() => alUsarPapel?.(dePapel), [dePapel, alUsarPapel]);

  return (
    <div className="pase-comandera relative w-full max-w-sm text-left">
      <p
        className="mx-5 min-h-[4.2em] whitespace-pre-line rounded-2xl rounded-br-md bg-white/10 py-3 pl-6 pr-2 text-base leading-snug text-white"
        role="img"
        aria-label={`Ejemplo de pedido: ${PEDIDO}`}
      >
        <span key={pedido.puesto} aria-hidden className={deOtroPuesto ? "pase-pedido-nuevo" : undefined}>
          «<Pedido texto={enRenglones(fase >= 3 ? pedido.dicho : PEDIDO).slice(0, fase >= 3 ? undefined : letras)} partes={pedido.partes} marcado={fase >= 2} />
          {fase < 2 ? <span className="pase-cursor ml-0.5 inline-block h-[1.05em] w-[0.5em] bg-white align-[-0.18em]" /> : "»"}
        </span>
      </p>

      {/* La comandera y el papel que sale. */}
      <div className="mt-6">
        <div className="relative z-10 h-14 rounded-xl border border-white/10 bg-linear-to-b from-[#2a2a2a] to-[#141414]">
          <span className={cn("absolute right-5 top-4 size-2 rounded-full transition-colors duration-300", (dePapel ? imprime : fase === 2 || cambia) ? "bg-pase-tomate" : "bg-white/20")} />
          <span className="absolute bottom-2 left-6 right-6 h-1.5 rounded-full bg-black" />
        </div>
        <div ref={lugar} data-de-papel={dePapel ? "" : undefined} className="pase-comanda-lugar relative mx-5 -mt-2 overflow-hidden pb-6">
          <div
            className="pase-papel-sale"
            data-cambia={cambia}
            style={{ translate: fase >= 2 && cambia !== "sube" ? "0 0" : "0 -105%" }}
          >
            <div className="pase-papel pase-letra-comanda bg-pase-papel px-6 pb-10 pt-8 text-black">
              <p className="pase-comanda-tope text-xs uppercase tracking-[0.2em] text-black/70">Comanda · Tu bar</p>
              <p className="pase-letra-texto mt-3 text-5xl font-black tracking-tight">{papel.puesto}</p>
              <p className="mt-4 text-base font-medium">{papel.cuando}</p>
              <p className="mt-1 text-base font-medium tabular-nums">{papel.pago}</p>
            </div>
          </div>
          <p
            className={cn(
              "pase-sello pase-letra-texto absolute bottom-3 left-1/2 -translate-x-1/2 -rotate-3 whitespace-nowrap bg-pase-boton px-8 py-2 text-2xl font-black italic text-white",
              fase >= 3 && !cambia ? "scale-100 opacity-100" : "scale-150 opacity-0"
            )}
          >
            ¡Oído!
          </p>
        </div>
        {dePapel && <ComandaDePapel lugar={lugar} puesto={fase >= 2 ? puesto : null} sellada={fase >= 3} alImprimir={setImprime} alFallar={alFallar} />}
      </div>
    </div>
  );
}
