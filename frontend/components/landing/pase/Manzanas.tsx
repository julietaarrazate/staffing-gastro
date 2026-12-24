"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode, type Ref } from "react";
import { cn } from "@/lib/cn";
import { CAMBIO_DE_ZONA } from "./barra";
import { CERCA, LIBRES, MANZANAS } from "./datos";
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
/** Desde que alguien toca una manzana hasta que sale, y lo que tarda en salir de la suya, en cada cuadra y en entrar a la otra. */
const TRAS_TOCAR = 900;
const SALIR = 520;
const POR_CUADRA = 1050;
const ENTRAR = 420;

const cuadras = (n: number) => (n === 1 ? "cuadra" : "cuadras");
const tramo = (desde: number, hasta: number, x: number) => Math.max(0, Math.min(1, (x - desde) / (hasta - desde)));
const suave = (x: number) => x * x * (3 - 2 * x);

type Punto = readonly [number, number];
const entre = (a: Punto, b: Punto, x: number): Punto => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x];
/** De la manzana de quien sale a la de quien espera, con las calles en el medio. */
const recorrido = (cual: number, local: boolean) => {
  const { centro, calles } = MANZANAS[cual];
  return local ? { sale: centro, calles, llega: [0, 0] as Punto } : { sale: [0, 0] as Punto, calles: [...calles].reverse(), llega: centro };
};
/** Dónde va quien ya caminó esas cuadras. */
const enLaCalle = (calles: readonly Punto[], caminadas: number): Punto => {
  let quedan = caminadas;
  for (let i = 1; i < calles.length; i++) {
    const largo = Math.abs(calles[i][0] - calles[i - 1][0]) + Math.abs(calles[i][1] - calles[i - 1][1]);
    if (quedan <= largo) return entre(calles[i - 1], calles[i], quedan / largo);
    quedan -= largo;
  }
  return calles[calles.length - 1];
};

type Estado = { paso: 0 | 1 | 2; va: number | null; quedan: number; llego: boolean; mando: boolean };
/** `mando`: alguien tocó algo. Recién ahí se le cuenta al lector de pantalla lo que va pasando. */
const DE_CERO: Estado = { paso: 0, va: null, quedan: 0, llego: false, mando: false };

/** Cuadro por cuadro sólo se mueve quien camina: en qué punto del plano va, qué parte hizo y si está en la calle o en una manzana. */
function ponerCamino(caja: HTMLElement | null, [x, y]: Punto = [0, 0], hecho = 0, enCalle = 0) {
  if (!caja) return;
  caja.style.setProperty("--wx", x.toFixed(4));
  caja.style.setProperty("--wy", y.toFixed(4));
  caja.style.setProperty("--t", hecho.toFixed(4));
  caja.style.setProperty("--m", enCalle.toFixed(4));
}

/** Una fila de manzanas, con sus ochavas. */
const FILA = Array.from({ length: 30 }, (_, i) => `M${i - 17 + 0.175}-.425h.65l.1.1v.65l-.1.1h-.65l-.1-.1v-.65z`).join("");
const FILAS = Array.from({ length: 19 }, (_, j) => j - 10);
const enElPlano = ([x, y]: Punto) => ({ "--cx": x, "--cy": y }) as CSSProperties;

export type Manejo = {
  /** Elige a esa persona, como si la hubieran tocado acá. Si todavía no se abrió, arranca con ella. */
  tocar: (cual: number) => void;
};

/**
 * Cómo funciona Oído, contado en un plano (Julieta, 2026-12-23): la gente está adentro de las manzanas. Tu bar ocupa una,
 * con el pedido escrito; Lucía, Julián y Diego, otras tres, a 4, 3 y 2 cuadras. La que elegís sale de la suya, camina
 * hasta la del bar y la ocupa: «¡Oído!». Se cuenta solo; al tocar una manzana o un paso, manda quien toca.
 *
 * Los dos botones cambian de lado: en blanco, quien necesita personal; en negro, quien quiere trabajar. De ese lado los
 * que están en las manzanas son los turnos, y el que camina sos vos. Las tarjetas que siguen (`DosLados`) arrancan por el
 * lado elegido.
 *
 * El plano es un dibujo, sin nombres de calles: la app no sabe por dónde viene la persona, sólo cuánto le falta.
 *
 * Es el final de la escena de `Problema`: la tarjeta de Martín crece hasta ser esta pantalla y las tres caras vuelan del
 * mosaico a su manzana. Eso lo mueve el scroll. Si la escena no queda fija (`fija`), va debajo, en su propio bloque.
 */
export default function Manzanas({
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
  /** A quién tocaron en el mosaico, si todavía no se abrió o se estaba mirando el otro lado. */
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
      const { sale, calles, llega } = recorrido(cual, local);
      const largo = LIBRES[cual].cuadras;
      // Sin movimiento, a mitad de camino: se entiende igual.
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        ponerCamino(caja.current, enLaCalle(calles, largo / 2), 0.5, 1);
        setEstado((v) => ({ ...v, paso: 2, va: cual, quedan: Math.ceil(largo / 2), llego: false }));
        return;
      }
      const empieza = performance.now();
      const enPuerta = SALIR + largo * POR_CUADRA;
      let antes = largo;
      ponerCamino(caja.current, sale);
      setEstado((v) => ({ ...v, paso: 2, va: cual, quedan: antes, llego: false }));
      const andar = (ahora: number) => {
        const ms = ahora - empieza;
        const hecho = tramo(SALIR, enPuerta, ms);
        if (ms < SALIR) {
          const x = suave(tramo(0, SALIR, ms));
          ponerCamino(caja.current, entre(sale, calles[0], x), 0, x);
        } else if (hecho < 1) ponerCamino(caja.current, enLaCalle(calles, largo * hecho), hecho, 1);
        else {
          const x = suave(tramo(enPuerta, enPuerta + ENTRAR, ms));
          ponerCamino(caja.current, entre(calles[calles.length - 1], llega, x), 1, 1 - x);
          if (antes) setEstado((v) => ({ ...v, quedan: 0, llego: true }));
          antes = 0;
          if (x === 1) return;
        }
        const faltan = Math.max(1, Math.ceil(largo * (1 - hecho) - 1e-6));
        if (antes && faltan !== antes) {
          antes = faltan;
          setEstado((v) => ({ ...v, quedan: faltan }));
        }
        cuadro.current = requestAnimationFrame(andar);
      };
      cuadro.current = requestAnimationFrame(andar);
    },
    [caja, local]
  );

  const elegir = useCallback(
    (cual: number, mando: boolean) => {
      ponerCamino(caja.current);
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
      // En el mosaico hay personas: si se estaba mirando el lado de los turnos, vuelve al del local con esa persona.
      tocar(cual) {
        if (activa && local) return tocar(cual);
        pedida.current = cual;
        elegirLado("local");
      },
    }),
    [activa, local, tocar]
  );

  const irAlPaso = (cual: number) => {
    frenar();
    if (cual === 2) {
      setEstado((v) => ({ ...v, mando: true }));
      return caminar(va ?? 0);
    }
    ponerCamino(caja.current);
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
    ponerCamino(caja.current);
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
    ponerCamino(caja.current);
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
  const camina = paso === 2 && va !== null;
  const ruta = camina ? recorrido(va, local) : null;
  const dibujo = ruta && `M${ruta.calles.map((p) => p.join(" ")).join("L")}`;

  let aviso = "";
  if (mando && paso === 1 && va === null) aviso = local ? "Se postularon 3. Elegí a quien quieras." : "Hay 3 turnos cerca. Elegí el que quieras.";
  else if (mando && local && quien) aviso = llego ? `${quien.nombre} llegó a tu bar.` : `${quien.nombre} dijo ¡Oído! y viene para tu bar.`;
  else if (mando && !local && turno) aviso = llego ? `Llegaste a ${turno.local}.` : `Te confirmaron en ${turno.local} y vas para allá.`;

  const detalle = (i: number) => {
    if (i !== va) return LIBRES[i].dato;
    if (!camina) return "dijo ¡Oído!";
    return llego ? "llegó" : "en camino";
  };
  const sello = (
    <i key="sello" className="pase-manzanas-sello">
      ¡Oído!
    </i>
  );
  const pin = (donde: Punto, nombre: string) => (
    <span aria-hidden="true" style={enElPlano(donde)} className="pase-manzanas-pin">
      <Pin />
      <span>{nombre}</span>
    </span>
  );
  const pedido = (puesto: string, dia: string, de: number, a: number, pago: string): ReactNode => (
    <span className="pase-manzanas-pedido">
      <b>{puesto}</b>
      <span>
        <i>{dia} </i>
        {de} a {a} h
      </span>
      <span>{pago}</span>
    </span>
  );

  return (
    <section
      ref={caja}
      aria-labelledby="manzanas-titulo"
      data-lado={lado}
      data-paso-manzanas={paso}
      data-elige={va === null ? undefined : ""}
      data-llego={llego ? "" : undefined}
      data-nav={zona}
      onFocus={alEnfocar}
      className="pase-manzanas"
    >
      <div className="pase-manzanas-hoja">
        <h2 id="manzanas-titulo" className="sr-only">
          Cómo funciona Oído
        </h2>
        <svg aria-hidden="true" viewBox="-17 -17 34 34" className="pase-manzanas-plano">
          <defs>
            <path id="pase-manzanas-fila" d={FILA} />
          </defs>
          <g>
            {FILAS.map((j) => (
              <use key={j} href="#pase-manzanas-fila" y={j} />
            ))}
          </g>
          {dibujo && (
            <>
              <path d={dibujo} className="pase-manzanas-hecho" />
              <path d={dibujo} pathLength={1} className="pase-manzanas-falta" />
            </>
          )}
        </svg>
        <div className="pase-manzanas-todo">
          <div className="pase-manzanas-panel">
            <div role="group" aria-label="¿Qué querés ver?" data-pase-selector className="pase-manzanas-selector">
              <i aria-hidden="true" />
              {LADOS.map(([cual, nombre]) => (
                <button key={cual} type="button" aria-pressed={lado === cual} onClick={() => elegirLado(cual)}>
                  {nombre}
                </button>
              ))}
            </div>
            {LADOS.map(([cual, nombre]) => (
              // Los dos salen en el HTML: sin JavaScript se leen uno debajo del otro.
              <div key={cual} data-ver={lado === cual ? "" : undefined} className="pase-manzanas-pasos">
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
                      <p>
                        <span>{texto}</span>
                      </p>
                      {/* Para el lector de pantalla va en `aviso`. */}
                      {i === 2 && lado === cual && camina && !llego && (
                        <span aria-hidden="true" className="pase-manzanas-numero">
                          <b key={quedan}>{quedan}</b>
                          <span className="pase-tiza">{cuadras(quedan)}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div inert={!local} className="pase-manzanas-cosas pase-manzanas-del-local">
        <span aria-hidden="true" style={enElPlano([0, 0])} className="pase-manzanas-una pase-manzanas-tu-bar">
          <span className="pase-manzanas-forma">{pedido("Mozo", "Hoy", 21, 2, "$70.000")}</span>
        </span>
        {pin(MANZANAS[0].calles.at(-1)!, "Tu bar")}
        {LIBRES.map((p, i) => (
          <button
            key={p.nombre}
            type="button"
            aria-label={`Elegir a ${p.nombre}, ${p.dato}, a ${p.cuadras} cuadras`}
            aria-pressed={va === i}
            onClick={() => tocar(i)}
            style={{ ...lugares[i], ...enElPlano(MANZANAS[i].centro), "--k": `var(--k${i}, 1)`, "--i": i, "--c": p.cuadras } as CSSProperties}
            className="pase-manzanas-una pase-manzanas-cara"
          >
            <span className="pase-manzanas-forma">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/landing/pase/${p.foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
            </span>
            <span aria-hidden="true" className="pase-manzanas-rotulo">
              <b>{p.nombre}</b>
              <span>{detalle(i)}</span>
            </span>
            {local && va === i && llego && sello}
          </button>
        ))}
      </div>
      <div inert={local} className="pase-manzanas-cosas pase-manzanas-del-trabajo">
        {CERCA.map((t, i) => (
          <button
            key={t.local}
            type="button"
            aria-label={`Postularme: ${t.puesto} en ${t.local}, ${t.pago}, a ${t.cuadras} cuadras`}
            aria-pressed={va === i}
            onClick={() => tocar(i)}
            style={{ ...enElPlano(MANZANAS[i].centro), "--i": i } as CSSProperties}
            className={cn("pase-manzanas-una pase-manzanas-turno", paso === 0 && "pase-manzanas-nuevo")}
          >
            <span className="pase-manzanas-forma">{pedido(t.puesto, t.dia, t.de, t.a, t.pago)}</span>
          </button>
        ))}
        {!local && turno && pin(MANZANAS[va!].calles[0], turno.local)}
        <span aria-hidden="true" className="pase-manzanas-una pase-manzanas-vos">
          <span className="pase-manzanas-forma pase-tiza">
            <span>Vos</span>
          </span>
          {!local && llego && sello}
        </span>
      </div>
      <p aria-live="polite" className="sr-only">
        {aviso}
      </p>
    </section>
  );
}
