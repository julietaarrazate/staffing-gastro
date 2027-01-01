import { describe, expect, it } from "vitest";
import { armarPedido, avisoDelPuesto, esOtroDia, seguirAlEvento, horarioConDia, pasoDelError, rolNuevo, sumarPuesto, totalPagar, totalPersonas } from "@/lib/evento";
import { LIMITES } from "@/lib/limites";

describe("renglones del evento", () => {
  it("sumar un puesto trae cuántas personas y cuánto se paga", () => {
    expect(sumarPuesto([], "mozo", 4, "15000")).toMatchObject([{ position: "mozo", count: 4, payAmount: "15000", propio: false }]);
  });

  it("el mismo puesto con el mismo pago se junta; con otro pago u otro horario va aparte", () => {
    const uno = sumarPuesto([], "mozo", 2, "15000");
    expect(sumarPuesto(uno, "mozo", 3, "15000")).toMatchObject([{ key: uno[0].key, count: 5 }]);
    expect(sumarPuesto(uno, "mozo", 1, "18000")).toMatchObject([{ count: 2 }, { count: 1, payAmount: "18000" }]);
    const propio = [{ ...uno[0], propio: true }];
    expect(sumarPuesto(propio, "mozo", 1, "15000")).toHaveLength(2);
  });

  it("totales: personas y pesos", () => {
    const roles = [rolNuevo("mozo", { count: 5, payAmount: "15000" }), rolNuevo("bartender", { count: 2, payAmount: "18000" }), rolNuevo("bachero")];
    expect(totalPersonas(roles)).toBe(8);
    expect(totalPagar(roles)).toBe(111000);
  });

  it("nunca pasa el tope de personas: entran las que quedan, y lleno no cambia", () => {
    const casi = [rolNuevo("mozo", { count: LIMITES.puestosPorEventoMax - 2, payAmount: "1" })];
    expect(sumarPuesto(casi, "runner", 5, "1")).toMatchObject([{}, { position: "runner", count: 2 }]);
    expect(sumarPuesto(casi, "mozo", 5, "1")).toMatchObject([{ count: LIMITES.puestosPorEventoMax }]);
    const lleno = [rolNuevo("mozo", { count: LIMITES.puestosPorEventoMax, payAmount: "1" })];
    expect(sumarPuesto(lleno, "mozo", 1, "1")).toBe(lleno);
    expect(sumarPuesto(lleno, "runner", 1, "1")).toBe(lleno);
  });

  it("no pasa de los renglones que acepta el servidor", () => {
    const roles = Array.from({ length: LIMITES.rolesPorEventoMax }, (_, i) => rolNuevo("mozo", { payAmount: String(i + 1) }));
    expect(sumarPuesto(roles, "runner", 1, "1")).toBe(roles);
  });
});

describe("armarPedido", () => {
  it("el cuerpo de POST /shifts/events, con horario propio sólo donde lo hay", () => {
    const cuerpo = armarPedido({
      name: "Boda",
      startAt: "2027-03-05T21:00",
      endAt: "2027-03-05T02:00",
      address: null,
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
      address: null,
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

  // J11a (prueba de Julieta, 2026-12-27): el evento en el local no mandaba la
  // dirección, así que quien iba no sabía a qué puerta y el servidor no tenía
  // con qué saber que el punto era exacto.
  it("en el local lleva la dirección escrita; con sólo el barrio, ninguna", () => {
    const base = {
      name: "Boda",
      startAt: "2027-03-05T21:00",
      endAt: "2027-03-06T02:00",
      city: "Palermo",
      latitude: -34.5875,
      longitude: -58.43,
      dressCode: "",
      urgent: false,
      tips: false,
      meal: false,
      roles: [rolNuevo("mozo", { payAmount: "30000" })],
    };
    expect(armarPedido({ ...base, address: " Honduras 5200, Palermo " }).address).toBe("Honduras 5200, Palermo");
    expect(armarPedido({ ...base, address: null }).address).toBeNull();
    expect(armarPedido({ ...base, address: "  " }).address).toBeNull();
  });
});

describe("pasoDelError", () => {
  it.each([
    [422, "Un evento puede tener hasta 25 personas en total. Si necesitás más, publicalo en dos eventos.", 0],
    // Lo que decía el servidor hasta el 2026-12-29: una app al día con un servidor de antes.
    [422, "Un evento puede tener hasta 25 puestos en total. Si necesitás más, publicalo en dos eventos.", 0],
    [422, "Pago: Tiene que ser 1 o más.", 0],
    [422, "El horario propio de un puesto necesita inicio y fin.", 0],
    [422, "Elegí la zona del evento (provincia y barrio, o tu local con ubicación): sin eso no podemos avisar a la gente que está cerca.", 0],
    [400, "Un turno dura hasta 16 horas. Para cubrir más tiempo, publicá dos turnos.", 0],
    [422, "Nombre: Es demasiado largo.", 1],
    // Un contacto en un texto libre (2026-12-29): se arregla donde se escribe.
    [400, "La vestimenta no puede llevar teléfonos, mails, usuarios de redes ni enlaces. El contacto se pasa por el chat, cuando la persona confirma el turno.", 1],
    [400, "El nombre no puede llevar teléfonos, mails, usuarios de redes ni enlaces. El contacto se pasa por el chat, cuando la persona confirma el turno.", 1],
    [402, "Tu plan no alcanza.", null],
    [500, "Error del servidor", null],
  ])("%s «%s» va al paso %s", (status, mensaje, paso) => {
    expect(pasoDelError(status, mensaje)).toBe(paso);
  });
});

describe("esOtroDia", () => {
  const evento = ["2027-03-05T21:00", "2027-03-06T04:00"] as const;
  it.each([
    ["2027-03-05T18:00", false],
    ["2027-03-06T00:30", false],
    ["2027-03-04T18:00", true],
    ["2027-03-07T10:00", true],
    ["2027-02-26T21:00", true],
    ["", false],
  ])("un puesto que empieza %s: %s", (inicio, otro) => {
    expect(esOtroDia(inicio, ...evento)).toBe(otro);
  });

  it("«de 21 a 02» cuenta el día siguiente como del evento", () => {
    expect(esOtroDia("2027-03-06T00:00", "2027-03-05T21:00", "2027-03-05T02:00")).toBe(false);
  });

  it("sin fin todavía, sólo vale el día del inicio; sin inicio no se opina", () => {
    expect(esOtroDia("2027-03-05T10:00", "2027-03-05T21:00", "")).toBe(false);
    expect(esOtroDia("2027-03-06T10:00", "2027-03-05T21:00", "")).toBe(true);
    expect(esOtroDia("2027-03-06T10:00", "", "")).toBe(false);
  });

  it("el horario propio se dice con su día", () => {
    expect(horarioConDia("2027-03-05T18:00", "2027-03-06T02:00")).toBe("viernes 5 · 18:00 → 02:00");
  });
});

describe("avisoDelPuesto", () => {
  const evento = ["2027-03-05T21:00", "2027-03-06T04:00"] as const;
  it.each([
    ["2027-03-06T18:00", "2027-03-06T23:00", "Fuera del horario del evento: sábado 18:00"],
    ["2027-03-06T04:00", "2027-03-06T08:00", "Fuera del horario del evento: sábado 04:00"],
    ["2027-03-05T14:00", "2027-03-05T21:00", "Fuera del horario del evento: viernes 14:00"],
    ["2027-03-07T18:00", "2027-03-07T23:00", "Otro día que el evento: domingo 7"],
    ["2027-03-05T18:00", "2027-03-05T22:00", null],
    ["2027-03-06T03:00", "2027-03-06T06:00", null],
    ["2027-03-05T21:00", "2027-03-06T04:00", null],
  ])("de %s a %s: %s", (inicio, fin, aviso) => {
    expect(avisoDelPuesto(inicio, fin, ...evento)).toBe(aviso);
  });
});

describe("seguirAlEvento", () => {
  const propio = (extra: object) =>
    rolNuevo("mozo", { propio: true, startAt: "2027-03-05T21:00", endAt: "2027-03-06T02:00", ...extra });

  it("el que nadie cambió se mueve con el evento; el editado y el sin horario quedan", () => {
    const roles = [propio({ sigueAlEvento: true }), propio({ sigueAlEvento: false }), rolNuevo("runner")];
    const movidos = seguirAlEvento(roles, "2027-03-12T21:00", "2027-03-12T02:00");
    expect(movidos[0]).toMatchObject({ startAt: "2027-03-12T21:00", endAt: "2027-03-13T02:00" });
    expect(movidos[1]).toBe(roles[1]);
    expect(movidos[2]).toBe(roles[2]);
  });

  it("con el evento a medio escribir no se vacía, y sin cambios es la misma lista", () => {
    const roles = [propio({ sigueAlEvento: true })];
    expect(seguirAlEvento(roles, "", "")).toBe(roles);
    expect(seguirAlEvento(roles, "2027-03-05T21:00", "2027-03-06T02:00")).toBe(roles);
  });
});
