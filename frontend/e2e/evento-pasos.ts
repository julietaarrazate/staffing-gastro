import { expect, type Page } from "@playwright/test";
import { enDias } from "./mocks";

/**
 * Cómo se recorre «Publicar para un evento» en las pruebas: un paso para armarlo
 * (el almanaque, los puestos, el horario y el lugar, cada uno en su hoja) y
 * otro para publicar.
 */
export const seguir = async (page: Page) => page.getByRole("button", { name: "Seguir" }).click();

export const tituloDePaso = (page: Page) => page.locator("[data-paso-titulo]");

/** Un renglón por puesto ya sumado. */
export const renglones = (page: Page) => page.locator('li[id^="rol-"]');
export const renglonDe = (page: Page, nombre: string) => renglones(page).filter({ hasText: nombre }).getByRole("button");

export const almanaque = (page: Page) => page.getByTestId("almanaque-evento");
/** El renglón con el día ya elegido, que abre y cierra el almanaque. */
export const renglonDelDia = (page: Page) => page.locator("#evento-horario-dia button[aria-expanded]");
export const hoja = (page: Page, nombre: string) => page.getByRole("dialog", { name: nombre, exact: true });

/** «sábado 9 de enero», como lo dice la pantalla. */
export const diaEnPalabras = (dia: string) =>
  new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
    .format(new Date(`${dia}T12:00:00Z`))
    .replace(/[.,]/g, "");

/** Toca el día en el almanaque (abriéndolo y pasando de mes si hace falta). */
export async function elegirDia(page: Page, dia: string) {
  const mes = dia.slice(0, 7);
  await expect(page.locator("#evento-horario-dia [data-mes]").first()).toBeAttached();
  const renglon = renglonDelDia(page);
  if ((await renglon.count()) && (await renglon.getAttribute("aria-expanded")) === "false") await renglon.click();
  const hojaDelMes = almanaque(page).locator("[data-mes]").first();
  // Sin movimiento, la hoja cambia en el acto.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (let i = 0; i < 24; i++) {
    const visto = (await hojaDelMes.getAttribute("data-mes"))!;
    if (visto === mes) break;
    await almanaque(page).getByRole("button", { name: visto < mes ? "Mes siguiente" : "Mes anterior" }).click();
    await expect(hojaDelMes).not.toHaveAttribute("data-mes", visto);
  }
  await hojaDelMes.locator(`button[data-fecha="${dia}"]`).click();
  await page.emulateMedia({ reducedMotion: null });
}

const diaSiguiente = (dia: string) => new Date(Date.parse(`${dia}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** La salida se escribe sólo con la hora: el día lo decide la pantalla. */
function partes(inicio: string, fin: string) {
  const [dia, entra] = inicio.split("T");
  const [diaFin, sale] = fin.split("T");
  const derivado = sale < entra ? diaSiguiente(dia) : dia;
  if (diaFin !== derivado) throw new Error(`Ese horario no se puede poner tocando: ${inicio} → ${fin}`);
  return { dia, entra, sale };
}

/** Los dos campos de la hoja «Horario». */
export async function abrirHorario(page: Page) {
  await page.locator("#evento-horario-entra button").click();
  const caja = hoja(page, "Horario");
  return {
    caja,
    entra: caja.getByLabel("Entra", { exact: true }),
    sale: caja.getByLabel("Sale", { exact: true }),
    listo: () => caja.getByRole("button", { name: "Listo" }).click(),
  };
}

export async function ponerHoras(page: Page, entra: string, sale: string) {
  const campos = await abrirHorario(page);
  await campos.entra.fill(entra);
  await campos.sale.fill(sale);
  await campos.listo();
  await expect(campos.caja).toHaveCount(0);
}

export async function ponerHorario(page: Page, inicio = enDias(30, "21:00"), fin = enDias(31, "04:00")) {
  const { dia, entra, sale } = partes(inicio, fin);
  await elegirDia(page, dia);
  await ponerHoras(page, entra, sale);
}

/** El horario cargado es éste (y, si termina otro día, la pantalla lo dice). */
export async function esperarHorario(page: Page, inicio: string, fin: string) {
  const { dia, entra, sale } = partes(inicio, fin);
  await expect(page.locator("#evento-horario-dia")).toContainText(diaEnPalabras(dia));
  const renglon = page.locator("#evento-horario-entra");
  await expect(renglon).toContainText(`${entra} a ${sale}`);
  await expect(renglon.getByText(/termina el/)).toHaveCount(fin.slice(0, 10) === dia ? 0 : 1);
}

/** Suma un puesto desde su hoja: cuál, cuántas personas y cuánto se paga. */
export async function sumarPuesto(page: Page, nombre: RegExp, pago = "15000", cuantos = 1) {
  await page.locator("#evento-puestos button").click();
  const caja = hoja(page, "Sumar un puesto");
  const ficha = caja.getByRole("group", { name: "Puesto" }).getByRole("button", { name: nombre });
  if (!(await ficha.isVisible())) await caja.getByRole("button", { name: "Ver más puestos" }).click();
  await ficha.click();
  for (let i = 1; i < cuantos; i++) await caja.getByRole("button", { name: "Una persona más" }).click();
  await caja.getByPlaceholder("25.000").fill(pago);
  await caja.getByRole("button", { name: "Sumar al evento" }).click();
  await expect(caja).toHaveCount(0);
}

/** El horario propio de un puesto, adentro de su hoja (que tiene que estar abierta). */
export const horarioPropio = (page: Page) => {
  const zona = page.getByTestId("horario-propio");
  return {
    dia: zona.getByLabel("Día de este puesto"),
    entra: zona.getByLabel("Entra este puesto"),
    sale: zona.getByLabel("Sale este puesto"),
  };
};

export const cerrarHoja = async (page: Page) => {
  await page.getByRole("dialog").getByRole("button", { name: "Listo" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

/** Abre el puesto y le da un horario propio (arranca con el del evento). */
export async function otroHorario(page: Page, nombre: string) {
  await renglonDe(page, nombre).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entra a otra hora" }).click();
}

export async function ponerHorarioPropio(page: Page, inicio: string, fin: string) {
  const { dia, entra, sale } = partes(inicio, fin);
  const campos = horarioPropio(page);
  await campos.dia.fill(dia);
  await campos.entra.fill(entra);
  await campos.sale.fill(sale);
}

export async function esperarHorarioPropio(page: Page, inicio: string, fin: string) {
  const { dia, entra, sale } = partes(inicio, fin);
  const campos = horarioPropio(page);
  await expect(campos.dia).toHaveValue(dia);
  await expect(campos.entra).toHaveValue(entra);
  await expect(campos.sale).toHaveValue(sale);
}

export const abrirLugar = async (page: Page) => {
  await page.locator("#evento-zona button").click();
  return hoja(page, "Lugar");
};

/** Elige un barrio en la hoja «Lugar» y la cierra. */
export async function elegirBarrio(page: Page, barrio: string) {
  const caja = await abrirLugar(page);
  await caja.getByRole("radio", { name: barrio, exact: true }).check();
  await cerrarHoja(page);
}

/** Del primer paso al último con un mozo y todo puesto, sin publicar. */
export async function hastaElUltimoPaso(page: Page, { pago = "30000", nombre = "Boda Martínez" } = {}) {
  await armar(page, pago);
  await seguir(page);
  await expect(page.getByLabel("Nombre del evento")).toBeVisible();
  if (nombre) await page.getByLabel("Nombre del evento").fill(nombre);
}

/** El primer paso entero: un mozo con su pago, el día y las horas. */
export async function armar(page: Page, pago = "30000") {
  await sumarPuesto(page, /^Mozo/, pago);
  await ponerHorario(page);
}

/** Al último paso, con el nombre escrito. */
export async function alUltimoPaso(page: Page, nombre = "Boda Martínez") {
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill(nombre);
}
