"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type FocusEvent, type Ref } from "react";
import { cn } from "@/lib/cn";
import { CAMBIO_DE_ZONA } from "./barra";
import { CERCA, LIBRES } from "./datos";
import { elegirLado, useLado, type Lado } from "./estadoLado";
import { Pin } from "./Isotipo";
import { useEnVista } from "./useEnVista";

/** Los tres pasos de cada lado. */
const PASOS: Record<Lado, [string, string][]> = {
  local: [
    ["Pedís", "Escribís qué te falta, como lo dirías. Lo ve la gente que está cerca."],
    ["Elegís", "Se postulan. Mirás su puntaje y sus turnos, y elegís vos."],
    ["Llega", "Avisa cuando sale y ves cuánto le falta."],
  ],
  trabajo: [
    ["Mirás", "Los turnos que publican los bares de tu zona, con horario y pago."],
    ["Elegís", "Te postulás al que te sirve y el bar te confirma."],
    ["Vas", "Avisás que salís. El bar te paga directo y sin comisión."],
  ],
};
const LADOS: [Lado, string][] = [
  ["local", "Necesito personal"],
  ["trabajo", "Quiero trabajar"],
];
/** La historia que se cuenta sola, en milisegundos: cuándo se postulan, cuándo se elige y cuándo sale. */
const RELATO = { pasoDos: 2650, elige: 4850, sale: 6050 };
/** Desde que alguien toca una cara o un turno hasta que sale, lo que espera antes del primer paso y lo que tarda cada cuadra. */
const TRAS_TOCAR = 900;
const ANTES_DE_SALIR = 650;
const POR_CUADRA = 1150;

const cuadras = (n: number) => (n === 1 ? "cuadra" : "cuadras");
const tramo = (desde: number, hasta: number, x: number) => Math.max(0, Math.min(1, (x - desde) / (hasta - desde)));
const suave = (x: number) => x * x * (3 - 2 * x);

type Estado = { paso: 0 | 1 | 2; va: number | null; quedan: number; llego: boolean; mando: boolean };
/** `mando`: alguien tocó algo. Recién ahí se le cuenta al lector de pantalla lo que va pasando. */
const DE_CERO: Estado = { paso: 0, va: null, quedan: 0, llego: false, mando: false };

/** Cuadro por cuadro sólo se mueve la fracción del camino ya caminada; dónde queda cada cosa lo resuelve `globals.css`. */
function ponerCamino(caja: HTMLElement | null, t: number) {
  if (!caja) return;
  caja.style.setProperty("--t", t.toFixed(4));
  caja.style.setProperty("--sube", tramo(0, 0.2, t).toFixed(4));
  caja.style.setProperty("--arrima", suave(tramo(0.86, 1, t)).toFixed(4));
}

export type Manejo = {
  /** Elige a esa persona, como si la hubieran tocado acá. Si todavía no se abrió, arranca con ella. */
  tocar: (cual: number) => void;
};

/**
 * Cómo funciona Oído, contado con un número (Julieta, 2026-12-23): «1 mozo te falta hoy», «3 ya dijeron que pueden»,
 * «4 cuadras y llega Lucía» y «¡Oído!». Debajo, una calle de cinco cuadras con tu bar en una punta. Se cuenta solo; al
 * tocar una cara, un turno o un paso, manda quien toca.
 *
 * Los dos botones de arriba cambian de lado: en blanco, quien necesita personal; en negro, quien quiere trabajar y es el
 * que camina. Las tarjetas que siguen (`DosLados`) arrancan por el lado elegido.
 *
 * No es un mapa a propósito: la app no sabe por qué calles viene la persona, sólo cuánto le falta.
 *
 * Es el final de la escena de `Problema`: la tarjeta de Martín crece hasta ser esta pantalla y las tres caras vuelan del
 * mosaico a su esquina. Eso lo mueve el scroll. Si la escena no queda fija (`fija`), va debajo, en su propio bloque.
 */
export default function Cuadras({
  fija,
  abierta,
  tapa,
  lugares,
  alEnfocar,
  ref: manejo,
}: {
  fija: boolean;
  /** La escena ya terminó de abrirse. */
  abierta: boolean;
  /** Ya está debajo del encabezado, que toma su color. */
  tapa: boolean;
  /** Dónde está cada cara en el mosaico, para que salga justo de ahí. */
  lugares: CSSProperties[];
  /** Con el teclado se puede llegar antes de que se abra. */
  alEnfocar: (ev: FocusEvent) => void;
  ref?: Ref<Manejo>;
}) {
  const lado = useLado();
  const local = lado === "local";
  const { ref: caja, enVista } = useEnVista<HTMLElement>(0, "0px 0px -50% 0px");
  const [estado, setEstado] = useState(DE_CERO);
  const { paso, va, quedan, llego, mando } = estado;
  const relojes = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cuadro = useRef(0);
  const estuvo = useRef(false);
  /** A quién tocaron en el mosaico, antes de que esto se abra. */
  const pedida = useRef<number | null>(null);
  const activa = fija ? abierta : enVista;

  const frenar = useCallback(() => {
    relojes.current.forEach(clearTimeout);
    relojes.current = [];
    cancelAnimationFrame(cuadro.current);
  }, []);
  const tras = (ms: number, f: () => void) => relojes.current.push(setTimeout(f, ms));

  const caminar = useCallback(
    (cual: number) => {
      const faltan = (lado === "local" ? LIBRES : CERCA)[cual].cuadras;
      const poner = (t: number) => {
        ponerCamino(caja.current, t);
        return Math.max(1, Math.ceil(faltan * (1 - t) - 1e-6));
      };
      // Sin movimiento, a mitad de camino: se entiende igual.
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const quedan = poner(0.5);
        setEstado((v) => ({ ...v, paso: 2, va: cual, quedan, llego: false }));
        return;
      }
      const sale = performance.now() + ANTES_DE_SALIR;
      let antes = poner(0);
      setEstado((v) => ({ ...v, paso: 2, va: cual, quedan: antes, llego: false }));
      const andar = (ahora: number) => {
        const t = tramo(0, faltan * POR_CUADRA, ahora - sale);
        const quedan = poner(t);
        if (t === 1) return setEstado((v) => ({ ...v, llego: true }));
        if (quedan !== antes) setEstado((v) => ({ ...v, quedan }));
        antes = quedan;
        cuadro.current = requestAnimationFrame(andar);
      };
      cuadro.current = requestAnimationFrame(andar);
    },
    [caja, lado]
  );

  const elegir = useCallback(
    (cual: number, mando: boolean) => {
      ponerCamino(caja.current, 0);
      setEstado({ paso: 1, va: cual, quedan: 0, llego: false, mando });
    },
    [caja]
  );

  const tocar = useCallback(
    (cual: number) => {
      frenar();
      elegir(cual, true);
      tras(TRAS_TOCAR, () => caminar(cual));
    },
    [frenar, elegir, caminar]
  );
  useImperativeHandle(
    manejo,
    () => ({
      tocar(cual) {
        if (activa) tocar(cual);
        else pedida.current = cual;
      },
    }),
    [activa, tocar]
  );

  const irAlPaso = (cual: number) => {
    frenar();
    if (cual === 2) {
      setEstado((v) => ({ ...v, mando: true }));
      return caminar(va ?? 0);
    }
    ponerCamino(caja.current, 0);
    setEstado({ ...DE_CERO, paso: cual as 0 | 1, mando: true });
  };

  // Se cuenta solo al abrirse y cada vez que se cambia de lado.
  useEffect(() => {
    if (!activa) return;
    const cual = pedida.current;
    pedida.current = null;
    if (cual !== null) {
      tocar(cual);
      return frenar;
    }
    ponerCamino(caja.current, 0);
    setEstado(DE_CERO);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      caminar(0);
      return frenar;
    }
    tras(RELATO.pasoDos, () => setEstado({ ...DE_CERO, paso: 1 }));
    tras(RELATO.elige, () => elegir(0, false));
    tras(RELATO.sale, () => caminar(0));
    return frenar;
  }, [activa, lado, caja, frenar, elegir, caminar, tocar]);

  // Subiendo se cierra, y vuelve a empezar por el lado del local: el mosaico del que salió es el suyo.
  useEffect(() => {
    if (activa) {
      estuvo.current = true;
      return;
    }
    if (!estuvo.current) return;
    estuvo.current = false;
    ponerCamino(caja.current, 0);
    setEstado(DE_CERO);
    elegirLado("local");
  }, [activa, caja]);

  // El encabezado va encima: que tome el color nuevo sin esperar a que alguien baje.
  const zona = !fija || tapa ? (local ? "blanco" : "oscuro") : undefined;
  useEffect(() => {
    window.dispatchEvent(new Event(CAMBIO_DE_ZONA));
  }, [zona]);

  const quien = va === null ? null : LIBRES[va];
  const turno = va === null ? null : CERCA[va];
  const camina = paso === 2;
  let numero: [string, string];
  if (camina && !llego) numero = [String(quedan), local ? `${cuadras(quedan)} y llega ${quien?.nombre}` : `${cuadras(quedan)} y llegás`];
  else if (local) numero = paso ? [String(LIBRES.length), "ya dijeron que pueden"] : ["1", "mozo te falta hoy"];
  else numero = turno ? [String(turno.de), `a ${turno.a} h, por ${turno.pago}`] : [String(CERCA.length), "turnos cerca tuyo"];

  let aviso = "";
  if (mando && paso === 1 && va === null) aviso = local ? "Se postularon 3. Elegí a quien quieras." : "Hay 3 turnos cerca. Elegí el que quieras.";
  else if (mando && local && quien) aviso = llego ? `${quien.nombre} llegó a tu bar.` : `${quien.nombre} dijo ¡Oído! y viene para tu bar.`;
  else if (mando && !local && turno) aviso = llego ? `Llegaste a ${turno.local}.` : `Te confirmaron en ${turno.local} y vas para allá.`;

  const detalle = (i: number) => {
    if (i !== va) return LIBRES[i].dato;
    if (!camina) return "dijo ¡Oído!";
    return llego ? "llegó" : "en camino";
  };

  return (
    <section
      ref={caja}
      aria-labelledby="cuadras-titulo"
      data-lado={lado}
      data-paso-cuadras={paso}
      data-elige={va === null ? undefined : ""}
      data-llego={llego ? "" : undefined}
      data-nav={zona}
      onFocus={alEnfocar}
      style={{ "--n": va === null ? 0 : LIBRES[va].cuadras } as CSSProperties}
      className="pase-cuadras"
    >
      <div className="pase-cuadras-hoja">
        <h2 id="cuadras-titulo" className="sr-only">
          Cómo funciona Oído
        </h2>
        <div className="pase-cuadras-todo">
          <div role="group" aria-label="¿Qué querés ver?" data-pase-selector className="pase-cuadras-selector">
            <i aria-hidden="true" />
            {LADOS.map(([cual, nombre]) => (
              <button key={cual} type="button" aria-pressed={lado === cual} onClick={() => elegirLado(cual)}>
                {nombre}
              </button>
            ))}
          </div>
          {LADOS.map(([cual, nombre]) => (
            // Los dos salen en el HTML: sin JavaScript se leen uno debajo del otro.
            <div key={cual} data-ver={lado === cual ? "" : undefined} className="pase-cuadras-pasos">
              <h3>{nombre}</h3>
              <ol>
                {PASOS[cual].map(([titulo, texto], i) => (
                  <li key={titulo} data-este={paso === i ? "" : undefined}>
                    <button type="button" aria-current={paso === i ? "step" : undefined} onClick={() => irAlPaso(i)} className="pase-tiza">
                      {titulo}
                      <svg aria-hidden="true" viewBox="0 0 100 20" preserveAspectRatio="none">
                        <path d="M2 13C30 5 62 16 98 6" />
                      </svg>
                    </button>
                    <p>{texto}</p>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {/* Lo mismo que cuentan los pasos: para el lector de pantalla va en `aviso`. */}
          <p key={camina && llego ? "oido" : numero.join()} aria-hidden="true" className="pase-cuadras-numero">
            {camina && llego ? (
              <i className="pase-cuadras-sello">¡Oído!</i>
            ) : (
              <>
                <b>{numero[0]}</b>
                <span className="pase-tiza">{numero[1]}</span>
              </>
            )}
          </p>
          {["", "pase-cuadras-hecha"].map((clase) => (
            <div key={clase} aria-hidden="true" className={cn("pase-cuadras-calle", clase)}>
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
          ))}
        </div>
      </div>
      <div inert={!local} className="pase-cuadras-cosas pase-cuadras-del-local">
        <span aria-hidden="true" className="pase-cuadras-pin pase-cuadras-tu-bar">
          <Pin />
          <span>Tu bar</span>
        </span>
        {LIBRES.map((p, i) => (
          <button
            key={p.nombre}
            type="button"
            aria-label={`Elegir a ${p.nombre}, ${p.dato}, a ${p.cuadras} cuadras`}
            aria-pressed={va === i}
            onClick={() => tocar(i)}
            style={{ ...lugares[i], "--c": p.cuadras, "--k": `var(--k${i}, 1)` } as CSSProperties}
            className={cn("pase-cuadras-cara", i === 0 && "pase-cuadras-abajo")}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/landing/pase/${p.foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
            <span aria-hidden="true" className="pase-cuadras-rotulo">
              <b>{p.nombre}</b>
              {detalle(i)}
            </span>
          </button>
        ))}
      </div>
      <div inert={local} className="pase-cuadras-cosas pase-cuadras-del-trabajo">
        {CERCA.map((t, i) => (
          <span key={t.local} aria-hidden="true" data-va={va === i ? "" : undefined} style={{ "--c": t.cuadras } as CSSProperties} className="pase-cuadras-pin">
            <Pin />
            <span>{t.local}</span>
          </span>
        ))}
        {CERCA.map((t, i) => (
          <button
            key={t.local}
            type="button"
            aria-label={`Postularme: ${t.puesto} en ${t.local}, ${t.pago}, a ${t.cuadras} cuadras`}
            aria-pressed={va === i}
            onClick={() => tocar(i)}
            style={{ "--c": t.cuadras } as CSSProperties}
            className={cn("pase-cuadras-turno pase-letra-comanda", i === 0 && "pase-cuadras-abajo", i === 1 && "pase-cuadras-del-medio")}
          >
            <span className="pase-papel">
              <i>
                {t.dia} {t.de} a {t.a} h
              </i>
              <b>{t.puesto}</b>
              {t.pago}
            </span>
          </button>
        ))}
        <span aria-hidden="true" className="pase-cuadras-vos">
          <i />
          <span>Vos</span>
        </span>
      </div>
      <p aria-live="polite" className="sr-only">
        {aviso}
      </p>
    </section>
  );
}
