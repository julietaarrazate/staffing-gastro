import { describe, expect, it } from "vitest";
import barrio from "./barrio.json";
import { acercar, andar, caminoPor, encuadrar, enElCamino, enPantalla, METROS_POR_UNIDAD, parteDelCamino, type Camara, type Punto } from "./camara";
import { CAMINOS, CERCA, LIBRES, PERFILES, TURNOS } from "./datos";

/** El mapa, lo que se dice de cada persona y las tarjetas que siguen son datos distintos: tienen que contar lo mismo. */
describe("los caminos del mapa", () => {
  const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));

  it.each(CAMINOS.map((c, i) => ({ ...c, i })))("el $i mide lo que dice, y los minutos son los de caminarlo", ({ puntos, metros, minutos: tarda, llega }) => {
    expect(Math.abs(caminoPor(puntos).largo * METROS_POR_UNIDAD - metros)).toBeLessThan(10);
    // Unos 75 metros por minuto.
    expect(metros / tarda).toBeGreaterThan(70);
    expect(metros / tarda).toBeLessThan(85);
    // El mensaje de Martín es de las 20:46: se pide y sale a las 20:48.
    expect(minutos(llega) - tarda).toBe(minutos("20:48"));
    expect(puntos.at(-1)).toEqual(CAMINOS[0].puntos.at(-1));
  });

  it("van por las calles del mapa", () => {
    const lineas = [...barrio.calles, ...barrio.avenidas].flatMap((l) => Array.from({ length: l.length / 2 - 1 }, (_, i) => l.slice(i * 2, i * 2 + 4)));
    const alaCalle = ([x, y]: Punto) =>
      Math.min(
        ...lineas.map(([a, b, c, d]) => {
          const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)));
          return Math.hypot(x - a - (c - a) * t, y - b - (d - b) * t);
        })
      );
    for (const { puntos } of CAMINOS) {
      const camino = caminoPor(puntos);
      for (let s = 0; s <= camino.largo; s += 10) expect(alaCalle(enElCamino(camino, s).p)).toBeLessThan(8);
    }
  });

  it("cada persona y cada local están a la misma distancia en el mapa y en las tarjetas", () => {
    LIBRES.forEach((p, i) => {
      const suya = PERFILES.find((x) => x.nombre.startsWith(p.nombre))!;
      expect([suya.metros, suya.nota]).toEqual([CAMINOS[i].metros, p.nota]);
    });
    CERCA.forEach((t, i) => {
      const suyos = TURNOS.filter((x) => x.local === t.local);
      expect(suyos.length).toBeGreaterThan(0);
      for (const x of suyos) expect(x.metros).toBe(CAMINOS[i].metros);
      expect(t.cuando).toMatch(/^Hoy, de 21 a \d+ h$/);
      // El mismo puesto en el mismo local es el mismo turno: mismo horario y mismo pago.
      const igual = suyos.find((x) => x.puesto === t.puesto);
      if (igual) expect([igual.cuando, igual.pago]).toEqual([t.cuando, t.pago]);
    });
  });
});

describe("las cuentas del mapa", () => {
  it("quien camina nunca retrocede, y sale y llega justo", () => {
    let antes = 0;
    for (let i = 0; i <= 1000; i++) {
      const x = andar(i / 1000);
      expect(x).toBeGreaterThanOrEqual(antes);
      antes = x;
    }
    expect([andar(0), andar(1)]).toEqual([0, 1]);
    const camino = caminoPor(CAMINOS[0].puntos);
    expect(enElCamino(camino, 0).p).toEqual(camino.puntos[0]);
    expect(enElCamino(camino, camino.largo).p).toEqual(camino.puntos.at(-1));
    const partes = [parteDelCamino(camino, 0, 200), parteDelCamino(camino, 200, camino.largo)].map((p) => caminoPor(p).largo);
    expect(partes[0] + partes[1]).toBeCloseTo(camino.largo);
  });

  it("el encuadre deja todos los puntos adentro, con su margen", () => {
    const caja = [100, 64, 490, 500] as const;
    const puntos = CAMINOS.map((c) => c.puntos[0]);
    const camara = encuadrar(puntos, caja, { lado: 40, arriba: 90, abajo: 46 }, 5);
    for (const [x, y] of puntos.map((p) => enPantalla(camara, p))) {
      expect(x).toBeGreaterThanOrEqual(139);
      expect(x).toBeLessThanOrEqual(451);
      expect(y).toBeGreaterThanOrEqual(153);
      expect(y).toBeLessThanOrEqual(455);
    }
  });

  it("la cámara llega a donde va, sin pasarse", () => {
    const camara: Camara = { x: 0, y: 0, z: 0.5, ox: 0, oy: 0 };
    const vel: Camara = { x: 0, y: 0, z: 0, ox: 0, oy: 0 };
    const meta: Camara = { x: 300, y: -200, z: 1.35, ox: 195, oy: 300 };
    let cuadros = 0;
    while (acercar(camara, vel, meta, 16) && cuadros++ < 600) {
      expect(camara.x).toBeLessThanOrEqual(300.1);
      expect(camara.z).toBeLessThanOrEqual(1.351);
    }
    expect(cuadros).toBeLessThan(600);
    expect(camara).toEqual(meta);
  });
});
