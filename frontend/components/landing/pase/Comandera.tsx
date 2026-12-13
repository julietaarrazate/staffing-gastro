"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { PEDIDO, PEDIDO_PARTES } from "./datos";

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

/** El pedido con sus tres datos (puesto, horario, pago) subrayados cuando ya se leyó. */
function Pedido({ texto, marcado }: { texto: string; marcado: boolean }) {
  if (!marcado) return <>{texto}</>;
  const trozos: { t: string; dato: boolean }[] = [];
  let resto = texto;
  for (const parte of PEDIDO_PARTES) {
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
 * se mira, no un campo: acá no se escribe. Va sobre fondo oscuro.
 */
export default function Comandera({ activa, alSellar }: { activa: boolean; alSellar?: () => void }) {
  const { letras, fase } = useComanda(activa);

  useEffect(() => {
    if (fase === 3) alSellar?.();
  }, [fase, alSellar]);

  return (
    <div className="pase-comandera w-full max-w-sm text-left">
      <p
        className="ml-auto min-h-[4.2em] w-fit max-w-[19rem] rounded-2xl rounded-br-md bg-white/10 px-4 py-3 text-base leading-snug text-white"
        role="img"
        aria-label={`Ejemplo de pedido: ${PEDIDO}`}
      >
        <span aria-hidden>
          «<Pedido texto={PEDIDO.slice(0, letras)} marcado={fase >= 2} />
          {fase < 2 ? <span className="pase-cursor ml-0.5 inline-block h-[1.05em] w-[0.5em] bg-white align-[-0.18em]" /> : "»"}
        </span>
      </p>

      {/* La comandera y el papel que sale. */}
      <div className="mt-6">
        <div className="relative z-10 h-14 rounded-xl border border-white/10 bg-linear-to-b from-[#2a2a2a] to-[#141414]">
          <span className={cn("absolute right-5 top-4 size-2 rounded-full transition-colors duration-300", fase === 2 ? "bg-pase-tomate" : "bg-white/20")} />
          <span className="absolute bottom-2 left-6 right-6 h-1.5 rounded-full bg-black" />
        </div>
        <div className="relative mx-5 -mt-2 overflow-hidden pb-6">
          <div
            className="pase-papel-sale"
            style={{ translate: fase >= 2 ? "0 0" : "0 -105%" }}
          >
            <div className="pase-papel pase-letra-comanda bg-pase-papel px-6 pb-10 pt-8 text-black">
              <p className="pase-comanda-tope text-xs uppercase tracking-[0.2em] text-black/70">Comanda · Tu bar</p>
              <p className="pase-letra-texto mt-3 text-5xl font-black tracking-tight">Mozo</p>
              <p className="mt-4 text-base font-medium">Hoy, de 21 a 2 h</p>
              <p className="mt-1 text-base font-medium tabular-nums">$70.000</p>
            </div>
          </div>
          <p
            className={cn(
              "pase-sello pase-letra-texto absolute bottom-3 left-1/2 -translate-x-1/2 -rotate-3 whitespace-nowrap bg-pase-boton px-8 py-2 text-2xl font-black italic text-white",
              fase >= 3 ? "scale-100 opacity-100" : "scale-150 opacity-0"
            )}
          >
            ¡Oído!
          </p>
        </div>
      </div>
    </div>
  );
}
