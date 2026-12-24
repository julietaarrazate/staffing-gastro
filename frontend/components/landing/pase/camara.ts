/**
 * Las cuentas de `MapaEnVivo`, sin nada de la página: dónde cae en la pantalla cada punto del barrio, qué encuadre hace
 * falta para que se vean varios y por dónde va quien camina. Las medidas del barrio van en unidades de 0,719 m
 * (`METROS_POR_UNIDAD`), con el norte arriba.
 */
export type Punto = readonly [number, number];
/** El punto del barrio (`x`, `y`) que cae en ese lugar de la pantalla (`ox`, `oy`), y cuántos píxeles mide cada unidad. */
export type Camara = { x: number; y: number; z: number; ox: number; oy: number };
/** Un rectángulo de la pantalla: `[izquierda, arriba, derecha, abajo]`. */
export type Caja = readonly [number, number, number, number];

export const METROS_POR_UNIDAD = 0.719;

export const mezcla = (a: number, b: number, x: number) => a + (b - a) * x;
export const tope = (desde: number, x: number, hasta: number) => Math.max(desde, Math.min(x, hasta));
export const tramo = (desde: number, hasta: number, x: number) => tope(0, (x - desde) / (hasta - desde), 1);
export const suave = (x: number) => x * x * (3 - 2 * x);
/** Arranca y frena despacio, y en el medio va rápido: el cambio de lado. */
export const curva = (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - (2 - 2 * x) ** 4 / 2);
/** El paso de quien camina: parejo, con una arrancada y una frenada cortas. */
export const andar = (x: number) => {
  const [arranca, frena] = [0.08, 0.06];
  const paso = 1 / (1 - (arranca + frena) / 2);
  if (x < arranca) return (paso * x * x) / (2 * arranca);
  if (x > 1 - frena) return 1 - (paso * (1 - x) ** 2) / (2 * frena);
  return paso * (x - arranca / 2);
};
/** Ese ángulo, girado hacia el otro por el lado más corto. */
export const girar = (desde: number, hasta: number, x: number) => desde + Math.atan2(Math.sin(hasta - desde), Math.cos(hasta - desde)) * x;

export const enPantalla = (c: Camara, [x, y]: Punto): Punto => [c.ox + (x - c.x) * c.z, c.oy + (y - c.y) * c.z];

/** La cámara que muestra todos esos puntos adentro de la caja, con esos márgenes en píxeles y sin acercarse más que `hasta`. */
export function encuadrar(puntos: readonly Punto[], [x0, y0, x1, y1]: Caja, margen: { lado: number; arriba: number; abajo: number }, hasta: number): Camara {
  const xs = puntos.map((p) => p[0]);
  const ys = puntos.map((p) => p[1]);
  const [izq, der, arr, aba] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const alto = y1 - y0 - margen.arriba - margen.abajo;
  const z = Math.min((x1 - x0 - 2 * margen.lado) / (der - izq + 1), alto / (aba - arr + 1), hasta);
  return { x: (izq + der) / 2, y: (arr + aba) / 2, z: Math.max(0.05, z), ox: (x0 + x1) / 2, oy: y0 + margen.arriba + alto / 2 };
}

/** Qué tan rápido va cada cosa detrás de lo que busca. */
const FUERZA: Camara = { x: 4.6, y: 4.6, z: 3.4, ox: 3.8, oy: 3.8 };
const CLAVES = Object.keys(FUERZA) as (keyof Camara)[];
/** Acerca la cámara a donde tiene que ir, como un resorte que no rebota. Cambia `camara` y `vel`; dice si le falta. */
export function acercar(camara: Camara, vel: Camara, a: Camara, dt: number) {
  let sigue = false;
  for (const k of CLAVES) {
    const fuerza = FUERZA[k];
    const pasos = Math.ceil(dt / 8);
    const h = dt / 1000 / pasos;
    // Acercarse se nota por proporción: de 1 a 2 es lo mismo que de 2 a 4.
    const falta = k === "z" ? Math.log(a.z / camara.z) : a[k] - camara[k];
    let queda = falta;
    let v = vel[k];
    for (let i = 0; i < pasos; i++) {
      v += (fuerza * fuerza * queda - 2 * fuerza * v) * h;
      queda -= v * h;
    }
    const nada = k === "z" ? 0.0004 : 0.05;
    if (Math.abs(queda) > nada || Math.abs(v) > nada) {
      vel[k] = v;
      camara[k] = k === "z" ? camara.z * Math.exp(falta - queda) : camara[k] + falta - queda;
      sigue = true;
    } else {
      vel[k] = 0;
      camara[k] = a[k];
    }
  }
  return sigue;
}
/** Entre dos cámaras. */
export const entreCamaras = (a: Camara, b: Camara, x: number): Camara => ({
  x: mezcla(a.x, b.x, x),
  y: mezcla(a.y, b.y, x),
  z: Math.exp(mezcla(Math.log(a.z), Math.log(b.z), x)),
  ox: mezcla(a.ox, b.ox, x),
  oy: mezcla(a.oy, b.oy, x),
});

/** Un camino por las calles: sus esquinas y lo que se lleva andado al llegar a cada una. */
export type Camino = { puntos: readonly Punto[]; hasta: number[]; largo: number };
export function caminoPor(puntos: readonly Punto[]): Camino {
  const hasta = [0];
  for (let i = 1; i < puntos.length; i++) hasta.push(hasta[i - 1] + Math.hypot(puntos[i][0] - puntos[i - 1][0], puntos[i][1] - puntos[i - 1][1]));
  return { puntos, hasta, largo: hasta[hasta.length - 1] };
}
/** Dónde está quien ya anduvo eso, hacia dónde mira y cuál es la próxima esquina. */
export function enElCamino({ puntos, hasta }: Camino, andado: number): { p: Punto; rumbo: number; sigue: number } {
  let i = 1;
  while (i < puntos.length - 1 && hasta[i] < andado) i++;
  const [a, b] = [puntos[i - 1], puntos[i]];
  const x = tramo(hasta[i - 1], hasta[i], andado);
  return { p: [mezcla(a[0], b[0], x), mezcla(a[1], b[1], x)], rumbo: Math.atan2(b[1] - a[1], b[0] - a[0]), sigue: i };
}
/** La parte del camino que va de un punto al otro. */
export function parteDelCamino(camino: Camino, desde: number, hasta: number): Punto[] {
  const [a, b] = [enElCamino(camino, desde), enElCamino(camino, hasta)];
  return [a.p, ...camino.puntos.slice(a.sigue, b.sigue), b.p];
}
