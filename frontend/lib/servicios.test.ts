import { describe, expect, it } from "vitest";
import {
  anchoDeBarra,
  cadaCuanto,
  clavesDeServicios,
  cuandoVence,
  diaCorto,
  diaLargo,
  enCentavos,
  fechaCorta,
  fraseDeUso,
  peorMedicion,
  porUrgencia,
  type Semaforo,
  type Servicio,
  grillaDelMes,
  importeParaEditar,
  leerImporte,
  mesDe,
  mesMas,
  nombreDelDia,
  nombreDelMes,
  proximosPorMes,
  resumenDelMes,
  textoDeUso,
  textoImporte,
  textoTotales,
  totalesPorMoneda,
  vencimientosDelMes,
  type Vencimiento,
} from "./servicios";

describe("servicios", () => {
  it("dice cuándo vence en palabras", () => {
    expect(cuandoVence(30)).toBe("Vence en 30 días");
    expect(cuandoVence(1)).toBe("Vence mañana");
    expect(cuandoVence(0)).toBe("Vence hoy");
    expect(cuandoVence(-1)).toBe("Venció ayer");
    expect(cuandoVence(-12)).toBe("Venció hace 12 días");
  });

  it("escribe la fecha como se lee acá", () => {
    expect(fechaCorta("2027-01-18")).toBe("18/01/2027");
  });

  it("cada semáforo tiene su texto", () => {
    expect(textoDeUso("verde")).toBe("Bien");
    expect(textoDeUso("amarillo")).toBe("Cerca del tope");
    expect(textoDeUso("rojo")).toBe("Al límite");
    expect(textoDeUso("sin_dato")).toBe("Sin lectura");
    expect(textoDeUso("a_mano")).toBe("Se mira a mano");
  });

  it("la barra no se pasa del ancho ni desaparece con un uso chico", () => {
    expect(anchoDeBarra(0)).toBe(0);
    expect(anchoDeBarra(0.4)).toBe(2);
    expect(anchoDeBarra(55)).toBe(55);
    expect(anchoDeBarra(140)).toBe(100);
  });
});

const vencimiento = (id: string, extra: Partial<Vencimiento> = {}): Vencimiento => ({
  id,
  servicio: "Render",
  concepto: "Servidor",
  vence: "2026-10-28",
  nota: null,
  importe: "7.00",
  moneda: "USD",
  repite: "mensual",
  proximo: "2026-12-28",
  dias: 2,
  semaforo: "rojo",
  fechas: ["2026-10-28", "2026-11-28", "2026-12-28", "2027-01-28"],
  ...extra,
});
const HOY = "2026-12-26";
const RENDER = vencimiento("render");
const NEON = vencimiento("neon", { servicio: "Neon", concepto: "Base de datos", importe: "5.00" });
const WORKSPACE = vencimiento("workspace", {
  servicio: "Google Workspace",
  importe: "7.20",
  vence: "2026-12-02",
  proximo: "2027-01-02",
  dias: 7,
  fechas: ["2026-12-02", "2027-01-02"],
});
const DOMINIO = vencimiento("dominio", {
  servicio: "NIC Argentina",
  concepto: "Dominio oido.com.ar",
  importe: "9800.00",
  moneda: "ARS",
  repite: "anual",
  vence: "2026-12-31",
  proximo: "2026-12-31",
  dias: 5,
  fechas: ["2026-12-31", "2027-12-31"],
});
const PRUEBA = vencimiento("prueba", {
  servicio: "Sentry",
  concepto: "Fin de la prueba",
  importe: null,
  repite: "no",
  vence: "2027-01-15",
  proximo: "2027-01-15",
  dias: 20,
  semaforo: "amarillo",
  fechas: ["2027-01-15"],
});

describe("el almanaque de vencimientos", () => {
  it("se mueve de mes sin pasar por fechas con hora", () => {
    expect(mesDe("2026-12-26")).toBe("2026-12");
    expect(mesMas("2026-12", 1)).toBe("2027-01");
    expect(mesMas("2027-01", -1)).toBe("2026-12");
    expect(mesMas("2026-12", -12)).toBe("2025-12");
    expect(mesMas("2026-12", 24)).toBe("2028-12");
    expect(nombreDelMes("2026-09")).toBe("septiembre");
  });

  it("arma la grilla del mes con la semana que empieza en lunes", () => {
    // Diciembre de 2026 empieza un martes: el lunes 30 es de noviembre.
    const diciembre = grillaDelMes("2026-12");
    expect(diciembre).toHaveLength(35);
    expect(diciembre[0]).toEqual({ fecha: "2026-11-30", dia: 30, fuera: true });
    expect(diciembre[1]).toEqual({ fecha: "2026-12-01", dia: 1, fuera: false });
    expect(diciembre[26]).toEqual({ fecha: "2026-12-26", dia: 26, fuera: false }); // sábado
    expect(diciembre[34]).toEqual({ fecha: "2027-01-03", dia: 3, fuera: true });
    expect(diciembre.filter((d) => !d.fuera)).toHaveLength(31);
  });

  it("un mes que empieza en domingo ocupa seis semanas; febrero de 28 que empieza en lunes, cuatro", () => {
    const noviembre = grillaDelMes("2026-11");
    expect(noviembre).toHaveLength(42);
    expect(noviembre[0].fecha).toBe("2026-10-26");
    expect(noviembre[6].fecha).toBe("2026-11-01");
    expect(noviembre[41].fecha).toBe("2026-12-06");
    const febrero = grillaDelMes("2027-02");
    expect(febrero).toHaveLength(28);
    expect(febrero.every((d) => !d.fuera)).toBe(true);
    expect(febrero[0].fecha).toBe("2027-02-01");
  });

  it("cuenta el 29 de febrero de un año bisiesto", () => {
    const febrero = grillaDelMes("2028-02").filter((d) => !d.fuera);
    expect(febrero).toHaveLength(29);
    expect(febrero[28].fecha).toBe("2028-02-29");
    expect(grillaDelMes("2027-02").some((d) => d.fecha === "2027-02-29")).toBe(false);
  });

  it("pone cada vencimiento en los días que trae `fechas`, sin calcular repeticiones", () => {
    const diciembre = vencimientosDelMes([RENDER, NEON, WORKSPACE, DOMINIO, PRUEBA], "2026-12");
    expect(Object.keys(diciembre).sort()).toEqual(["2026-12-02", "2026-12-28", "2026-12-31"]);
    expect(diciembre["2026-12-28"].map((v) => v.id)).toEqual(["render", "neon"]);
    expect(diciembre["2026-12-31"].map((v) => v.id)).toEqual(["dominio"]);
    // El mensual aparece en el mes siguiente porque el backend mandó esa fecha.
    const enero = vencimientosDelMes([RENDER, NEON, WORKSPACE, DOMINIO, PRUEBA], "2027-01");
    expect(enero["2027-01-28"].map((v) => v.id)).toEqual(["render", "neon"]);
    expect(enero["2027-01-15"].map((v) => v.id)).toEqual(["prueba"]);
    expect(vencimientosDelMes([RENDER], "2027-02")).toEqual({});
  });

  it("lee el importe en centavos enteros", () => {
    expect(enCentavos("7.50")).toBe(750);
    expect(enCentavos("7.5")).toBe(750);
    expect(enCentavos("7")).toBe(700);
    expect(enCentavos("0.07")).toBe(7);
    expect(enCentavos("12500.00")).toBe(1250000);
    expect(enCentavos(null)).toBeNull();
    expect(enCentavos("siete")).toBeNull();
  });

  it("lee el importe que se escribe en el formulario", () => {
    expect(leerImporte("7")).toBe("7.00");
    expect(leerImporte("7,5")).toBe("7.50");
    expect(leerImporte("7,50")).toBe("7.50");
    expect(leerImporte("7.50")).toBe("7.50"); // como viene en la factura
    expect(leerImporte("12.500")).toBe("12500.00"); // el punto con tres cifras detrás es de miles
    expect(leerImporte("1.234.567,89")).toBe("1234567.89");
    expect(leerImporte("$ 12.500")).toBe("12500.00");
    expect(leerImporte("USD 7,20")).toBe("7.20");
    expect(leerImporte("0")).toBe("0.00");
    expect(leerImporte("007")).toBe("7.00");
    // Vacío no es un error: es un recordatorio sin importe.
    expect(leerImporte("")).toBe("");
    expect(leerImporte("   ")).toBe("");
    // Lo que no es un importe no se adivina.
    expect(leerImporte("siete")).toBeNull();
    expect(leerImporte("-5")).toBeNull();
    expect(leerImporte("7,505")).toBeNull();
    expect(leerImporte("1,000,000")).toBeNull();
    expect(leerImporte("12345678901")).toBeNull(); // más de lo que guarda la base
  });

  it("al editar muestra el importe como se escribe", () => {
    expect(importeParaEditar("7.50")).toBe("7,50");
    expect(importeParaEditar("7.00")).toBe("7");
    expect(importeParaEditar("12500.00")).toBe("12500");
    expect(importeParaEditar(null)).toBe("");
    // Ida y vuelta: lo que se muestra se vuelve a leer igual.
    for (const guardado of ["7.50", "7.00", "12500.00", "0.05", "1234567.89"]) {
      expect(leerImporte(importeParaEditar(guardado))).toBe(guardado);
    }
  });

  it("suma por moneda y nunca pesos con dólares", () => {
    const totales = totalesPorMoneda([
      { importe: "7.20", moneda: "USD" },
      { importe: "9800.00", moneda: "ARS" },
      { importe: "5.00", moneda: "USD" },
      { importe: "6.20", moneda: "USD" },
      { importe: null, moneda: "USD" },
    ]);
    // 7,20 + 5 + 6,20 da 18,40 justo (con decimales de coma flotante daría 18,400000000000002).
    expect(totales).toEqual([
      { moneda: "USD", centavos: 1840 },
      { moneda: "ARS", centavos: 980000 },
    ]);
    expect(totalesPorMoneda([{ importe: "1500.50", moneda: "ARS" }])).toEqual([{ moneda: "ARS", centavos: 150050 }]);
    expect(totalesPorMoneda([{ importe: null, moneda: "ARS" }])).toEqual([]);
    expect(totalesPorMoneda([])).toEqual([]);
  });

  it("escribe el importe como se escribe acá", () => {
    expect(textoImporte(700, "USD")).toBe("USD 7");
    expect(textoImporte(750, "USD")).toBe("USD 7,50");
    expect(textoImporte(5, "USD")).toBe("USD 0,05");
    expect(textoImporte(1250000, "ARS")).toBe("$ 12.500");
    expect(textoImporte(123456789, "ARS")).toBe("$ 1.234.567,89");
    expect(textoImporte(100000, "USD")).toBe("USD 1.000");
    expect(textoTotales([{ moneda: "USD", centavos: 1820 }, { moneda: "ARS", centavos: 980000 }])).toBe("USD 18,20 + $ 9.800");
    expect(textoTotales([])).toBe("");
  });

  it("dice el día con su nombre, también para quien no lo ve", () => {
    expect(diaLargo("2026-12-28")).toBe("Lunes 28 de diciembre");
    expect(diaCorto("2026-12-31")).toBe("jue 31 dic");
    expect(diaCorto("2027-01-02")).toBe("sáb 2 ene");
    expect(diaCorto("2026-09-30")).toBe("mié 30 sep");
    expect(diaLargo("2026-12-26")).toBe("Sábado 26 de diciembre");
    expect(diaLargo("2027-01-03")).toBe("Domingo 3 de enero");
    expect(diaLargo("2028-02-29")).toBe("Martes 29 de febrero");
    expect(nombreDelDia("2026-12-31", 2)).toBe("Jueves 31 de diciembre, 2 vencimientos");
    expect(nombreDelDia("2026-12-31", 1)).toBe("Jueves 31 de diciembre, 1 vencimiento");
  });

  it("dice cada cuánto se repite", () => {
    expect(cadaCuanto("mensual")).toBe("Mensual");
    expect(cadaCuanto("anual")).toBe("Anual");
    expect(cadaCuanto("no")).toBeNull();
  });

  it("en el mes de hoy cuenta sólo lo que falta; en los demás, todo", () => {
    const todos = [RENDER, NEON, WORKSPACE, DOMINIO, PRUEBA];
    // El 2 de diciembre (Workspace) ya pasó: quedan Render, Neon y el dominio.
    expect(resumenDelMes(todos, "2026-12", HOY)).toEqual({
      cuando: "este",
      cuantos: 3,
      sinImporte: 0,
      totales: [
        { moneda: "USD", centavos: 1200 },
        { moneda: "ARS", centavos: 980000 },
      ],
    });
    // Lo de hoy todavía cuenta.
    expect(resumenDelMes(todos, "2026-12", "2026-12-28").cuantos).toBe(3);
    expect(resumenDelMes(todos, "2026-12", "2026-12-29").cuantos).toBe(1);
    expect(resumenDelMes(todos, "2027-01", HOY)).toEqual({
      cuando: "futuro",
      cuantos: 4,
      sinImporte: 1,
      totales: [{ moneda: "USD", centavos: 1920 }],
    });
    expect(resumenDelMes(todos, "2026-11", HOY)).toEqual({
      cuando: "pasado",
      cuantos: 2,
      sinImporte: 0,
      totales: [{ moneda: "USD", centavos: 1200 }],
    });
    expect(resumenDelMes(todos, "2027-02", HOY)).toEqual({ cuando: "futuro", cuantos: 0, sinImporte: 0, totales: [] });
  });

  it("agrupa los próximos por mes, en el orden en que vienen", () => {
    const vencido = vencimiento("vencido", { repite: "no", vence: "2026-11-10", proximo: "2026-11-10", dias: -46, fechas: ["2026-11-10"] });
    const lejano = vencimiento("lejano", { repite: "no", vence: "2027-12-05", proximo: "2027-12-05", dias: 344, fechas: ["2027-12-05"] });
    const grupos = proximosPorMes([vencido, RENDER, NEON, DOMINIO, WORKSPACE, PRUEBA, lejano], HOY);
    expect(grupos.map((g) => [g.titulo, g.vencimientos.map((v) => v.id)])).toEqual([
      ["Noviembre 2026", ["vencido"]],
      ["Este mes", ["render", "neon", "dominio"]],
      ["Enero", ["workspace", "prueba"]],
      ["Diciembre 2027", ["lejano"]],
    ]);
    expect(grupos[1].mes).toBe("2026-12");
    expect(proximosPorMes([], HOY)).toEqual([]);
  });
});

describe("clavesDeServicios", () => {
  const catalogo = [
    { clave: "render", nombre: "Render" },
    { clave: "neon", nombre: "Neon" },
    { clave: "github", nombre: "GitHub" },
  ];

  it("reconoce el servicio aunque esté escrito distinto", () => {
    const claves = clavesDeServicios(catalogo, ["render", "  Neon ", "GitHub", "github actions", "Render (backend)", "Néon"]);
    expect(claves).toMatchObject({
      render: "render",
      "  Neon ": "neon",
      GitHub: "github",
      "github actions": "github",
      "Render (backend)": "render",
      Néon: "neon",
    });
  });

  it("reconoce las marcas que el catálogo no tiene", () => {
    expect(clavesDeServicios(catalogo, ["Google Workspace", "linear", "Claude (equipo)", "Googlear"])).toEqual({
      Render: "render",
      Neon: "neon",
      GitHub: "github",
      "Google Workspace": "google",
      linear: "linear",
      "Claude (equipo)": "claude",
    });
  });

  it("lo que no es de ningún servicio queda sin entrada", () => {
    const claves = clavesDeServicios(catalogo, ["Renderizado", "NIC Argentina"]);
    expect(claves).toEqual({ Render: "render", Neon: "neon", GitHub: "github" });
  });
});

describe("«Uso y cupo» en fichas", () => {
  const de = (nombre: string, semaforo: Semaforo, ...porcentajes: number[]): Servicio => ({
    clave: nombre.toLowerCase(),
    nombre,
    para_que: "",
    plan: "",
    panel_url: "",
    medido: semaforo !== "a_mano",
    que_mirar: "",
    semaforo,
    mediciones: porcentajes.map((porcentaje) => ({ nombre: `${porcentaje}`, porcentaje, detalle: "", al_tope: "", semaforo })),
  });

  it("ordena por urgencia y, dentro de cada grupo, como venían", () => {
    const lista = [de("A", "verde", 1), de("B", "sin_dato"), de("C", "amarillo", 81), de("D", "rojo", 96), de("E", "amarillo", 90)];
    expect(porUrgencia(lista).map((s) => s.nombre)).toEqual(["D", "C", "E", "B", "A"]);
    expect(lista[0].nombre).toBe("A");
  });

  it("la ficha muestra la medición más cerca del tope", () => {
    expect(peorMedicion(de("Neon", "rojo", 41, 96.4))?.porcentaje).toBe(96.4);
    expect(peorMedicion(de("Cloudinary", "sin_dato"))).toBeUndefined();
  });

  it.each([
    [[de("Neon", "verde", 1), de("Render", "a_mano")], "Todo en orden"],
    [[de("Resend", "rojo", 96)], "1 para mirar: Resend al 96 %"],
    [[de("Gemini", "amarillo", 82), de("Resend", "rojo", 96)], "2 para mirar: Resend al 96 % y Gemini al 82 %"],
    [[de("Neon", "amarillo", 81), de("Resend", "rojo", 96), de("Gemini", "amarillo", 82)], "3 para mirar: Resend, Neon y Gemini"],
    [[de("Neon", "verde", 1), de("Cloudinary", "sin_dato")], "Lo que se pudo leer está en orden · 1 sin lectura"],
    [[de("Neon", "sin_dato"), de("Cloudinary", "sin_dato"), de("Render", "a_mano")], "No se pudo leer ninguno. Miralos en su panel."],
    [[de("Neon", "sin_dato")], "No se pudo leer ninguno. Miralos en su panel."],
    [[de("Resend", "rojo", 96), de("Cloudinary", "sin_dato")], "1 para mirar: Resend al 96 % · 1 sin lectura"],
  ])("dice qué mirar: %#", (servicios, frase) => {
    expect(fraseDeUso(servicios)).toBe(frase);
  });
});
