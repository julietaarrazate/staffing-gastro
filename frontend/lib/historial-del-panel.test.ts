import { describe, expect, it } from "vitest";
import { conCarga, conPagina, faltaHistorial, HISTORIAL_POR_PAGINA, SIN_TURNOS } from "./historial-del-panel";
import type { Shift, ShiftStatus } from "./types";

const turno = (id: string, start_at: string, status: ShiftStatus = "pagado") => ({ id, start_at, status }) as Shift;
/** `n` cerrados, uno por día hacia atrás desde el 30 de noviembre. */
const pagina = (n: number, desde = 0) =>
  Array.from({ length: n }, (_, i) =>
    turno(`h${desde + i}`, new Date(Date.UTC(2026, 10, 30, 15) - (desde + i) * 86_400_000).toISOString()),
  );
const ids = (t: { shifts: Shift[] }) => t.shifts.map((s) => s.id);

describe("los turnos cargados del panel", () => {
  const activo = turno("a", "2026-12-20T15:00:00Z", "publicado");

  it("con menos de una página de historial no queda nada por traer", () => {
    const t = conCarga(SIN_TURNOS, [activo, ...pagina(HISTORIAL_POR_PAGINA - 1)]);
    expect(t.desde).toBeNull();
    expect(faltaHistorial(t, "2020-01-06")).toBe(false);
  });

  it("muchos activos no cuentan como historial", () => {
    const evento = Array.from({ length: 120 }, (_, i) => turno(`e${i}`, "2026-12-20T15:00:00Z", "publicado"));
    expect(conCarga(SIN_TURNOS, [...evento, ...pagina(3)]).desde).toBeNull();
  });

  it("con la página llena, falta lo de las semanas anteriores al último que llegó", () => {
    const t = conCarga(SIN_TURNOS, [activo, ...pagina(HISTORIAL_POR_PAGINA)]);
    expect(t.desde).toBe("2026-10-12");
    expect(faltaHistorial(t, "2026-10-19")).toBe(false);
    // El 12 de octubre es el lunes de esa semana: puede haber más de ese día.
    expect(faltaHistorial(t, "2026-10-12")).toBe(true);
    expect(faltaHistorial(t, "2026-08-03")).toBe(true);
  });

  it("suma páginas hasta que una viene corta", () => {
    let t = conCarga(SIN_TURNOS, [activo, ...pagina(HISTORIAL_POR_PAGINA)]);
    t = conPagina(t, pagina(HISTORIAL_POR_PAGINA, 50));
    expect([t.pedidos, t.desde]).toEqual([100, "2026-08-23"]);
    t = conPagina(t, pagina(4, 100));
    expect([t.pedidos, t.desde, t.shifts.length]).toEqual([150, null, 105]);
    // Justo una página: la que sigue viene vacía y se sabe que no hay más.
    const justa = conPagina(conCarga(SIN_TURNOS, pagina(HISTORIAL_POR_PAGINA)), []);
    expect([justa.desde, justa.shifts.length]).toEqual([null, HISTORIAL_POR_PAGINA]);
  });

  it("al refrescar no pierde el historial ni deja un hueco si se cerraron otros", () => {
    let t = conCarga(SIN_TURNOS, [activo, ...pagina(HISTORIAL_POR_PAGINA)]);
    t = conPagina(t, pagina(HISTORIAL_POR_PAGINA, 50));
    // Se cerró el activo: entra primero en el historial y empuja al último de la página.
    const cerrado = { ...activo, status: "pagado" as const };
    t = conCarga(t, [cerrado, ...pagina(HISTORIAL_POR_PAGINA - 1)]);
    expect(new Set(ids(t))).toEqual(new Set(["a", ...pagina(100).map((s) => s.id)]));
    expect(ids(t)).toHaveLength(101);
    expect([t.pedidos, t.desde]).toEqual([100, "2026-08-23"]);
  });

  it("si se cierran más de los que entran en una página, los que faltan se piden", () => {
    // Un evento de 60 puestos, todavía sin historial, y se cancela entero.
    const puesto = (i: number, status: ShiftStatus) => turno(`e${i}`, "2026-12-26T15:00:00Z", status);
    const evento = (status: ShiftStatus) => Array.from({ length: 60 }, (_, i) => puesto(i, status));
    let t = conCarga(SIN_TURNOS, evento("publicado"));
    expect(t.desde).toBeNull();
    t = conCarga(t, evento("cancelado").slice(0, HISTORIAL_POR_PAGINA));
    expect(faltaHistorial(t, "2026-12-21")).toBe(true);
    t = conPagina(t, evento("cancelado").slice(t.pedidos));
    expect(new Set(ids(t)).size).toBe(60);
    expect([ids(t).length, t.desde]).toEqual([60, null]);
  });

  it("al volver a contar no se pierde lo que ya estaba a la vista", () => {
    let t = conCarga(SIN_TURNOS, [activo, turno("viejo", "2026-09-01T15:00:00Z", "finalizado"), ...pagina(50)]);
    t = conPagina(t, pagina(50, 50));
    // «viejo» se marcó pagado desde otro teléfono: queda más atrás que la primera página.
    t = conCarga(t, [activo, ...pagina(50)]);
    expect(ids(t)).toHaveLength(101);
    expect([t.pedidos, t.desde]).toEqual([50, "2026-10-12"]);
    expect(faltaHistorial(t, "2026-08-31")).toBe(true);
  });

  it("un activo que no volvió ya no está; lo que llega pisa a lo que había", () => {
    const t = conCarga(conCarga(SIN_TURNOS, [activo, turno("b", "2026-12-21T15:00:00Z", "asignado")]), [
      { ...activo, status: "confirmado" },
    ]);
    expect(t.shifts.map((s) => [s.id, s.status])).toEqual([["a", "confirmado"]]);
  });
});
