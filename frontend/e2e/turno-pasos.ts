import { expect, type Page } from "@playwright/test";
import { elegirPuesto, enDias } from "./mocks";

/**
 * Cómo se recorre «Publicar turno» en las pruebas: «El turno» (el almanaque y
 * un renglón por dato, cada uno en su hoja) y «Publicar». El turno es en un
 * local del comercio (ADR-0063): sin `mockLocales` no se puede seguir.
 */
export const LOCAL = {
  id: "local-1",
  name: "Palermo",
  address: "Thames 1810",
  city: "Palermo, CABA",
  latitude: -34.5889,
  longitude: -58.4297,
  is_main: true,
  status: "validado" as const,
  rejection_reason: null,
};

export type LocalMock = Omit<typeof LOCAL, "status" | "rejection_reason"> & {
  status: "validado" | "en_revision" | "rechazado";
  rejection_reason: string | null;
};

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Los locales del comercio y la regla del servidor. */
export async function mockLocales(
  page: Page,
  { locales = [LOCAL], obligatorio = false }: { locales?: LocalMock[]; obligatorio?: boolean } = {}
) {
  await page.route("**/api/v1/companies/me/locations", (route) =>
    route.request().method() === "GET" ? route.fulfill(json(locales)) : route.fallback()
  );
  await page.route("**/api/v1/shifts/publish-rules", (route) =>
    route.fulfill(json({ locales_validados_obligatorio: obligatorio }))
  );
}

export const seguir = async (page: Page) => page.getByRole("button", { name: "Seguir", exact: true }).click();
export const hoja = (page: Page, nombre: string) => page.getByRole("dialog", { name: nombre, exact: true });
export const renglonDelDia = (page: Page) => page.locator("#turno-dia button[aria-expanded]");
export const almanaque = (page: Page) => page.getByTestId("almanaque-turno");

/** Toca el día en el almanaque (abriéndolo y pasando de mes si hace falta). */
export async function elegirDia(page: Page, dia: string) {
  const mes = dia.slice(0, 7);
  await expect(page.locator("#turno-dia [data-mes]").first()).toBeAttached();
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

export async function ponerHoras(page: Page, entra: string, sale: string) {
  await page.locator("#turno-horario button").click();
  const caja = hoja(page, "Horario");
  await caja.getByLabel("Entra", { exact: true }).fill(entra);
  await caja.getByLabel("Sale", { exact: true }).fill(sale);
  await caja.getByRole("button", { name: "Listo" }).click();
  await expect(caja).toHaveCount(0);
}

/** Con «AAAA-MM-DDTHH:mm»; el día de salida lo decide la pantalla. */
export async function ponerHorario(page: Page, inicio = enDias(30, "20:00"), fin = enDias(30, "23:00")) {
  await elegirDia(page, inicio.slice(0, 10));
  await ponerHoras(page, inicio.slice(11), fin.slice(11));
}

export async function ponerPago(page: Page, monto: string) {
  await page.locator("#turno-pago button").click();
  const caja = hoja(page, "Pago por el turno");
  await caja.getByLabel("Pago por la jornada, en pesos").fill(monto);
  await caja.getByRole("button", { name: "Listo" }).click();
  await expect(caja).toHaveCount(0);
}

/** Puesto, día, horas y pago, sin tocar «Seguir». */
export async function armarTurno(
  page: Page,
  { puesto = "Mozo/a", inicio = enDias(30, "20:00"), fin = enDias(30, "23:00"), pago = "15000" } = {}
) {
  await elegirPuesto(page, puesto);
  await ponerPago(page, pago);
  await ponerHorario(page, inicio, fin);
}

/** Hasta «Publicar», con «Publicar turno» a la vista. */
export async function hastaPublicarTurno(page: Page, datos: Parameters<typeof armarTurno>[1] = {}) {
  await armarTurno(page, datos);
  await seguir(page);
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeEnabled();
}

