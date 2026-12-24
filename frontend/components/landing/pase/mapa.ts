import barrio from "./barrio.json";
import { enElCamino, enPantalla, parteDelCamino, tramo, type Caja, type Camara, type Camino, type Punto } from "./camara";

/**
 * El dibujo del mapa de `MapaEnVivo`: Palermo visto desde arriba, en un `canvas`. Las calles, las plazas, los edificios y
 * los comercios son los reales (`barrio.json`, de OpenStreetMap: el crédito tiene que quedar a la vista); se dibujan acá
 * para poder acercarse sin que nada se ponga borroso y para pasar del día a la noche con la forma de una tarjeta. Se baja
 * recién cuando alguien está por llegar (`escenaDelMapa.ts`).
 */
export type Momento = "dia" | "noche";
export type Encima = {
  /** Los segundos desde que salió el pedido, y desde dónde: los anillos que llegan a la gente. */
  onda: number;
  centro: Punto;
  /** Por dónde va quien camina, cuánto anduvo y hasta dónde se dibuja lo que falta. */
  ruta?: { camino: Camino; andado: number; hasta: number; llego: boolean };
  /** El punto que avanza, con el haz hacia donde mira. */
  punto?: { p: Punto; rumbo: number | null };
};
export type Tarjeta = { x: number; y: number; ancho: number; alto: number; punta: number };

const COLORES = {
  dia: {
    suelo: "#ffffff",
    calle: "#e3e8ed",
    avenida: "#cbd5df",
    senda: "#eef1f4",
    via: "#d5dae0",
    parque: "#d2f1d9",
    cancha: "#c0eacb",
    agua: "#a6dcec",
    techo: "#f3f5f7",
    nombre: "#65707c",
    nombreAvenida: "#47515d",
    nombrePlaza: "#2c8549",
    lugar: "#a3afbb",
    andado: "#bcc4cd",
  },
  noche: {
    suelo: "#121316",
    calle: "#363b43",
    avenida: "#525c69",
    senda: "#212429",
    via: "#3c4148",
    parque: "#173a25",
    cancha: "#1e462f",
    agua: "#123c4c",
    techo: "#282c32",
    nombre: "#b1b9c3",
    nombreAvenida: "#dde3ea",
    nombrePlaza: "#79cf97",
    lugar: "#69737f",
    andado: "#565e69",
  },
};
const TOMATE = "#d63b22";
const tomate = (cuanto: number) => `rgba(214, 59, 34, ${cuanto.toFixed(3)})`;

/** Los comercios: tenedor, café, copa, bolsa y colectivo. */
const DIBUJOS: Record<string, string> = {
  r: "M5.2 3v3.6M7 3v3.6M5.2 6.6h1.8M6.1 6.6V13M10.4 13V3c-1.5.7-1.9 2.6-1.9 4.6h1.9",
  c: "M4 5h6.6v3.6A2.6 2.6 0 0 1 8 11.2H6.6A2.6 2.6 0 0 1 4 8.6zM10.6 6h1a1.2 1.2 0 0 1 0 2.6h-1M4 13h6.6",
  b: "M4 3.6h8L8 8zM8 8v4.6M6 12.7h4",
  s: "M4 6h8l-.6 6.6H4.6zM6 6a2 2 0 0 1 4 0",
  t: "M4.6 3.6h6.8v7H4.6zM4.6 7.6h6.8M6 10.6v1.6M10 10.6v1.6",
};

/** Muchas líneas en un solo trazo. Cada una viene como `[x, y, x, y…]`. */
const trazar = (lineas: number[][], cerradas = false) => {
  const trazo = new Path2D();
  for (const l of lineas) {
    trazo.moveTo(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) trazo.lineTo(l[i], l[i + 1]);
    if (cerradas) trazo.closePath();
  }
  return trazo;
};

type Rotulo = {
  texto: string;
  renglones: string[];
  tipo: "calle" | "avenida" | "plaza";
  p: Punto;
  giro: number;
  /** Los redondeles que lo cubren, desde su centro: con ellos se mira que no pise nada. Se miden con la letra ya cargada. */
  cubre: Punto[] | null;
  ve: Record<Momento, number>;
};
const LETRA = { calle: [500, 12], avenida: [600, 13], plaza: [600, 12] } as const;
/** Cada cuánto se repite el nombre de una calle, y lo mínimo entre dos iguales. */
const CADA = 185;

function rotulos(): Rotulo[] {
  const todos: Rotulo[] = [];
  const ve = () => ({ dia: 0, noche: 0 });
  for (const [texto, x, y] of barrio.plazas as [string, number, number][]) {
    const corte = texto.lastIndexOf(" ");
    todos.push({ texto, renglones: texto.length > 15 ? [texto.slice(0, corte), texto.slice(corte + 1)] : [texto], tipo: "plaza", p: [x, y], giro: 0, cubre: null, ve: ve() });
  }
  for (const [texto, avenida, ...linea] of barrio.nombres as [string, number, ...number[]][]) {
    const puntos: Punto[] = [];
    for (let i = 0; i < linea.length; i += 2) puntos.push([linea[i], linea[i + 1]]);
    const largos = puntos.slice(1).map((p, i) => Math.hypot(p[0] - puntos[i][0], p[1] - puntos[i][1]));
    const largo = largos.reduce((a, b) => a + b, 0);
    if (largo < 60) continue;
    const en = (s: number): Punto => {
      let i = 0;
      while (i < largos.length - 1 && s > largos[i]) s -= largos[i++];
      const x = s / (largos[i] || 1);
      return [puntos[i][0] + (puntos[i + 1][0] - puntos[i][0]) * x, puntos[i][1] + (puntos[i + 1][1] - puntos[i][1]) * x];
    };
    for (let s = largo < CADA ? largo / 2 : CADA * 0.42; s < largo - 25; s += CADA) {
      const [a, p, b] = [en(Math.max(0, s - 24)), en(s), en(Math.min(largo, s + 24))];
      if (todos.some((r) => r.texto === texto && Math.hypot(r.p[0] - p[0], r.p[1] - p[1]) < 120)) continue;
      let giro = Math.atan2(b[1] - a[1], b[0] - a[0]);
      // Que nunca se lea cabeza abajo.
      if (giro > Math.PI / 2) giro -= Math.PI;
      if (giro <= -Math.PI / 2) giro += Math.PI;
      todos.push({ texto, renglones: [texto], tipo: avenida ? "avenida" : "calle", p, giro, cubre: null, ve: ve() });
    }
  }
  return todos;
}

const adentro = ([x, y]: Punto, [x0, y0, x1, y1]: Caja, aire: number) => x > x0 - aire && x < x1 + aire && y > y0 - aire && y < y1 + aire;

export function crearMapa(lienzo: HTMLCanvasElement) {
  const pincel = lienzo.getContext("2d", { alpha: false });
  if (!pincel) throw new Error("Este navegador no da el canvas");
  const L: CanvasRenderingContext2D = pincel;
  let ancho = 0;
  let alto = 0;
  let puntos = 1;
  const zonas = (["parques", "canchas", "agua"] as const).map((k) => trazar(barrio[k], true));
  const edificios = trazar(barrio.edificios, true);
  const calles = trazar(barrio.calles);
  const avenidas = trazar(barrio.avenidas);
  const sendas = trazar(barrio.sendas);
  const vias = trazar(barrio.vias);
  const nombres = rotulos();
  const lugares = (barrio.lugares as [string, number, number][]).map(([tipo, x, y]) => ({ dibujo: new Path2D(DIBUJOS[tipo]), p: [x, y] as Punto, ve: { dia: 0, noche: 0 } }));
  const familia = getComputedStyle(lienzo).fontFamily;
  const letra = (tipo: Rotulo["tipo"]) => `${LETRA[tipo][0]} ${LETRA[tipo][1]}px ${familia}`;

  const cubrir = (r: Rotulo): Punto[] => {
    L.font = letra(r.tipo);
    const medio = Math.max(...r.renglones.map((t) => L.measureText(t).width)) / 2 + 5;
    const [cos, sen, puntas] = [Math.cos(r.giro), Math.sin(r.giro), Math.max(1, medio - 6)];
    const cuantos = Math.ceil((2 * puntas) / 13);
    return Array.from({ length: cuantos + 1 }, (_, i) => {
      const s = -puntas + (2 * puntas * i) / cuantos;
      return [cos * s, sen * s];
    });
  };
  // Si la letra de la página llega tarde, los nombres se vuelven a medir.
  document.fonts?.ready.then(() => nombres.forEach((r) => (r.cubre = null)));

  const anillo = ([x, y]: Punto, radio: number) => {
    L.beginPath();
    L.arc(x, y, radio, 0, Math.PI * 2);
  };
  const linea = (l: readonly Punto[]) => {
    L.beginPath();
    l.forEach(([x, y], i) => (i ? L.lineTo(x, y) : L.moveTo(x, y)));
  };

  /** En las medidas del barrio: los anillos del pedido, el camino y el punto que avanza. */
  const pintarEncima = ({ onda, centro, ruta, punto }: Encima, z: number, color: (typeof COLORES)["dia"], ahora: number) => {
    for (const desde of [0, 0.55, 1.1]) {
      const x = tramo(desde, desde + 2.1, onda);
      if (x <= 0 || x >= 1) continue;
      anillo(centro, 470 * (1 - (1 - x) ** 2.4));
      L.fillStyle = tomate(0.13 * (1 - x));
      L.fill();
      L.strokeStyle = tomate(0.75 * (1 - x));
      L.lineWidth = 2 / z;
      L.stroke();
    }
    if (ruta) {
      const { camino, andado, hasta, llego } = ruta;
      const grosor = 9.5 / z;
      const raya = (desde: number, fin: number, ancho: number, tinta: string) => {
        if (fin - desde < 0.5) return;
        linea(parteDelCamino(camino, desde, fin));
        L.strokeStyle = tinta;
        L.lineWidth = ancho;
        L.stroke();
      };
      raya(0, andado, grosor * 0.72, color.andado);
      raya(andado, hasta, grosor * 1.5, color.suelo);
      raya(andado, hasta, grosor, TOMATE);
      // De cerca, unas flechitas que corren hacia donde hay que ir.
      if (!llego && z > 0.8) {
        const cada = 26;
        const lado = grosor * 0.25;
        L.strokeStyle = "#fff";
        L.lineWidth = 2 / z;
        for (let s = andado + 14 + (((ahora / 1000) * 34) % cada); s < hasta - 10 && s < andado + 420; s += cada) {
          const { p, rumbo } = enElCamino(camino, s);
          const [u, v] = [Math.cos(rumbo) * lado, Math.sin(rumbo) * lado];
          L.globalAlpha = 0.92 * tramo(andado + 10, andado + 34, s) * tramo(hasta - 6, hasta - 40, s);
          linea([
            [p[0] - u * 0.7 - v, p[1] - v * 0.7 + u],
            [p[0] + u * 0.5, p[1] + v * 0.5],
            [p[0] - u * 0.7 + v, p[1] - v * 0.7 - u],
          ]);
          L.stroke();
        }
        L.globalAlpha = 1;
      }
    }
    if (punto) {
      const { p, rumbo } = punto;
      const late = (ahora % 1900) / 1900;
      anillo(p, (9 + 24 * late) / z);
      L.fillStyle = tomate(0.3 * (1 - late));
      L.fill();
      if (rumbo !== null) {
        const largo = 46 / z;
        const haz = L.createRadialGradient(p[0], p[1], 0, p[0], p[1], largo);
        haz.addColorStop(0, tomate(0.55));
        haz.addColorStop(1, tomate(0));
        L.beginPath();
        L.moveTo(p[0], p[1]);
        L.arc(p[0], p[1], largo, rumbo - 0.55, rumbo + 0.55);
        L.closePath();
        L.fillStyle = haz;
        L.fill();
      }
      for (const [radio, tinta] of [[12, "rgba(20, 24, 30, 0.18)"], [10.5, "#fff"], [7.2, TOMATE]] as const) {
        anillo(p, radio / z);
        L.fillStyle = tinta;
        L.fill();
      }
    }
  };

  /**
   * Dibuja el barrio de día o de noche. `estorbos` son los lugares de la pantalla donde no puede ir un nombre: las caras, el
   * panel, los pines. Con `tarjeta` pinta sólo adentro de esa forma. Dice si algún nombre está a medio aparecer.
   */
  function pintar(momento: Momento, camara: Camara, estorbos: readonly Caja[], encima: Encima, ahora: number, dt: number, tarjeta: Tarjeta | null) {
    const color = COLORES[momento];
    const { z } = camara;
    const pantalla = () => L.setTransform(puntos, 0, 0, puntos, 0, 0);
    L.save();
    pantalla();
    if (tarjeta) {
      const { x, y, ancho: w, alto: h, punta } = tarjeta;
      L.beginPath();
      if (L.roundRect) L.roundRect(x - w / 2, y - h / 2, w, h, punta);
      else L.rect(x - w / 2, y - h / 2, w, h);
      L.clip();
    }
    L.fillStyle = color.suelo;
    L.fillRect(0, 0, ancho, alto);
    L.lineCap = L.lineJoin = "round";

    L.setTransform(puntos * z, 0, 0, puntos * z, puntos * (camara.ox - camara.x * z), puntos * (camara.oy - camara.y * z));
    [color.parque, color.cancha, color.agua].forEach((c, i) => {
      L.fillStyle = c;
      L.fill(zonas[i]);
    });
    L.fillStyle = color.techo;
    L.fill(edificios);
    for (const [trazo, tinta, grosor] of [[sendas, color.senda, 3.2], [calles, color.calle, 12.8], [vias, color.via, 2.6], [avenidas, color.avenida, 21]] as const) {
      L.strokeStyle = tinta;
      L.lineWidth = grosor;
      L.stroke(trazo);
    }
    pintarEncima(encima, z, color, ahora);
    pantalla();

    // Los nombres: primero los que ya estaban, para que no titilen, y ninguno encima de otra cosa.
    let sigue = false;
    const sube = dt / 220;
    const ocupado: { p: Punto; texto: string }[] = [];
    const mostrar = (que: { ve: Record<Momento, number> }, entra: boolean, baja: number) => {
      const quiere = entra ? 1 : 0;
      if (que.ve[momento] !== quiere) {
        que.ve[momento] = entra ? Math.min(1, que.ve[momento] + sube) : Math.max(0, que.ve[momento] - sube * baja);
        sigue = true;
      }
      return que.ve[momento] > 0.01;
    };
    const cerca = (a: Punto, b: Punto, cuanto: number) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 < cuanto * cuanto;
    const orden = { plaza: 0, avenida: 1, calle: 2 };
    const aLaVista = nombres
      .map((r) => ({ r, c: enPantalla(camara, r.p) }))
      .filter(({ r, c }) => {
        if (adentro(c, [0, 0, ancho, alto], 30)) return true;
        r.ve[momento] = 0;
        return false;
      })
      .sort((a, b) => Number(b.r.ve[momento] > 0.02) - Number(a.r.ve[momento] > 0.02) || orden[a.r.tipo] - orden[b.r.tipo]);
    L.textAlign = "center";
    L.textBaseline = "middle";
    for (const { r, c } of aLaVista) {
      r.cubre ??= cubrir(r);
      const cubre = r.cubre.map(([x, y]): Punto => [c[0] + x, c[1] + y]);
      const entra =
        (z > 0.42 || r.tipo !== "calle") &&
        cubre.every((p) => p[0] > 4 && p[0] < ancho - 4 && p[1] < alto && !estorbos.some((e) => adentro(p, e, 9)) && !ocupado.some((o) => cerca(o.p, p, o.texto === r.texto ? 90 : 17)));
      if (entra) cubre.forEach((p) => ocupado.push({ p, texto: r.texto }));
      if (!mostrar(r, entra, 1.6)) continue;
      const px = LETRA[r.tipo][1];
      L.save();
      L.translate(c[0], c[1]);
      L.rotate(r.giro);
      L.globalAlpha = r.ve[momento];
      L.font = letra(r.tipo);
      L.strokeStyle = color.suelo;
      L.lineWidth = 3.6;
      L.fillStyle = r.tipo === "plaza" ? color.nombrePlaza : r.tipo === "avenida" ? color.nombreAvenida : color.nombre;
      r.renglones.forEach((t, i) => {
        const y = (i - (r.renglones.length - 1) / 2) * px * 1.12;
        L.strokeText(t, 0, y);
        L.fillText(t, 0, y);
      });
      L.restore();
    }
    // De cerca aparecen los comercios.
    const seVen = tramo(0.62, 0.92, z);
    if (seVen)
      for (const l of lugares) {
        const c = enPantalla(camara, l.p);
        if (!adentro(c, [0, 0, ancho, alto], 12)) continue;
        if (!mostrar(l, !estorbos.some((e) => adentro(c, e, 10)) && !ocupado.some((o) => cerca(o.p, c, 22)), 2)) continue;
        L.save();
        L.translate(c[0], c[1]);
        L.globalAlpha = seVen * l.ve[momento];
        L.fillStyle = color.lugar;
        anillo([0, 0], 9.5);
        L.fill();
        L.translate(-8, -8);
        L.strokeStyle = color.suelo;
        L.lineWidth = 1.25;
        L.stroke(l.dibujo);
        L.restore();
      }
    L.restore();
    return sigue;
  }

  /** El tamaño, en píxeles de la página. En una pantalla enorme pierde un poco de definición antes que fluidez. */
  function medir(w: number, h: number) {
    ancho = w;
    alto = h;
    puntos = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(6e6 / (w * h)));
    lienzo.width = Math.round(w * puntos);
    lienzo.height = Math.round(h * puntos);
  }

  return { pintar, medir };
}
export type Mapa = ReturnType<typeof crearMapa>;
