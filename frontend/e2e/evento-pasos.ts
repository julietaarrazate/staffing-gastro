import { expect, type Page } from "@playwright/test";
import { enDias } from "./mocks";

/** Cómo se recorre «Publicar para un evento» (tres pasos) en las pruebas. */
export const seguir = async (page: Page) => page.getByRole("button", { name: "Seguir" }).click();

/** Los tres campos del evento: el día, a qué hora entran y a qué hora salen. */
export const horarioDel = (page: Page) => {
  const zona = page.locator("#evento-horario");
  return {
    dia: zona.locator('input[type="date"]'),
    entra: zona.getByLabel("Entra", { exact: true }),
    sale: zona.getByLabel("Sale", { exact: true }),
  };
};

const diaSiguiente = (dia: string) => new Date(Date.parse(`${dia}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** La salida se escribe sólo con la hora: el día lo decide la pantalla. */
function partes(inicio: string, fin: string) {
  const [dia, entra] = inicio.split("T");
  const [diaFin, sale] = fin.split("T");
  const derivado = sale < entra ? diaSiguiente(dia) : dia;
  if (diaFin !== derivado) throw new Error(`Ese horario no se puede poner tocando: ${inicio} → ${fin}`);
  return { dia, entra, sale };
}

/** El horario cargado es éste (y, si termina otro día, la pantalla lo dice). */
export async function esperarHorario(page: Page, inicio: string, fin: string) {
  const { dia, entra, sale } = partes(inicio, fin);
  const campos = horarioDel(page);
  await expect(campos.dia).toHaveValue(dia);
  await expect(campos.entra).toHaveValue(entra);
  await expect(campos.sale).toHaveValue(sale);
  await expect(page.getByTestId("termina-otro-dia")).toHaveCount(fin.slice(0, 10) === dia ? 0 : 1);
}

export const tituloDePaso = (page: Page) => page.locator("[data-paso-titulo]");

/** Suma un puesto (por su nombre en la ficha) y, si se pide, le pone el pago. */
export async function sumarPuesto(page: Page, nombre: RegExp, pago?: string) {
  const ficha = page.getByRole("group", { name: "Tocá un puesto para sumarlo" }).getByRole("button", { name: nombre });
  if (!(await ficha.isVisible())) await page.getByRole("button", { name: "Ver todos los puestos" }).click();
  await ficha.click();
  if (pago !== undefined) await page.getByPlaceholder("15.000").last().fill(pago);
}

export async function ponerHorario(page: Page, inicio = enDias(30, "21:00"), fin = enDias(31, "04:00")) {
  const { dia, entra, sale } = partes(inicio, fin);
  const campos = horarioDel(page);
  await campos.dia.fill(dia);
  await campos.entra.fill(entra);
  await campos.sale.fill(sale);
}

/** Los campos del horario propio de un puesto (el n-ésimo que lo tenga). */
export const horarioPropio = (page: Page, n = 0) => {
  const zona = page.getByTestId("horario-propio").nth(n);
  return {
    dia: zona.getByLabel("Día de este puesto"),
    entra: zona.getByLabel("Entra este puesto"),
    sale: zona.getByLabel("Sale este puesto"),
  };
};

export async function ponerHorarioPropio(page: Page, inicio: string, fin: string, n = 0) {
  const { dia, entra, sale } = partes(inicio, fin);
  const campos = horarioPropio(page, n);
  await campos.dia.fill(dia);
  await campos.entra.fill(entra);
  await campos.sale.fill(sale);
}

export async function esperarHorarioPropio(page: Page, inicio: string, fin: string, n = 0) {
  const { dia, entra, sale } = partes(inicio, fin);
  const campos = horarioPropio(page, n);
  await expect(campos.dia).toHaveValue(dia);
  await expect(campos.entra).toHaveValue(entra);
  await expect(campos.sale).toHaveValue(sale);
}

/** Del paso 1 al último con un mozo y todo puesto, sin publicar. */
export async function hastaElUltimoPaso(page: Page, { pago = "30000", nombre = "Boda Martínez" } = {}) {
  await sumarPuesto(page, /^Mozo/, pago);
  await seguir(page);
  await ponerHorario(page);
  await seguir(page);
  await expect(page.getByLabel("Nombre del evento")).toBeVisible();
  if (nombre) await page.getByLabel("Nombre del evento").fill(nombre);
}

/** Del paso 1 al 2 con un mozo y su pago; deja el horario puesto. */
export async function hastaCuando(page: Page, pago = "30000") {
  await sumarPuesto(page, /^Mozo/, pago);
  await seguir(page);
  await ponerHorario(page);
}

/** Del paso 2 al último, con el nombre escrito. */
export async function alUltimoPaso(page: Page, nombre = "Boda Martínez") {
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill(nombre);
}
