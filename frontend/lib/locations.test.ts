import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROVINCES } from "./locations";

// El servidor guarda una copia de estos centros para saber cuándo el punto de
// un turno es el centro de un barrio y no la puerta de un local: contra el
// centro no se mide la llegada (`backend/app/core/centros_de_zona.py`,
// 2026-12-28). Si se suma una ciudad acá y no allá, un local de esa ciudad que
// cargó su zona a mano vuelve a rechazar a quien está en la puerta. Esta
// prueba corre cuando cambia el frontend; la del servidor
// (`backend/tests/test_centros_de_zona.py`), cuando cambia el backend.
describe("los centros de zona del selector y su copia del servidor", () => {
  const delSelector = PROVINCES.flatMap((provincia) => provincia.localities).map(
    (localidad) => `${localidad.lat}, ${localidad.lng}`
  );
  const python = readFileSync(
    path.resolve(__dirname, "../../backend/app/core/centros_de_zona.py"),
    "utf8"
  );
  const delServidor = [...python.matchAll(/\((-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?)\)/g)].map(
    (m) => `${Number(m[1])}, ${Number(m[2])}`
  );

  it("el selector tiene sus zonas y el servidor, su copia", () => {
    expect(delSelector.length).toBeGreaterThan(40);
    expect(delServidor.length).toBeGreaterThan(40);
  });

  it("todo centro del selector está en el servidor", () => {
    const servidor = new Set(delServidor);
    expect(delSelector.filter((punto) => !servidor.has(punto))).toEqual([]);
  });

  it("el servidor no guarda centros que el selector ya no ofrece", () => {
    const selector = new Set(delSelector);
    expect(delServidor.filter((punto) => !selector.has(punto))).toEqual([]);
  });
});
