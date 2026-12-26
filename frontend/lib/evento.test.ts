import { describe, expect, it } from "vitest";
import { armarPedido, otroGrupo, pasoDelError, restar, rolNuevo, sumar, tocarPuesto, totalPagar, totalPersonas } from "@/lib/evento";
import { LIMITES } from "@/lib/limites";

describe("renglones del evento", () => {
  it("tocar un puesto lo suma, y otro toque agrega una persona", () => {
    const una = tocarPuesto([], "mozo");
    expect(una).toMatchObject([{ position: "mozo", count: 1, payAmount: "", propio: false }]);
    expect(tocarPuesto(una, "mozo")).toMatchObject([{ position: "mozo", count: 2 }]);
  });

  it("«−» saca una persona y, con una sola, el renglón", () => {
    const dos = [rolNuevo("mozo", { count: 2 })];
    const una = restar(dos, dos[0].key);
    expect(una).toMatchObject([{ count: 1 }]);
    expect(restar(una, dos[0].key)).toEqual([]);
  });

  it("totales: personas y pesos", () => {
    const roles = [rolNuevo("mozo", { count: 5, payAmount: "15000" }), rolNuevo("bartender", { count: 2, payAmount: "18000" }), rolNuevo("bachero")];
    expect(totalPersonas(roles)).toBe(8);
    expect(totalPagar(roles)).toBe(111000);
  });

  it("con el tope de personas no se suma más por ningún camino", () => {
    const lleno = [rolNuevo("mozo", { count: LIMITES.puestosPorEventoMax })];
    expect(sumar(lleno, lleno[0].key)).toBe(lleno);
    expect(tocarPuesto(lleno, "mozo")).toBe(lleno);
    expect(tocarPuesto(lleno, "runner")).toBe(lleno);
    expect(otroGrupo(lleno, "mozo")).toBe(lleno);
  });

  it("no pasa de los renglones que acepta el servidor", () => {
    const roles = Array.from({ length: LIMITES.rolesPorEventoMax }, () => rolNuevo("mozo"));
    expect(otroGrupo(roles, "mozo")).toBe(roles);
  });
});

describe("armarPedido", () => {
  it("el cuerpo de POST /shifts/events, con horario propio sólo donde lo hay", () => {
    const cuerpo = armarPedido({
      name: "Boda",
      startAt: "2027-03-05T21:00",
      endAt: "2027-03-05T02:00",
      city: "",
      latitude: null,
      longitude: null,
      dressCode: "",
      urgent: false,
      tips: true,
      meal: false,
      roles: [
        rolNuevo("mozo", { count: 3, payAmount: "30000" }),
        rolNuevo("bartender", { payAmount: "40000", propio: true, startAt: "2027-03-05T18:00", endAt: "2027-03-06T01:00" }),
      ],
    });
    expect(cuerpo).toEqual({
      name: "Boda",
      start_at: "2027-03-05T21:00:00-03:00",
      end_at: "2027-03-06T02:00:00-03:00",
      city: null,
      latitude: null,
      longitude: null,
      dress_code: null,
      urgent: false,
      tips: true,
      meal: false,
      roles: [
        { position: "mozo", count: 3, pay_amount: "30000" },
        { position: "bartender", count: 1, pay_amount: "40000", start_at: "2027-03-05T18:00:00-03:00", end_at: "2027-03-06T01:00:00-03:00" },
      ],
    });
  });
});

describe("pasoDelError", () => {
  it.each([
    [422, "Un evento puede tener hasta 25 puestos en total. Si necesitás más, publicalo en dos eventos.", 0],
    [422, "Pago: Tiene que ser 1 o más.", 0],
    [422, "El horario propio de un puesto necesita inicio y fin.", 1],
    [422, "Elegí la zona del evento (provincia y barrio, o tu local con ubicación): sin eso no podemos avisar a la gente que está cerca.", 1],
    [400, "Un turno dura hasta 16 horas. Para cubrir más tiempo, publicá dos turnos.", 1],
    [422, "Nombre: Es demasiado largo.", 2],
    [402, "Tu plan no alcanza.", null],
    [500, "Error del servidor", null],
  ])("%s «%s» va al paso %s", (status, mensaje, paso) => {
    expect(pasoDelError(status, mensaje)).toBe(paso);
  });
});
