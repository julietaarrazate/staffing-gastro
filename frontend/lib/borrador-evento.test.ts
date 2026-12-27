import { beforeEach, describe, expect, it } from "vitest";
import { borrarBorradores, guardarSesion } from "@/lib/almacen-sesion";
import { CLAVE_BORRADOR_EVENTO, borrarBorradorEvento, guardarBorradorEvento, leerBorradorEvento, type BorradorEvento } from "@/lib/borrador-evento";
import { rolNuevo } from "@/lib/evento";

const borrador = (): BorradorEvento => ({
  owner: "u1",
  name: "Boda",
  startAt: "2027-03-05T21:00",
  endAt: "2027-03-06T02:00",
  roles: [rolNuevo("mozo", { count: 3, payAmount: "30000" })],
  dressCode: "Camisa",
  urgent: true,
  tips: true,
  meal: false,
  pickedPlace: { city: "Almagro, CABA", latitude: -34.61, longitude: -58.42 },
  changingPlace: true,
  asistente: null,
  sinRespuesta: true,
});

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("borrador del evento", () => {
  it("vuelve tal como se guardó, sólo para su cuenta, y se borra", () => {
    const b = borrador();
    guardarBorradorEvento(b);
    expect(leerBorradorEvento("u1")).toEqual(b);
    expect(leerBorradorEvento("otra")).toBeNull();
    borrarBorradorEvento();
    expect(leerBorradorEvento("u1")).toBeNull();
  });

  it("guarda lo elegido a medias, y un borrador de antes sin ese dato se sigue leyendo", () => {
    const medias = { dia: "2027-03-05", entra: "", sale: "" };
    guardarBorradorEvento({ ...borrador(), startAt: "", endAt: "", medias });
    expect(leerBorradorEvento("u1")?.medias).toEqual(medias);
    guardarBorradorEvento(borrador());
    expect(leerBorradorEvento("u1")).not.toHaveProperty("medias");
    expect(leerBorradorEvento("u1")?.startAt).toBe("2027-03-05T21:00");
  });

  it("guarda el puesto a medio cargar; uno roto o vacío no entra", () => {
    const puestoNuevo = { position: "bartender" as const, count: 2, payAmount: "20000" };
    guardarBorradorEvento({ ...borrador(), puestoNuevo });
    expect(leerBorradorEvento("u1")?.puestoNuevo).toEqual(puestoNuevo);
    guardarSesion(CLAVE_BORRADOR_EVENTO, { ...borrador(), puestoNuevo: { position: "nada", count: -3, payAmount: 7 } });
    expect(leerBorradorEvento("u1")).not.toHaveProperty("puestoNuevo");
  });

  it("cerrar sesión lo borra", () => {
    guardarBorradorEvento(borrador());
    borrarBorradores();
    expect(leerBorradorEvento("u1")).toBeNull();
  });

  it("lo corrupto no rompe", () => {
    guardarSesion(CLAVE_BORRADOR_EVENTO, { owner: "u1", roles: [null, { position: "nada" }], name: 3 });
    expect(leerBorradorEvento("u1")).toMatchObject({ name: "", roles: [] });
  });
});
