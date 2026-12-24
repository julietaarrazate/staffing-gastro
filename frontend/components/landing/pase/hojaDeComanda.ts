import { PEDIDOS } from "./datos";

/** Los puntos de la hoja a lo ancho. El alto sale del lugar que hay: `lugar` es alto sobre ancho. */
const ANCHO = 760;
/** Desde este alto entran los números grandes, uno debajo del otro; con menos (una ventana baja), van en un renglón. */
const ALTA = 1.04;

export type Letras = { texto: string; mono: string; papel: string; sello: string };

/** Lo que imprime la comandera, dibujado en un lienzo 2D: es lo que después se arruga (`papel.ts`). `sello`, de 0 a 1, cuánto cayó «¡Oído!». */
export function dibujarHoja(lienzo: HTMLCanvasElement, puesto: string, lugar: number, letras: Letras, sello = 0) {
  const alto = Math.round(ANCHO * lugar);
  if (lienzo.width !== ANCHO || lienzo.height !== alto) Object.assign(lienzo, { width: ANCHO, height: alto });
  const c = lienzo.getContext("2d")!;
  const pedido = PEDIDOS[puesto];
  const [, dia, desde, hasta] = /^(.+), de (\d+) a (\d+) h$/.exec(pedido.cuando)!;
  const mono = (t: number) => `500 ${t}px ${letras.mono}`;
  /** El texto en la letra grande, achicado hasta que entre en `max`. Devuelve lo que ocupó. */
  const grande = (texto: string, x: number, y: number, max: number, t: number) => {
    do {
      c.font = `900 ${t}px ${letras.texto}`;
      c.letterSpacing = `${-t * 0.035}px`;
      t -= 4;
    } while (c.measureText(texto).width > max);
    c.fillText(texto, x, y);
    return c.measureText(texto).width;
  };
  const chica = (texto: string, x: number, y: number, t: number) => {
    c.font = mono(t);
    c.letterSpacing = "0px";
    c.fillText(texto, x, y);
  };
  const aLaDerecha = (escribir: () => void) => {
    c.textAlign = "right";
    escribir();
    c.textAlign = "left";
  };
  const corte = (y: number) => {
    c.save();
    c.lineWidth = 3;
    c.setLineDash([13, 10]);
    c.beginPath();
    c.moveTo(52, y);
    c.lineTo(ANCHO - 52, y);
    c.stroke();
    c.restore();
  };

  c.clearRect(0, 0, ANCHO, alto);
  // El papel, con el borde de abajo cortado en dientes.
  c.fillStyle = letras.papel;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(ANCHO, 0);
  c.lineTo(ANCHO, alto - 22);
  for (let i = 0; i < 20; i++) {
    c.lineTo(ANCHO - ((i + 0.5) * ANCHO) / 20, alto);
    c.lineTo(ANCHO - ((i + 1) * ANCHO) / 20, alto - 22);
  }
  c.fill();

  c.fillStyle = c.strokeStyle = "#141212";
  c.textAlign = "left";
  const alta = lugar >= ALTA;
  const tope = alta ? 92 : 66;
  chica("Comanda, tu bar", 52, tope, 33);
  aLaDerecha(() => chica(dia, ANCHO - 52, tope, 33));
  corte(tope + (alta ? 36 : 30));
  if (alta) {
    // Entre la hoja más baja y la más larga, los renglones se reparten el lugar.
    const k = Math.min(1, (alto - ALTA * ANCHO) / (960 - ALTA * ANCHO));
    const y = (corta: number, larga: number) => corta + (larga - corta) * k;
    grande(pedido.puesto, 46, y(262, 300), ANCHO - 92, y(160, 186));
    const horas = y(452, 560);
    const ocupa = grande(desde, 46, horas, 300, y(196, 250));
    chica("a", 62 + ocupa, horas - 40, 44);
    grande(hasta, 118 + ocupa, horas, ANCHO - 160 - ocupa, y(196, 250));
    corte(y(498, 626));
    chica("Pago", 52, y(572, 716), 36);
    aLaDerecha(() => grande(pedido.pago, ANCHO - 48, y(582, 730), 520, y(84, 92)));
  } else {
    grande(pedido.puesto, 46, 212, ANCHO - 92, 124);
    chica(`${desde} a ${hasta} h`, 52, 288, 46);
    aLaDerecha(() => grande(pedido.pago, ANCHO - 48, 296, 420, 80));
  }

  if (sello <= 0) return;
  c.save();
  c.globalAlpha = Math.min(1, sello * 1.6);
  c.translate(ANCHO * 0.62, alto - (alta ? 118 : 104));
  c.rotate(-0.09);
  c.scale(1.9 - 0.9 * sello, 1.9 - 0.9 * sello);
  c.fillStyle = letras.sello;
  c.fillRect(-190, -64, 380, 128);
  c.fillStyle = "#fff";
  c.font = `italic 900 88px ${letras.texto}`;
  c.letterSpacing = "-2px";
  c.textAlign = "center";
  c.fillText("¡Oído!", 0, 29);
  c.restore();
}
