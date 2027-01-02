import { beforeEach, describe, expect, it } from "vitest";
import {
  CLAVE_BORRADOR_TURNO,
  CLAVE_KEYS_TURNO,
  guardarBorradorTurno,
  leerBorradorTurno,
  mezclarConIA,
  borrarBorradorTurno,
  soltarBorradorTurnoDe,
  queHacerConElTurnoRetomado,
  avisoDelBorradorRetomado,
  avisoAlPublicarRetomado,
  hayBorradorTurno,
  type BorradorTurno,
  type CampoTurno,
} from "./borrador-turno";
import { PREFIJO_BORRADOR, borrarBorradores } from "./almacen-sesion";
import { pasoAlcanzable, pasoDeUrl, urlDePaso } from "./paso-url";

const base: BorradorTurno = {
  owner: "u1",
  position: "mozo",
  startAt: "2030-01-01T20:00",
  endAt: "2030-01-02T02:00",
  payAmount: "45000",
  tips: true,
  meal: false,
  urgent: false,
  dressCode: "",
  city: "Palermo",
  latitude: -34.5,
  longitude: -58.4,
  describeText: "mozo sábado",
  tocados: ["position"],
  servidor: { id: "s1", saved: "{}" },
  pendingCreate: { a: 1 },
};

describe("borrador del turno en sessionStorage", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("sobrevive a una recarga y es de una sola cuenta", () => {
    guardarBorradorTurno(base);
    expect(leerBorradorTurno("u1")).toMatchObject(base);
    window.sessionStorage.setItem(CLAVE_KEYS_TURNO, "{}");
    expect(leerBorradorTurno("otra")).toBeNull();
    expect(window.sessionStorage.getItem(CLAVE_KEYS_TURNO)).toBeNull();
  });

  it("pasadas 24 h descarta el turno del servidor, el pedido pendiente y las keys, y conserva el formulario", () => {
    const t0 = 1_000_000;
    guardarBorradorTurno(base, t0);
    window.sessionStorage.setItem(CLAVE_KEYS_TURNO, "{}");
    // Editar el formulario no renueva el intento.
    guardarBorradorTurno({ ...base, payAmount: "50000" }, t0 + 5 * 3600_000);
    const vigente = leerBorradorTurno("u1", t0 + 23 * 3600_000);
    expect(vigente?.servidor).toEqual(base.servidor);
    const viejo = leerBorradorTurno("u1", t0 + 25 * 3600_000);
    expect(viejo?.servidor).toBeNull();
    expect(viejo?.pendingCreate).toBeNull();
    expect(viejo?.payAmount).toBe("50000");
    expect(window.sessionStorage.getItem(CLAVE_KEYS_TURNO)).toBeNull();
  });

  it("un borrador corrupto no rompe: se ignora", () => {
    window.sessionStorage.setItem(CLAVE_BORRADOR_TURNO, "{no es json");
    expect(leerBorradorTurno("u1")).toBeNull();
    window.sessionStorage.setItem(
      CLAVE_BORRADOR_TURNO,
      JSON.stringify({ ...base, position: "astronauta" })
    );
    expect(leerBorradorTurno("u1")).toBeNull();
  });

  it("borrar y cerrar sesión lo limpian", () => {
    guardarBorradorTurno(base);
    borrarBorradorTurno();
    expect(leerBorradorTurno("u1")).toBeNull();
    window.sessionStorage.setItem(`${PREFIJO_BORRADOR}x`, "1");
    window.sessionStorage.setItem("otra-cosa", "1");
    borrarBorradores();
    expect(window.sessionStorage.getItem(`${PREFIJO_BORRADOR}x`)).toBeNull();
    expect(window.sessionStorage.getItem("otra-cosa")).toBe("1");
  });

  it("sin sessionStorage no lanza", () => {
    const original = Object.getOwnPropertyDescriptor(window, "sessionStorage")!;
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("bloqueado");
      },
    });
    try {
      expect(() => guardarBorradorTurno(base)).not.toThrow();
      expect(leerBorradorTurno("u1")).toBeNull();
      expect(() => borrarBorradorTurno()).not.toThrow();
      expect(() => borrarBorradores()).not.toThrow();
    } finally {
      Object.defineProperty(window, "sessionStorage", original);
    }
  });
});

describe("el turno del borrador cambió por fuera del asistente", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("suelta el borrador de la pestaña y sus keys si estaba atado a ese turno", () => {
    guardarBorradorTurno(base);
    window.sessionStorage.setItem(CLAVE_KEYS_TURNO, "{}");
    soltarBorradorTurnoDe("s1");
    expect(window.sessionStorage.getItem(CLAVE_BORRADOR_TURNO)).toBeNull();
    expect(window.sessionStorage.getItem(CLAVE_KEYS_TURNO)).toBeNull();
  });

  it("no toca el borrador de otro turno ni el que todavía no se creó en el servidor", () => {
    guardarBorradorTurno(base);
    soltarBorradorTurnoDe("otro");
    expect(leerBorradorTurno("u1")?.servidor?.id).toBe("s1");

    guardarBorradorTurno({ ...base, servidor: null });
    soltarBorradorTurnoDe("s1");
    expect(leerBorradorTurno("u1")?.position).toBe("mozo");
  });

  it("sin borrador, o con uno corrupto, no lanza", () => {
    expect(() => soltarBorradorTurnoDe("s1")).not.toThrow();
    window.sessionStorage.setItem(CLAVE_BORRADOR_TURNO, "{no es json");
    expect(() => soltarBorradorTurnoDe("s1")).not.toThrow();
  });
});

describe("qué hace «Publicar» con un turno que ya existía", () => {
  it("un borrador sigue su camino, haya cambiado o no el formulario", () => {
    expect(queHacerConElTurnoRetomado("borrador", true)).toBe("seguir");
    expect(queHacerConElTurnoRetomado("borrador", false)).toBe("seguir");
  });

  it("el mismo turno ya publicado se confirma sin mandar nada", () => {
    expect(queHacerConElTurnoRetomado("publicado", true)).toBe("ya_publicado");
    expect(queHacerConElTurnoRetomado("buscando_personal", true)).toBe("ya_publicado");
  });

  it("un turno publicado no se cambia con lo que dice el formulario", () => {
    expect(queHacerConElTurnoRetomado("publicado", false)).toBe("soltar");
    expect(queHacerConElTurnoRetomado("buscando_personal", false)).toBe("soltar");
  });

  it("uno que ya avanzó o se cerró se suelta aunque el formulario diga lo mismo", () => {
    for (const estado of ["asignado", "confirmado", "trabajando", "cancelado", "no_cubierto", "finalizado"] as const) {
      expect(queHacerConElTurnoRetomado(estado, true)).toBe("soltar");
      expect(queHacerConElTurnoRetomado(estado, false)).toBe("soltar");
    }
  });

  it("el aviso dice si quedó publicado o si ya se cerró", () => {
    expect(avisoDelBorradorRetomado("publicado")).toContain("ya está publicado");
    expect(avisoDelBorradorRetomado("asignado")).toContain("ya está publicado");
    expect(avisoDelBorradorRetomado("cancelado")).toContain("ya se cerró");
    expect(avisoAlPublicarRetomado("buscando_personal")).toContain("no lo cambiamos");
    expect(avisoAlPublicarRetomado("no_cubierto")).toContain("ya se cerró");
  });

  it("no manda a editar un turno que ya tiene a alguien: ahí editar no está", () => {
    expect(avisoAlPublicarRetomado("publicado")).toContain("editalo en tu Panel");
    for (const estado of ["asignado", "confirmado", "en_camino", "check_in", "trabajando", "check_out"] as const) {
      expect(avisoAlPublicarRetomado(estado)).toContain("tiene a alguien asignado");
      expect(avisoAlPublicarRetomado(estado)).not.toContain("editalo");
    }
  });
});

describe("mezclarConIA", () => {
  const actual = {
    position: "mozo" as const,
    startAt: "",
    endAt: "",
    payAmount: "50000",
    tips: true,
    meal: false,
    urgent: false,
    dressCode: "",
  };
  const ia = {
    position: "bartender" as const,
    startAt: "2030-01-01T20:00",
    endAt: "2030-01-02T02:00",
    payAmount: "45000",
    tips: false,
    meal: true,
    urgent: true,
    dressCode: "negro",
  };

  it("no pisa lo que la persona tocó", () => {
    const tocados = new Set<CampoTurno>(["position", "payAmount", "tips"]);
    const r = mezclarConIA(actual, ia, tocados);
    expect(r.position).toBe("mozo");
    expect(r.payAmount).toBe("50000");
    expect(r.tips).toBe(true);
    expect(r.startAt).toBe("2030-01-01T20:00");
    expect(r.meal).toBe(true);
    expect(r.dressCode).toBe("negro");
  });

  it("lo que la IA no resolvió queda como estaba", () => {
    const r = mezclarConIA(actual, { ...ia, position: null, payAmount: null, startAt: "" }, new Set());
    expect(r.position).toBe("mozo");
    expect(r.payAmount).toBe("50000");
    expect(r.startAt).toBe("");
  });
});

describe("paso en la dirección", () => {
  it("lee y acota el paso", () => {
    expect(pasoDeUrl(null, 3)).toBe(0);
    expect(pasoDeUrl("2", 3)).toBe(2);
    expect(pasoDeUrl("9", 3)).toBe(3);
    expect(pasoDeUrl("-1", 3)).toBe(0);
    expect(pasoDeUrl("x", 3)).toBe(0);
  });

  it("arma la dirección, limpia en el paso 0", () => {
    expect(urlDePaso("/shifts/new", 0)).toBe("/shifts/new");
    expect(urlDePaso("/shifts/new", 2)).toBe("/shifts/new?paso=2");
  });

  it("no deja saltear pasos incompletos", () => {
    expect(pasoAlcanzable(3, [true, false, true])).toBe(1);
    expect(pasoAlcanzable(3, [true, true, true])).toBe(3);
    expect(pasoAlcanzable(2, [false, true, true])).toBe(0);
  });
});

describe("hayBorradorTurno: si quedó un turno a medio cargar", () => {
  beforeEach(() => window.sessionStorage.clear());

  // Lo que guarda el asistente con sólo abrirse: la zona sale del local.
  const reciénAbierto: BorradorTurno = {
    ...base,
    position: null,
    startAt: "",
    endAt: "",
    payAmount: "",
    tips: false,
    describeText: "",
    tocados: [],
    servidor: null,
    pendingCreate: null,
  };

  it("sin nada guardado, o con sólo haber abierto la pantalla, no", () => {
    expect(hayBorradorTurno("u1")).toBe(false);
    guardarBorradorTurno(reciénAbierto);
    expect(hayBorradorTurno("u1")).toBe(false);
  });

  it.each([
    { position: "mozo" as const },
    { startAt: "2030-01-01T20:00" },
    { payAmount: "45000" },
    { describeText: "mozo sábado" },
  ])("con %o cargado, sí", (cargado) => {
    guardarBorradorTurno({ ...reciénAbierto, ...cargado });
    expect(hayBorradorTurno("u1")).toBe(true);
  });

  it("el de otra cuenta no cuenta, y mirarlo no borra nada", () => {
    guardarBorradorTurno(base);
    window.sessionStorage.setItem(CLAVE_KEYS_TURNO, "{}");
    expect(hayBorradorTurno("otra")).toBe(false);
    expect(window.sessionStorage.getItem(CLAVE_BORRADOR_TURNO)).not.toBeNull();
    expect(window.sessionStorage.getItem(CLAVE_KEYS_TURNO)).toBe("{}");
  });

  it("lo guardado igual que recién abierto no cuenta", () => {
    guardarBorradorTurno({ ...base, sinCambios: true });
    expect(hayBorradorTurno("u1")).toBe(false);
    guardarBorradorTurno({ ...base, sinCambios: false });
    expect(hayBorradorTurno("u1")).toBe(true);
  });
});
