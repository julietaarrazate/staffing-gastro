import { expect, type Page } from "@playwright/test";
import { enDias } from "./mocks";

/** Cómo se recorre «Publicar para un evento» (tres pasos) en las pruebas. */
export const seguir = async (page: Page) => page.getByRole("button", { name: "Seguir" }).click();

/** Inicio y fin del evento (su nombre accesible cambia al cargarlos). */
export const horarioDel = (page: Page) => page.locator("#evento-horario input");

export const tituloDePaso = (page: Page) => page.locator("[data-paso-titulo]");

/** Suma un puesto (por su nombre en la ficha) y, si se pide, le pone el pago. */
export async function sumarPuesto(page: Page, nombre: RegExp, pago?: string) {
  const ficha = page.getByRole("group", { name: "Tocá un puesto para sumarlo" }).getByRole("button", { name: nombre });
  if (!(await ficha.isVisible())) await page.getByRole("button", { name: "Ver todos los puestos" }).click();
  await ficha.click();
  if (pago !== undefined) await page.getByPlaceholder("15.000").last().fill(pago);
}

export async function ponerHorario(page: Page, inicio = enDias(30, "21:00"), fin = enDias(31, "04:00")) {
  await horarioDel(page).nth(0).fill(inicio);
  await horarioDel(page).nth(1).fill(fin);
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
