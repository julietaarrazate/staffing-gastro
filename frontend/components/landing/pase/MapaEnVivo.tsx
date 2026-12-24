"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent, type ReactNode, type Ref } from "react";
import { CAMBIO_DE_ZONA } from "./barra";
import { CAMINOS, CERCA, LIBRES } from "./datos";
import { crearEscena, type Escena } from "./escenaDelMapa";
import { elegirLado, useLado, type Lado } from "./estadoLado";
import { Pin } from "./Isotipo";
import { useEnVista } from "./useEnVista";

/** Los tres pasos de cada lado. El texto lo leen el lector de pantalla y quien no tiene JavaScript: a la vista lo cuenta el panel. */
const PASOS: Record<Lado, [string, string][]> = {
  local: [
    ["Pedís", "Escribís qué te falta y cuánto pagás, como lo dirías. Lo ve la gente que está cerca."],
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
/** Corto, como se diría, con lo que se paga (Julieta, 2026-12-24): muestra cómo se pide, así no hace falta explicarlo. En dos renglones. */
const PEDIDO = "Un mozo hoy de 21 a 2,\npago 70.000";

/*
 * Los tres pasos se cuentan solos, de corrido, en unos siete segundos (Julieta, 2026-12-24). En milisegundos.
 */
/** El pedido se escribe: cuándo empieza, cada cuánto va una letra y cuánto después de la última sale. */
const ANTES = 180;
const LETRA = 26;
const ENVIA = ANTES + PEDIDO.length * LETRA + 240;
/** Con los tres a la vista, cuándo se elige a uno. */
const SE_ELIGE = 900;
/** Con el turno a la vista: se aprieta «Postularme», queda postulado y el bar confirma. */
const POSTULA = [350, 530, 1050];
/** Después de tocar a alguien o un turno, cuándo sale: el aviso se llega a leer. */
const SALE_A_LOS = { local: 2000, trabajo: 2600 };
/** Cuánto dura cada uno de los dos primeros antes del que sigue. */
const DURA = { local: [2300, 2500], trabajo: [1700, 2600] };
/** Y si alguien ya bajó más: lo justo para que se vea qué pasa. Bajar los apura, no los saltea. */
const APURADO = { local: [1600, 1700], trabajo: [1100, 1700] };
/** Lo que se espera a que termine el cambio de lado. */
const TRAS_CAMBIAR = { local: 900, trabajo: 760 };
/** Lo que queda el aviso. */
const AVISO = 2300;

export type Paso = 0 | 1 | 2;
type Estado = {
  paso: Paso;
  va: number | null;
  faltan: number;
  llego: boolean;
  /** El aviso, como el que cae en el teléfono. */
  dice: boolean;
  /** «Postularme»: 1, apretado; 2, «Te postulaste»; 3, «Te confirmaron». */
  postula: 0 | 1 | 2 | 3;
  /** Alguien tocó algo. Recién ahí se le cuenta al lector de pantalla lo que va pasando. */
  mando: boolean;
};
const DE_CERO: Estado = { paso: 0, va: null, faltan: 0, llego: false, dice: false, postula: 0, mando: false };
const POSTULARME = ["Postularme", "Postularme", "Te postulaste", "Te confirmaron"];

const sinMovimiento = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** El pedido, letra por letra. Hasta que le toca (`corre`), vacío. */
function SeEscribe({ corre }: { corre: boolean }) {
  const [van, setVan] = useState(() => (corre && sinMovimiento() ? PEDIDO.length : 0));
  useEffect(() => {
    if (!corre || sinMovimiento()) return;
    const desde = performance.now();
    const reloj = setInterval(() => {
      const letras = Math.floor((performance.now() - desde - ANTES) / LETRA);
      setVan(Math.max(0, Math.min(letras, PEDIDO.length)));
      if (letras >= PEDIDO.length) clearInterval(reloj);
    }, LETRA);
    return () => clearInterval(reloj);
  }, [corre]);
  return (
    <div data-listo={van === PEDIDO.length ? "" : undefined} className="pase-mapa-campo">
      <span>{PEDIDO.slice(0, van)}</span>
      <i>
        <svg viewBox="0 0 24 24">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </i>
    </div>
  );
}

export type Manejo = {
  /** Elige a esa persona, como si la hubieran tocado acá. Si todavía no se abrió, arranca con ella. */
  tocar: (cual: number) => void;
};

/**
 * Cómo funciona Oído, contado como en un teléfono: un mapa de verdad, visto desde arriba, con las calles de Palermo
 * (Julieta, 2026-12-23 y 24). Se escribe el pedido, aparecen Lucía, Julián y Diego con los minutos a los que están, se
 * elige a una persona, cae el aviso «dijo ¡Oído!» y viene caminando hasta tu bar.
 *
 * Se cuenta sola al abrirse, los tres pasos de corrido, y otra vez al cambiar de lado: para verla entera no hay que bajar
 * (Julieta, 2026-12-24). El scroll (`toca`) la adelanta: bajando trae el paso que sigue, y desde ahí continúa; subiendo
 * vuelve el anterior y ahí se queda. Al tocar una cara, un turno o un paso, o con el teclado, manda esa persona: el
 * scroll no le deshace lo que eligió, sólo sigue para adelante al bajar y para atrás al subir.
 *
 * Los dos botones cambian de lado: en blanco, quien necesita personal; en negro, quien quiere trabajar, con los turnos y
 * lo que pagan parados en el mapa, y el que camina sos vos. Las tarjetas que siguen (`DosLados`) arrancan por ese lado.
 *
 * Es el final de la escena de `Problema`: la tarjeta de Martín crece hasta ser esta pantalla y las tres caras vuelan del
 * mosaico a su esquina. Eso lo mueve el scroll. Si la escena no queda fija (`fija`), va debajo, en su propio bloque.
 *
 * Acá está lo que se cuenta; dónde cae cada cosa en el mapa, cuadro por cuadro, lo pone `escenaDelMapa.ts`.
 */
export default function MapaEnVivo({
  fija,
  abierta,
  tapa,
  toca,
  lugares,
  alEnfocar,
  ref: manejo,
}: {
  fija: boolean;
  /** La escena ya terminó de abrirse. */
  abierta: boolean;
  /** Ya está debajo del encabezado, que toma su color. */
  tapa: boolean;
  /** Hasta qué paso trajo el scroll. */
  toca: Paso;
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
  const { paso, va, faltan, llego, dice, postula, mando } = estado;
  /** Cuántas veces se escribió el pedido y cuántas salió alguien: cambia para volver a empezar. */
  const [pedidos, setPedidos] = useState(0);
  const [salida, setSalida] = useState(0);
  const escena = useRef<Escena>(null);
  const relojes = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** Aparte, los que traen el paso que sigue: el scroll los puede apurar sin cortar lo que se está viendo. */
  const siguientes = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** Cuándo empezó el paso que se ve, o cuándo va a empezar. */
  const empezo = useRef(0);
  const estuvo = useRef(false);
  /** De qué lado se contó la última vez: al cambiar, la historia espera a que termine el cambio. */
  const contado = useRef<Lado>(null);
  /** A quién tocaron en el mosaico, si todavía no se abrió o se estaba mirando el otro lado. */
  const pedida = useRef<number>(null);
  /** Se está contando sola, sin que nadie haya tocado nada. */
  const sola = useRef(false);
  /** El último paso que trajo el scroll, y a quién se eligió: el scroll sigue con esa persona. */
  const tocaba = useRef<Paso>(0);
  const elegido = useRef(0);
  /** De qué lado tocaron algo antes de que empezara a contarse: entonces no vuelve a empezar. */
  const tomada = useRef<Lado>(null);
  const activa = fija ? abierta : enVista;

  useEffect(() => {
    const suya = crearEscena(caja.current!, {
      faltan: (minutos) => setEstado((v) => ({ ...v, faltan: minutos })),
      llego: () => setEstado((v) => ({ ...v, llego: true })),
    });
    escena.current = suya;
    return () => suya.terminar();
  }, [caja]);
  useEffect(() => {
    escena.current!.poner({ lado, paso, va, salida, aviso: dice, abierta: activa });
  }, [lado, paso, va, salida, dice, activa]);

  const frenar = useCallback(() => {
    [relojes, siguientes].forEach((r) => {
      r.current.forEach(clearTimeout);
      r.current = [];
    });
    sola.current = false;
    empezo.current = performance.now();
  }, []);
  const tras = (ms: number, f: () => void) => relojes.current.push(setTimeout(f, ms));

  const pedir = useCallback(() => {
    setPedidos((n) => n + 1);
    tras(sinMovimiento() ? 0 : ENVIA, () => escena.current!.onda());
  }, []);
  const avisar = useCallback(() => {
    setEstado((v) => ({ ...v, dice: true }));
    tras(AVISO, () => setEstado((v) => ({ ...v, dice: false })));
  }, []);
  // El aviso se va cuando sale: el camino usa ese lugar.
  const caminar = useCallback((cual: number) => {
    setEstado((v) => ({ ...v, paso: 2, va: cual, faltan: CAMINOS[cual].minutos, llego: false, dice: false }));
    setSalida((n) => n + 1);
  }, []);
  const postularse = useCallback(() => {
    POSTULA.forEach((ms, i) =>
      tras(ms, () => {
        setEstado((v) => ({ ...v, postula: (i + 1) as Estado["postula"] }));
        if (i === 2) avisar();
      })
    );
  }, [avisar]);

  /** Lo que se ve solo en ese paso. */
  const animar = useCallback(
    (cual: Paso) => {
      const quien = elegido.current;
      empezo.current = performance.now();
      if (cual === 2) return caminar(quien);
      setEstado({ ...DE_CERO, paso: cual, va: cual && !local ? quien : null });
      if (cual === 0) {
        if (local) pedir();
        else escena.current!.onda();
      } else if (!local) postularse();
      else
        tras(SE_ELIGE, () => {
          setEstado({ ...DE_CERO, paso: 1, va: quien });
          avisar();
        });
    },
    [local, pedir, avisar, caminar, postularse]
  );
  /** Los pasos que vienen después de `desde`, hasta `hasta`. A los que el scroll ya pasó, hasta `apura`, se llega antes. */
  const seguir = useCallback(
    (desde: Paso, hasta: Paso, apura: Paso) => {
      siguientes.current.forEach(clearTimeout);
      siguientes.current = [];
      sola.current = true;
      // Lo que ya se vio de este paso. Todavía no empezó si se está cambiando de lado: entonces, lo que falta.
      let cuando = empezo.current - performance.now();
      for (let i = desde + 1; i <= hasta; i++) {
        cuando = Math.max(0, cuando + (i <= apura ? APURADO : DURA)[lado][i - 1]);
        siguientes.current.push(setTimeout(() => animar(i as Paso), cuando));
      }
    },
    [lado, animar]
  );
  /** Desde ese paso, dentro de `espera`, los que faltan de corrido. */
  const contar = useCallback(
    (desde: Paso, espera = 0) => {
      empezo.current = performance.now() + espera;
      tras(espera, () => animar(desde));
      seguir(desde, 2, 0);
    },
    [animar, seguir]
  );
  /** Ese paso ya, sin esperar a que se borre el anterior; y si se `sigue`, los que vienen. */
  const mostrar = useCallback(
    (cual: Paso, sigue: boolean) => {
      frenar();
      setEstado({ ...DE_CERO, paso: cual, va: cual === 2 || (cual && !local) ? elegido.current : null, faltan: CAMINOS[elegido.current].minutos });
      if (sigue) return contar(cual);
      sola.current = true;
      animar(cual);
    },
    [local, frenar, animar, contar]
  );

  const tocar = useCallback(
    (cual: number) => {
      frenar();
      if (!activa) tomada.current = lado;
      elegido.current = cual;
      setEstado({ ...DE_CERO, paso: 1, va: cual, mando: true });
      if (local) tras(350, avisar);
      else postularse();
      siguientes.current.push(setTimeout(() => caminar(cual), SALE_A_LOS[lado]));
    },
    [activa, lado, local, frenar, avisar, caminar, postularse]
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
    if (!activa) tomada.current = lado;
    if (cual === 2) {
      setEstado({ ...DE_CERO, mando: true });
      return caminar(va ?? elegido.current);
    }
    // De quien trabaja, el segundo paso es un turno abierto, con su botón para postularse.
    setEstado({ ...DE_CERO, paso: cual as Paso, va: cual && !local ? (va ?? elegido.current) : null, mando: true });
    if (cual) return;
    if (local) pedir();
    else escena.current!.onda();
  };

  // Bajando, el scroll apura la historia sin saltear nada; lo que ya está más adelante, porque alguien lo tocó o porque se
  // contó sola, no vuelve para atrás. Subiendo, vuelve al paso anterior; y si la historia todavía no llegó a ése, sigue sólo
  // hasta ahí: si no, seguiría hasta «Llega» sin que nadie baje. Con el foco del teclado adentro no cambia nada debajo de lo
  // que se está por elegir.
  useEffect(() => {
    const antes = tocaba.current;
    tocaba.current = toca;
    if (!activa || !contado.current || antes === toca) return;
    if (toca > antes ? paso >= toca : paso <= toca && !sola.current) return;
    if (caja.current!.querySelector(":focus-visible")) return;
    if (toca > antes) seguir(paso, 2, toca);
    else if (paso > toca) mostrar(toca, false);
    else seguir(paso, toca, 0);
  }, [toca, activa, paso, mostrar, seguir, caja]);

  // Arranca al abrirse, por el paso que toca, y de cero cada vez que se cambia de lado.
  useEffect(() => {
    if (!activa) return;
    const cambio = contado.current !== null && contado.current !== lado;
    const espera = cambio ? TRAS_CAMBIAR[lado] : 0;
    contado.current = lado;
    const cual = pedida.current;
    pedida.current = null;
    const yaEmpezo = tomada.current === lado;
    tomada.current = null;
    if (cual === null && yaEmpezo) return frenar;
    if (cual !== null) {
      tocar(cual);
      return frenar;
    }
    elegido.current = 0;
    setEstado(DE_CERO);
    if (sinMovimiento()) caminar(0);
    else if (fija && !cambio) mostrar(tocaba.current, true);
    else contar(0, espera);
    return frenar;
  }, [activa, fija, lado, frenar, tocar, mostrar, contar, caminar]);

  // Subiendo se cierra, y vuelve a empezar por el lado del local: el mosaico del que salió es el suyo.
  useEffect(() => {
    if (activa) {
      estuvo.current = true;
      return;
    }
    if (!estuvo.current) return;
    estuvo.current = false;
    contado.current = null;
    setEstado(DE_CERO);
    setPedidos(0);
    elegirLado("local");
  }, [activa]);

  // El encabezado va encima: que tome el color nuevo sin esperar a que alguien baje.
  const zona = !fija || tapa ? (local ? "blanco" : "oscuro") : undefined;
  useEffect(() => {
    window.dispatchEvent(new Event(CAMBIO_DE_ZONA));
  }, [zona]);

  // Lo que se toca adentro del panel se va al seguir: con el teclado, el foco pasa a lo mismo, que en el mapa queda.
  const alTocar = (ev: MouseEvent, cual: number) => {
    tocar(cual);
    if (!ev.detail) caja.current!.querySelector<HTMLElement>(`[data-marca="${local ? "cara" : "turno"}-${cual}"]`)!.focus({ preventScroll: true });
  };

  // Con el teclado, la historia espera: si siguiera sola, cambiaría el panel debajo de lo que se está por elegir. Si ya
  // había elegido a alguien, vuelve a dejar elegir; si ya viene caminando, sigue, que ahí no se va nada.
  const alLlegarConTeclado = (ev: FocusEvent) => {
    alEnfocar(ev);
    if (!sola.current || paso === 2 || !ev.target.matches(":focus-visible")) return;
    frenar();
    if (paso) setEstado({ ...DE_CERO, paso: 1, va: local ? null : va });
    // El pedido se escribe igual, aunque todavía no hubiera empezado.
    else if (local) setPedidos((n) => n || 1);
  };

  const quien = LIBRES[va ?? 0];
  const turno = CERCA[va ?? 0];
  const camino = CAMINOS[va ?? 0];
  const camina = paso === 2 && va !== null;

  let cuenta = "";
  if (mando && paso === 1 && va === null) cuenta = "Se postularon 3. Elegí a quien quieras.";
  else if (mando && paso === 0 && !local) cuenta = "Hay 3 turnos cerca. Elegí el que quieras.";
  else if (mando && va !== null && local) cuenta = llego ? `${quien.nombre} llegó a tu bar.` : `${quien.nombre} dijo ¡Oído! y viene para tu bar.`;
  else if (mando && va !== null && (camina || postula === 3)) cuenta = llego ? `Llegaste a ${turno.local}.` : `Te confirmaron en ${turno.local} y vas para allá.`;

  const panel = (cual: string, contenido: ReactNode, decorado = true) => (
    <div inert={cual !== aLaVista} aria-hidden={decorado || undefined} data-ve={cual === aLaVista ? "" : undefined} className="pase-mapa-cuento">
      {contenido}
    </div>
  );
  const aLaVista = paso === 2 ? "viene" : local ? (paso ? "postulados" : "pedido") : paso ? "turno" : "turnos";
  const elegida = (i: number) => (va === null ? undefined : va === i ? "si" : "no");
  const minutos = (i: number) => `${camina && va === i ? faltan : CAMINOS[i].minutos} min`;
  const sello = (de: Lado) => (
    <span aria-hidden="true" data-marca={`sello-${de}`} className="pase-mapa-marca pase-mapa-sello">
      {camina && llego && lado === de && <i>¡Oído!</i>}
    </span>
  );

  return (
    <section
      ref={caja}
      aria-labelledby="mapa-titulo"
      data-lado={lado}
      data-paso-mapa={paso}
      data-llego={llego ? "" : undefined}
      data-nav={zona}
      onFocus={alLlegarConTeclado}
      className="pase-mapa"
    >
      <div className="pase-mapa-fondo">
        <h2 id="mapa-titulo" className="sr-only">
          Cómo funciona Oído
        </h2>
        <canvas aria-hidden="true" className="pase-mapa-lienzo" />
      </div>
      <div className="pase-mapa-encima">
        <div data-marca="panel" className="pase-mapa-panel">
          <div role="group" aria-label="¿Qué querés ver?" data-pase-selector className="pase-mapa-selector">
            <i aria-hidden="true" />
            {LADOS.map(([cual, nombre]) => (
              <button key={cual} type="button" aria-pressed={lado === cual} onClick={() => elegirLado(cual)}>
                {nombre}
              </button>
            ))}
          </div>
          {LADOS.map(([cual, nombre]) => (
            // Los dos salen en el HTML: sin JavaScript se leen uno debajo del otro.
            <div key={cual} data-ver={lado === cual ? "" : undefined} className="pase-mapa-pasos">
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
          <div className="pase-mapa-cuentos">
            {panel("pedido", <SeEscribe key={pedidos} corre={pedidos > 0} />)}
            {panel(
              "postulados",
              <div className="pase-mapa-tres">
                {LIBRES.map((p, i) => (
                  <button key={p.nombre} type="button" data-elegida={elegida(i)} onClick={(ev) => alTocar(ev, i)} style={{ "--i": i } as CSSProperties}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/landing/pase/${p.foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
                    <b>{p.nombre}</b>{" "}
                    <span>
                      <svg aria-hidden="true" viewBox="0 0 24 24">
                        <path d="m12 2.6 2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" />
                      </svg>
                      {p.nota}, {CAMINOS[i].minutos} min
                    </span>
                  </button>
                ))}
              </div>,
              false
            )}
            {panel(
              "turnos",
              <div className="pase-mapa-tres pase-mapa-pagos">
                {CERCA.map((t, i) => (
                  <button key={t.local} type="button" onClick={(ev) => alTocar(ev, i)} style={{ "--i": i } as CSSProperties}>
                    <strong>{t.pago}</strong> <b>{t.puesto}</b> <span>{CAMINOS[i].minutos} min</span>
                  </button>
                ))}
              </div>,
              false
            )}
            {panel(
              "turno",
              <>
                <div className="pase-mapa-turno-elegido">
                  <span>
                    <b>{turno.puesto}</b> {turno.local}. {turno.cuando}
                  </span>{" "}
                  <strong>{turno.pago}</strong>
                </div>
                <button type="button" data-postula={postula} disabled={postula > 0} onClick={(ev) => alTocar(ev, va ?? 0)}>
                  {POSTULARME[postula]}
                </button>
              </>,
              false
            )}
            {panel(
              "viene",
              <>
                <div className="pase-mapa-viene">
                  {local ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/landing/pase/${quien.foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
                  ) : (
                    <span className="pase-mapa-yo pase-tiza">Vos</span>
                  )}
                  <div>
                    {llego ? (
                      <p className="pase-mapa-cuanto">{local ? "Ya llegó" : "Llegaste"}</p>
                    ) : (
                      <p data-minutos className="pase-mapa-cuanto">
                        <span key={faltan}>
                          {faltan < camino.minutos && <i>{faltan + 1}</i>}
                          <b>{faltan}</b>
                        </span>{" "}
                        min
                      </p>
                    )}
                    <p>
                      <span hidden={llego}>
                        <span data-marca="metros" /> m, {local ? "llega" : "llegás"}{" "}
                      </span>
                      {llego && `${local ? quien.nombre : turno.local}, `}
                      {camino.llega}
                    </p>
                  </div>
                </div>
                <div data-marca="avance" className="pase-mapa-avance" />
                <p>{local ? `${quien.nombre} avisó que salió. Ves por dónde viene.` : "El bar te paga directo y sin comisión."}</p>
              </>
            )}
          </div>
        </div>
        {/* Lo pide la licencia de los datos: tiene que quedar a la vista. */}
        <p data-marca="credito" className="pase-mapa-credito">
          Mapa ©{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>
          ,{" "}
          <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
            OpenMapTiles
          </a>
        </p>
        <div aria-hidden="true" data-marca="aviso" data-ve={dice ? "" : undefined} className="pase-mapa-aviso">
          <i>
            <Pin />
          </i>
          <div>
            <b>{local ? `${quien.nombre} dijo ¡Oído!` : `${turno.local} te confirmó`}</b>
            <span>{local ? `Viene hoy. Llega ${camino.llega}` : `${turno.puesto}, hoy${turno.cuando.slice(3)}`}</span>
          </div>
          <small>ahora</small>
        </div>
      </div>
      <div inert={!local} className="pase-mapa-del-local">
        <span aria-hidden="true" data-marca="bar" className="pase-mapa-marca pase-mapa-pin">
          <Pin />
          <span>Tu bar</span>
        </span>
        {LIBRES.map((p, i) => (
          <button
            key={p.nombre}
            type="button"
            data-marca={`cara-${i}`}
            data-elegida={elegida(i)}
            aria-label={`Elegir a ${p.nombre}, ${p.nota} de puntaje, a ${CAMINOS[i].minutos} minutos`}
            aria-pressed={va === i}
            onClick={() => tocar(i)}
            style={{ ...lugares[i], "--k": `var(--k${i}, 1)` } as CSSProperties}
            className="pase-mapa-cara"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/landing/pase/${p.foto}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
            <span>{camina && va === i && llego ? "llegó" : minutos(i)}</span>
          </button>
        ))}
        {sello("local")}
      </div>
      <div inert={local} className="pase-mapa-del-trabajo">
        {CERCA.map((t, i) => (
          <button
            key={t.local}
            type="button"
            data-marca={`turno-${i}`}
            data-elegida={elegida(i)}
            aria-label={`Postularme: ${t.puesto} en ${t.local}, ${t.pago}, a ${CAMINOS[i].minutos} minutos`}
            aria-pressed={va === i}
            onClick={() => tocar(i)}
            style={{ "--i": i } as CSSProperties}
            className="pase-mapa-marca pase-mapa-turno"
          >
            {camina && va === i ? (
              <span className="pase-mapa-pin">
                <Pin />
                <span>{t.local}</span>
              </span>
            ) : (
              <b>{t.pago}</b>
            )}
          </button>
        ))}
        <span aria-hidden="true" data-marca="vos" className="pase-mapa-marca pase-mapa-vos">
          <span>Vos</span>
        </span>
        {sello("trabajo")}
      </div>
      <p aria-live="polite" className="sr-only">
        {cuenta}
      </p>
    </section>
  );
}
