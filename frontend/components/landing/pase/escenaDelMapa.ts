import {
  acercar,
  andar,
  caminoPor,
  curva,
  encuadrar,
  enElCamino,
  enPantalla,
  entreCamaras,
  girar,
  mezcla,
  suave,
  tope,
  tramo,
  type Caja,
  type Camara,
  type Punto,
} from "./camara";
import { CAMINOS } from "./datos";
import type { Lado } from "./estadoLado";
import type { Encima, Mapa, Tarjeta } from "./mapa";

/** Lo que `MapaEnVivo` le pide a la escena. `salida` cambia cada vez que alguien sale a caminar, aunque sea la misma persona. */
export type Momento = {
  lado: Lado;
  paso: 0 | 1 | 2;
  va: number | null;
  salida: number;
  /** Hay un aviso arriba: se deja ese lugar. */
  aviso: boolean;
  /** La tarjeta ya ocupa la pantalla. Antes de eso el mapa se ve quieto y lo mueve el scroll (`globals.css`). */
  abierta: boolean;
};

const IDA = CAMINOS.map((c) => caminoPor(c.puntos));
const VUELTA = CAMINOS.map((c) => caminoPor([...c.puntos].reverse()));
/** La puerta de tu bar, que del otro lado es donde está quien trabaja. */
const BAR = CAMINOS[0].puntos.at(-1)!;

/** En milisegundos: lo que tarda el cambio de lado, en dibujarse el camino, en salir y en llegar, viva donde viva. */
const CAMBIO = 980;
const SE_TRAZA = 450;
const SALE = 350;
const ANDA = 2650;
/** Lo que duran los anillos del pedido. */
const ONDA = 1900;

/**
 * La parte de `MapaEnVivo` que se mueve cuadro por cuadro: la cámara, quien camina, las marcas paradas sobre el mapa y el
 * cambio de lado. React decide qué se cuenta; esto, dónde cae cada cosa. Las marcas son botones y textos de la página: acá
 * sólo se les dice el lugar (`--px`, `--py`). Al cambiar de lado, el mapa de día es la tarjeta: se achica hasta el lugar de
 * quien trabaja y deja ver el de noche, sobre las mismas calles; a la vuelta, crece (Julieta, 2026-12-23).
 */
export function crearEscena(caja: HTMLElement, avisar: { faltan: (minutos: number) => void; llego: () => void }) {
  const marca = (nombre: string) => caja.querySelector<HTMLElement>(`[data-marca="${nombre}"]`)!;
  const lienzo = caja.querySelector("canvas")!;
  /** Lo que se ve de la escena, con la barra del navegador o sin ella. */
  const hoja = caja.querySelector<HTMLElement>(".pase-mapa-encima")!;
  const [panel, credito, aviso, bar, vos, metros, avance] = ["panel", "credito", "aviso", "bar", "vos", "metros", "avance"].map(marca);
  const sellos = { local: marca("sello-local"), trabajo: marca("sello-trabajo") };
  const caras = IDA.map((_, i) => marca(`cara-${i}`));
  const turnos = IDA.map((_, i) => marca(`turno-${i}`));
  const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");

  let momento: Momento = { lado: "local", paso: 0, va: null, salida: 0, aviso: false, abierta: false };
  let mapa: Mapa | null = null;
  let [ancho, alto, foto] = [0, 0, 0];
  /** Lo que queda del mapa sin el encabezado ni el panel. */
  let zona: Caja = [0, 0, 0, 0];
  let tapado: Caja[] = [];
  let panelEn = 0;
  let movida: Animation | undefined;
  /** Lo que ocupan, en píxeles: el aviso con su aire, un pin, el crédito, un nombre debajo del punto y medio nombre a cada costado. */
  let [avisoAlto, pinAlto, creditoAlto, nombreAlto, costado] = [0, 0, 0, 0, 0];
  let entera: Camara = { x: 0, y: 0, z: 1, ox: 0, oy: 0 };
  let camara = { ...entera };
  let vel: Camara = { x: 0, y: 0, z: 0, ox: 0, oy: 0 };
  // Cuánto se ve el mapa de día: 1, todo; 0, nada.
  let [dia, diaDesde, diaHasta] = [1, 1, 1];
  let cambioEn = 0;
  let camaraDesde: Camara | null = null;
  let [salio, andado, trazado, llego, faltan] = [0, 0, 0, false, 0];
  let rumbo: number | null = null;
  let ondaEn = -Infinity;
  let [cuadro, ultimo] = [0, 0];
  let [cerca, aLaVista, viva] = [false, false, true];

  const pedir = () => {
    if (viva && cerca) cuadro ||= requestAnimationFrame(pintar);
  };

  const objetivo = (): Camara => {
    const { lado, paso, va } = momento;
    if (va === null) return entera;
    const camino = (lado === "local" ? IDA : VUELTA)[va];
    const [x0, y0, x1, y1] = zona;
    const fin = camino.puntos.at(-1)!;
    // En un monitor muy ancho se acerca más: los datos del barrio terminan.
    const cerquita = Math.max(1, ancho / 2300);
    if (llego) return { x: fin[0], y: fin[1], z: 1.25 * cerquita, ox: (x0 + x1) / 2, oy: y0 + Math.max((y1 - y0) * 0.6, foto + 66) };
    // Los dos a la vista, quien viene y a dónde va: mientras se acerca, el mapa se acerca con él.
    const desde = paso === 2 ? enElCamino(camino, camino.largo * andado).p : camino.puntos[0];
    // Arriba, lugar para lo que está parado ahí (un pin, la cara o el punto) y para el aviso, desde que se elige hasta que
    // se va. Abajo, para el nombre: una cara no lo tiene.
    const subiendo = desde[1] > fin[1];
    const local = lado === "local";
    const arriba = (paso === 1 || momento.aviso ? avisoAlto : 8) + (subiendo ? pinAlto + 8 : local ? foto + 22 : 24);
    const abajo = creditoAlto + (local && subiendo ? 12 : nombreAlto);
    return encuadrar([desde, fin], zona, { arriba, abajo, lado: local ? foto / 2 + 22 : Math.min(costado, (x1 - x0) * 0.3) }, 1.35 * cerquita);
  };

  /** De una tarjeta de ese lado a la pantalla entera, siempre con sus puntas. */
  const tarjeta = (x: number, [cx, cy]: Punto): Tarjeta => ({
    x: mezcla(cx, ancho / 2, x),
    y: mezcla(cy, alto / 2, x),
    ancho: mezcla(foto, ancho, x),
    alto: mezcla(foto, alto, x),
    punta: mezcla(foto * 0.22, 30, tramo(0, 0.35, x)) * (1 - tramo(0.84, 1, x)),
  });
  const poner = (el: HTMLElement, [x, y]: Punto) => {
    el.style.setProperty("--px", `${x.toFixed(1)}px`);
    el.style.setProperty("--py", `${y.toFixed(1)}px`);
  };

  function pintar(ahora: number) {
    cuadro = 0;
    if (!ancho) return;
    const quieto = menosMovimiento.matches;
    const dt = Math.min(50, ahora - ultimo || 16);
    ultimo = ahora;
    const { lado, paso, va, abierta } = momento;
    const local = lado === "local";
    const camino = va === null ? null : (local ? IDA : VUELTA)[va];
    const camina = camino !== null && paso === 2;
    let sigue = false;

    let cambia = 1;
    if (dia !== diaHasta) {
      cambia = tramo(0, CAMBIO, ahora - cambioEn);
      dia = cambia === 1 ? diaHasta : mezcla(diaDesde, diaHasta, curva(cambia));
      sigue = true;
    }

    if (camina && !llego) {
      const { minutos, metros: total } = CAMINOS[va!];
      const ms = ahora - salio;
      // Sin movimiento, a mitad de camino: se entiende igual.
      trazado = quieto ? 1 : suave(tramo(0, SE_TRAZA, ms));
      andado = quieto ? 0.5 : andar(tramo(SALE, SALE + ANDA, ms));
      const quedan = Math.max(1, Math.ceil(minutos * (1 - andado) - 1e-6));
      if (quedan !== faltan) avisar.faltan((faltan = quedan));
      metros.textContent = String(Math.max(10, Math.round((total * (1 - andado)) / 10) * 10));
      avance.style.setProperty("--avance", andado.toFixed(4));
      if (andado >= 1) {
        llego = true;
        avisar.llego();
      }
      sigue ||= !quieto;
    }

    if (!abierta) {
      camara = { ...entera };
      vel = { x: 0, y: 0, z: 0, ox: 0, oy: 0 };
    } else if (quieto) camara = { ...objetivo() };
    else if (camaraDesde) {
      camara = entreCamaras(camaraDesde, entera, curva(cambia));
      if (cambia === 1) camaraDesde = null;
      sigue = true;
    } else sigue = acercar(camara, vel, objetivo(), dt) || sigue;

    // Las marcas, paradas sobre el mapa.
    const en = (p: Punto) => enPantalla(camara, p);
    const donde = camino && camina ? enElCamino(camino, camino.largo * andado) : null;
    const [px, py] = en(BAR);
    const estorbosDia: Caja[] = [...tapado, [px - 34, py - 54, px + 34, py + 36]];
    const estorbosNoche: Caja[] = [...tapado];
    poner(bar, [px, py]);
    caras.forEach((cara, i) => {
      const [x, y] = en(local && donde && va === i ? donde.p : IDA[i].puntos[0]);
      poner(cara, [x, y - foto / 2 - 16]);
      estorbosDia.push([x - foto / 2 - 4, y - foto - 20, x + foto / 2 + 4, y + 2]);
    });
    const yo = en(!local && donde ? donde.p : BAR);
    poner(vos, yo);
    vos.style.opacity = !local && dia < 0.12 && !(donde && andado > 0.9) ? "1" : "0";
    estorbosNoche.push([yo[0] - 30, yo[1] - 14, yo[0] + 30, yo[1] + 36]);
    turnos.forEach((turno, i) => {
      const p = en(IDA[i].puntos[0]);
      poner(turno, p);
      const suyo = va === i && camina;
      if (va === null || va === i) estorbosNoche.push(suyo ? [p[0] - 84, p[1] - 44, p[0] + 84, p[1] + 34] : [p[0] - 48, p[1] - 46, p[0] + 48, p[1] + 4]);
    });
    if (camino) {
      const [x, y] = local && donde ? en(donde.p) : en(camino.puntos.at(-1)!);
      poner(sellos[lado], local ? [x + foto * 0.34, y - foto - 20] : [x, y - pinAlto - 10]);
    }

    const forma = dia > 0 && dia < 1 ? tarjeta(dia, en(BAR)) : null;
    if (forma) {
      const [w, h] = [forma.ancho / 2, forma.alto / 2];
      const lados = [forma.y - h, ancho - forma.x - w, alto - forma.y - h, forma.x - w].map((n) => `${n.toFixed(1)}px`);
      caja.style.setProperty("--tarjeta", `inset(${lados.join(" ")} round ${forma.punta.toFixed(1)}px)`);
    } else if (dia) caja.style.removeProperty("--tarjeta");
    else caja.style.setProperty("--tarjeta", "inset(50%)");

    if (donde) rumbo = girar(rumbo ?? donde.rumbo, donde.rumbo, 1 - Math.exp(-dt / 45));
    if (mapa) {
      const onda = (ahora - ondaEn) / 1000;
      if (onda * 1000 < ONDA) sigue = true;
      const encima = (de: Lado): Encima => ({
        onda: de === lado ? onda : Infinity,
        centro: BAR,
        ruta: de === lado && camino && donde ? { camino, andado: camino.largo * andado, hasta: camino.largo * Math.max(andado, trazado), llego } : undefined,
        punto: llego && de === lado ? undefined : de === lado && donde ? { p: donde.p, rumbo } : de === "trabajo" ? { p: BAR, rumbo: null } : undefined,
      });
      // El punto de quien trabaja late mientras se lo mira.
      if (!local && !llego && !quieto) sigue = true;
      const reloj = quieto ? 0 : ahora;
      // Antes de verse, los nombres entran de una.
      const paso = aLaVista && !quieto ? dt : 1000;
      if (dia < 1) sigue = mapa.pintar("noche", camara, estorbosNoche, encima("trabajo"), reloj, paso, null) || sigue;
      if (dia > 0) sigue = mapa.pintar("dia", camara, estorbosDia, encima("local"), reloj, paso, forma) || sigue;
    }
    if (sigue && aLaVista) pedir();
  }

  /** Su alto depende del ancho que le toca y de lo que dice, que cambia con cada persona. */
  function medirAviso() {
    avisoAlto = aviso.offsetTop + aviso.offsetHeight - zona[1] + 18;
  }

  function medir() {
    movida?.cancel();
    const marco = caja.getBoundingClientRect();
    ancho = caja.clientWidth;
    alto = hoja.offsetHeight;
    if (!ancho || !alto) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const enCaja = (el: HTMLElement): Caja => {
      const r = el.getBoundingClientRect();
      return [r.left - marco.left, r.top - marco.top, r.right - marco.left, r.bottom - marco.top];
    };
    const p = enCaja(panel);
    // En una pantalla horizontal el panel va a la izquierda (`globals.css`); si no, abajo.
    const deCostado = getComputedStyle(caja).getPropertyValue("--de-costado");
    zona = deCostado ? [p[2], 4 * rem, ancho, alto] : [0, 4 * rem, ancho, p[1]];
    // En el celular, cuando la barra del navegador aparece o se esconde, el panel la acompaña sin saltar.
    const corre = panelEn - panel.offsetTop;
    panelEn = panel.offsetTop;
    if (aLaVista && !deCostado && !menosMovimiento.matches && Math.abs(corre) > 8) movida = panel.animate({ translate: [`0 ${corre}px`, "0 0"] }, { duration: 300, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    caja.style.setProperty("--abajo", `${(alto - zona[3]).toFixed(1)}px`);
    tapado = [p, enCaja(credito), [0, 0, ancho, 4 * rem]];
    const [w, h] = [zona[2] - zona[0], zona[3] - zona[1]];
    foto = tope(46, Math.min(w * 0.155, h * 0.15), 84);
    const nombre = bar.lastElementChild as HTMLElement;
    pinAlto = tope(2 * rem, foto * 0.62, 3 * rem) * 1.26;
    creditoAlto = zona[3] - tapado[1][1] + 2;
    nombreAlto = nombre.offsetHeight + 15;
    // El nombre más largo es «Cantina Don Ernesto».
    costado = parseFloat(getComputedStyle(nombre).fontSize) * 5.1 + 6;
    entera = encuadrar([...IDA.map((c) => c.puntos[0]), BAR], zona, { arriba: foto + 30, abajo: creditoAlto + 12, lado: Math.max(foto / 2 + 14, turnos[0].offsetWidth / 2 + 8) }, 1.6);
    caja.style.setProperty("--foto", `${foto.toFixed(1)}px`);
    caja.style.setProperty("--medio", `${((zona[0] + zona[2]) / 2).toFixed(1)}px`);
    caja.style.setProperty("--cabe", `${(w - 24).toFixed(1)}px`);
    medirAviso();
    if (!camara.x) camara = { ...entera };
    // El dibujo sigue debajo de la barra del navegador, que en el celular se esconde al bajar (`--sobra`).
    mapa?.medir(ancho, lienzo.offsetHeight);
    // Cambiar el tamaño borra el dibujo: se rehace ya, sin esperar un cuadro en blanco.
    cancelAnimationFrame(cuadro);
    pintar(performance.now());
  }

  const ro = new ResizeObserver(medir);
  ro.observe(caja);
  ro.observe(hoja);
  ro.observe(panel);
  const acercarse = new IntersectionObserver(
    (entradas) => {
      if (!entradas.some((e) => e.isIntersecting)) return;
      acercarse.disconnect();
      cerca = true;
      // Sin el dibujo (sin conexión, o un navegador que no da el `canvas`) las marcas y el panel cuentan lo mismo sobre el
      // fondo liso.
      import("./mapa")
        .then(({ crearMapa }) => {
          if (!viva) return;
          mapa = crearMapa(lienzo);
          medir();
        })
        .catch(() => {});
      pedir();
    },
    { rootMargin: "150% 0px" }
  );
  acercarse.observe(caja);
  const mirar = new IntersectionObserver((entradas) => {
    aLaVista = entradas[entradas.length - 1].isIntersecting;
    if (aLaVista) pedir();
  });
  mirar.observe(caja);
  medir();

  return {
    poner(nuevo: Momento) {
      const antes = momento;
      momento = nuevo;
      medirAviso();
      const ahora = performance.now();
      if (nuevo.lado !== antes.lado) {
        diaHasta = nuevo.lado === "local" ? 1 : 0;
        // Cerrado o sin movimiento, el lado cambia de una.
        if (!nuevo.abierta || menosMovimiento.matches) dia = diaHasta;
        else {
          diaDesde = dia;
          cambioEn = ahora;
          camaraDesde = { ...camara };
          vel = { x: 0, y: 0, z: 0, ox: 0, oy: 0 };
        }
      }
      if (!nuevo.abierta) {
        dia = diaHasta;
        camaraDesde = null;
        ondaEn = -Infinity;
      }
      if (nuevo.paso < 2 || nuevo.salida !== antes.salida) {
        [salio, andado, trazado, llego, faltan] = [ahora, 0, 0, false, 0];
        rumbo = null;
      }
      pedir();
    },
    /** Sale el pedido: los anillos llegan a la gente. */
    onda() {
      if (menosMovimiento.matches) return;
      ondaEn = performance.now();
      pedir();
    },
    terminar() {
      viva = false;
      cancelAnimationFrame(cuadro);
      ro.disconnect();
      acercarse.disconnect();
      mirar.disconnect();
    },
  };
}
export type Escena = ReturnType<typeof crearEscena>;
