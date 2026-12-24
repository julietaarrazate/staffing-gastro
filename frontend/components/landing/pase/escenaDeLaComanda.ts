import { dibujarHoja } from "./hojaDeComanda";
import { crearPapel, type Papel } from "./papel";

/** Lo que tiene que verse: de qué puesto es la comanda (`null`, todavía ninguna) y si ya recibió el «¡Oído!». */
export type Comanda = { puesto: string | null; sellada: boolean };

/** Cuánto queda arrugada la hoja cuando descansa: es papel, no una tarjeta. Con el golpe del sello no pasa de `LISA` (`papel.ts`). */
const EN_REPOSO = 0.4;
/** Los tirones con los que sale el papel, renglón por renglón. */
const TIRONES = 13;
/** A la izquierda del papel, el lugar que tiene el bollo para moverse, en píxeles. */
const AIRE = 120;
/** En milisegundos: sale de la comandera, espera el sello, el sello, se hace un bollo y se cae. */
const SALE = 900;
const ESPERA = 120;
const SELLO = 280;
const ARRUGA = 560;
const CAE = 480;

/** Las que no son una placa de video sino el procesador haciendo de placa. */
const SIN_PLACA = /swiftshader|llvmpipe|softpipe|basic render/i;

const suave = (t: number) => t * t * (3 - 2 * t);
const frena = (t: number) => 1 - (1 - t) ** 3;

/**
 * La comanda de papel del inicio, en la compu (Julieta, 2026-12-24): sale de la comandera, recibe el «¡Oído!» y, cuando
 * el título pasa a otro puesto, ese turno ya está: se arruga, se cae y sale el pedido que sigue.
 *
 * `lugar` es el hueco que le deja la página, debajo de la ranura; el lienzo lo rodea y llega hasta el final del inicio,
 * para que el bollo caiga hasta perderse. Se le dice qué tiene que verse (`mostrar`) y ella llega ahí, un movimiento
 * detrás del otro: si mientras tanto cambió de nuevo, va directo a lo último. Fuera de la pantalla no se mueve nada.
 */
export function crearEscenaDeLaComanda(lienzo: HTMLCanvasElement, lugar: HTMLElement, avisar: { imprime: (si: boolean) => void; falla: () => void }) {
  // Sin placa de video se dibujaría a los tirones: ahí queda la comanda de siempre. No todos los navegadores lo avisan
  // (`failIfMajorPerformanceCaveat`), así que se mira también el nombre.
  const gl = lienzo.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const nombre = gl.getExtension("WEBGL_debug_renderer_info");
  if (SIN_PLACA.test(String(gl.getParameter(nombre ? nombre.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))) return null;

  const estilo = getComputedStyle(lugar);
  const familia = (de: string) => getComputedStyle(lugar.querySelector(de)!).fontFamily;
  const letras = {
    texto: familia(".pase-letra-texto"),
    mono: familia(".pase-letra-comanda"),
    papel: estilo.getPropertyValue("--color-pase-papel"),
    sello: estilo.getPropertyValue("--color-pase-boton"),
  };
  const inicio = lienzo.closest("section")!;
  const hoja = document.createElement("canvas");
  const pose = { arrugas: EN_REPOSO, pliegue: 0, giro: 0, dx: 0, dy: 0, ranura: false };
  let vive = true;
  let papel: Papel | null = null;
  let meta: Comanda = { puesto: null, sellada: false };
  let hay: Comanda = { puesto: null, sellada: false };
  let andando = false;
  /** El papel en el lienzo: su centro y su tamaño, en píxeles del lienzo. */
  let m = { x: 0, y: 0, ancho: 1, alto: 1 };
  let cuantas = 0;

  const pintar = () =>
    papel?.pintar(
      hay.puesto
        ? { ...pose, x: m.x + pose.dx * m.ancho, y: m.y + pose.dy * m.ancho, ancho: m.ancho, desde: pose.ranura ? m.y - m.alto / 2 : 0 }
        : null
    );
  const imprimirHoja = (puesto: string, sello: number) => {
    dibujarHoja(hoja, puesto, m.alto / m.ancho, letras, sello);
    papel!.leerHoja();
  };
  const medir = () => {
    const [l, i, marco] = [lugar.getBoundingClientRect(), inicio.getBoundingClientRect(), lienzo.offsetParent!.getBoundingClientRect()];
    if (!l.width || !l.height) return;
    const puntos = Math.min(2, window.devicePixelRatio || 1);
    const izquierda = l.left - Math.min(AIRE, l.left - i.left);
    const [ancho, alto] = [i.right - izquierda, i.bottom - l.top];
    Object.assign(lienzo.style, { left: `${izquierda - marco.left}px`, top: `${l.top - marco.top}px`, width: `${ancho}px`, height: `${alto}px` });
    const [w, h] = [Math.round(ancho * puntos), Math.round(alto * puntos)];
    if (lienzo.width !== w || lienzo.height !== h) Object.assign(lienzo, { width: w, height: h });
    m = { x: (l.left - izquierda + l.width / 2) * puntos, y: (l.height / 2) * puntos, ancho: l.width * puntos, alto: l.height * puntos };
    if (papel && hay.puesto) imprimirHoja(hay.puesto, hay.sellada ? 1 : 0);
    pintar();
  };

  const seVe = () => {
    const { top, bottom } = lugar.getBoundingClientRect();
    return bottom > 0 && top < window.innerHeight;
  };
  /** Un movimiento: `f` va de 0 a 1 en ese tiempo. */
  const mover = (ms: number, f: (t: number) => void) =>
    new Promise<void>((listo) => {
      const desde = performance.now();
      const cuadro = (ahora: number) => {
        if (!vive) return listo();
        const t = seVe() ? Math.min(1, Math.max(0, ahora - desde) / ms) : 1;
        f(t);
        pintar();
        if (t < 1) requestAnimationFrame(cuadro);
        else listo();
      };
      requestAnimationFrame(cuadro);
    });

  const salir = async (puesto: string) => {
    const largo = m.alto / m.ancho;
    papel!.otro(cuantas++);
    hay = { puesto, sellada: false };
    imprimirHoja(puesto, 0);
    Object.assign(pose, { arrugas: 0.1, pliegue: 0, giro: 0, dx: 0, dy: -largo, ranura: true });
    lienzo.dataset.hace = "sale";
    avisar.imprime(true);
    await mover(SALE, (t) => {
      const p = t * TIRONES;
      pose.dy = -largo * (1 - Math.min(1, (Math.floor(p) + suave(Math.min(1, (p % 1) * 1.7))) / TIRONES));
    });
    pose.ranura = false;
    avisar.imprime(false);
    await mover(ESPERA, () => {});
  };
  const sellar = async () => {
    const { arrugas } = pose;
    lienzo.dataset.hace = "sella";
    await mover(SELLO, (t) => {
      imprimirHoja(hay.puesto!, Math.max(0.02, frena(t)));
      // El golpe del sello la sacude.
      pose.arrugas = arrugas + (EN_REPOSO - arrugas) * t + 0.22 * Math.sin(t * Math.PI);
    });
    hay.sellada = true;
  };
  const tirar = async () => {
    const { arrugas } = pose;
    const largo = m.alto / m.ancho;
    lienzo.dataset.hace = "arruga";
    await mover(ARRUGA, (t) => {
      pose.arrugas = arrugas + (1 - arrugas) * frena(Math.min(1, t * 1.8));
      pose.pliegue = suave(t);
      pose.giro = 0.9 * t * t;
      pose.dy = -0.05 * Math.sin(t * Math.PI);
    });
    await mover(CAE, (t) => {
      pose.dy = -0.16 * Math.sin(Math.min(1, t * 2) * Math.PI) + (largo * 0.5 + 1.1) * t * t;
      pose.dx = 0.22 * t;
      pose.giro = 0.9 + 4 * t;
    });
    hay = { puesto: null, sellada: false };
    pintar();
  };
  const andar = async () => {
    if (andando || !papel) return;
    andando = true;
    while (vive && meta.puesto && (meta.puesto !== hay.puesto || (meta.sellada && !hay.sellada))) {
      if (meta.puesto === hay.puesto) await sellar();
      else if (hay.puesto) await tirar();
      else await salir(meta.puesto);
    }
    lienzo.dataset.hace = hay.sellada ? "sellada" : "";
    andando = false;
  };

  const ro = new ResizeObserver(medir);
  const alPerderse = () => avisar.falla();
  lienzo.addEventListener("webglcontextlost", alPerderse);
  (async () => {
    // Sólo la letra de cada una y no las de repuesto, que en algunos sistemas no están. Si no llega, se imprime con la que haya.
    const cargar = (estilo: string, familias: string) => document.fonts.load(`${estilo} ${familias.split(",")[0]}`).catch(() => {});
    const [listo] = await Promise.all([crearPapel(gl, hoja), cargar("900 40px", letras.texto), cargar("italic 900 40px", letras.texto), cargar("500 20px", letras.mono)]);
    if (!vive) return;
    if (!listo) return avisar.falla();
    papel = listo;
    papel.otro(0);
    medir();
    ro.observe(inicio);
    ro.observe(lugar);
    await andar();
  })().catch(() => vive && avisar.falla());

  return {
    mostrar(comanda: Comanda) {
      meta = comanda;
      andar().catch(() => vive && avisar.falla());
    },
    terminar() {
      vive = false;
      ro.disconnect();
      lienzo.removeEventListener("webglcontextlost", alPerderse);
    },
  };
}
export type EscenaDeLaComanda = NonNullable<ReturnType<typeof crearEscenaDeLaComanda>>;
