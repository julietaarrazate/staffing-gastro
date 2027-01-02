import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { hoja, mockLocales } from "./turno-pasos";

/**
 * El puesto de «Publicar turno» (dibujo 15, 2027-01-01): un renglón que abre la
 * hoja «¿Qué puesto?», agrupada por sector y con el color de cada uno. Tocar
 * uno lo elige y cierra. «Seguir» queda a la vista arriba de la barra.
 */
const EMPLOYER = { id: "user-1", email: "comercio@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true };
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, ancho = 390, alto = 844, tema: "light" | "dark" = "light") {
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) => route.fulfill(json(route.request().method() === "GET" ? [] : {})));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(EMPLOYER)));
  await mockLocales(page);
  await page.goto("/shifts/new");
  await expect(page.locator("#turno-puesto")).toContainText("Elegí el puesto");
}

const renglon = (page: Page) => page.locator("#turno-puesto button");
const laHoja = (page: Page) => hoja(page, "¿Qué puesto?");
const puestos = (page: Page) => laHoja(page).getByRole("group").getByRole("button");
const seguir = (page: Page) => page.getByRole("button", { name: "Seguir", exact: true });

/** ¿El botón se ve entero, arriba de la barra de abajo? */
const aLaVista = (page: Page) =>
  seguir(page).evaluate((boton) => {
    const c = boton.getBoundingClientRect();
    const encima = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
    const barra = document.querySelector(".barra-app")?.getBoundingClientRect();
    return c.height > 0 && c.top >= 0 && c.bottom <= (barra && barra.height > 0 ? barra.top : innerHeight) && boton.closest("[data-pie]")!.contains(encima);
  });

test("unos pocos a la vista por sector y, con «Ver los 20», todos de a tres por fila", async ({ page }) => {
  await abrir(page);
  await renglon(page).click();
  for (const sector of ["Salón", "Cocina", "Barra"]) await expect(laHoja(page).getByRole("group", { name: sector })).toBeVisible();
  await expect(puestos(page)).toHaveCount(7);
  await laHoja(page).getByRole("button", { name: "Ver los 20" }).click();
  await expect(puestos(page)).toHaveCount(20);
  const arribas = await laHoja(page)
    .getByRole("group", { name: "Salón" })
    .getByRole("button")
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(arribas.slice(0, 3).every((y) => y === arribas[0])).toBe(true);
  expect(arribas[3]).toBeGreaterThan(arribas[0]);
});

test("tocar un puesto lo elige y cierra la hoja; al volver a abrirla está marcado y se puede cambiar", async ({ page }) => {
  await abrir(page);
  await renglon(page).click();
  await laHoja(page).getByRole("button", { name: "Mozo/a", exact: true }).click();
  await expect(laHoja(page)).toHaveCount(0);
  await expect(page.locator("#turno-puesto")).toContainText("Mozo/a");
  await expect(page.locator("#turno-puesto")).toContainText("Cambiar");

  await renglon(page).click();
  await expect(laHoja(page).getByRole("button", { name: "Mozo/a", exact: true })).toHaveAttribute("aria-pressed", "true");
  await laHoja(page).getByRole("button", { name: "Runner", exact: true }).click();
  await expect(page.locator("#turno-puesto")).toContainText("Runner");
  await expect(page.locator("#turno-puesto")).not.toContainText("Mozo/a");
});

for (const [ancho, alto] of [[390, 844], [320, 568], [1440, 900]]) {
  test(`a ${ancho} × ${alto} «Seguir» queda a la vista arriba de la barra`, async ({ page }) => {
    await abrir(page, ancho, alto);
    // En el celular el pie acompaña; en la compu está al final de la tarjeta.
    for (const y of ancho < 1024 ? [0, 100, 100000] : [100000]) {
      await page.evaluate((arriba) => window.scrollTo(0, arriba), y);
      await expect.poll(() => aLaVista(page), `con la página en ${y}`).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

for (const tema of ["light", "dark"] as const) {
  test(`${tema}: cada puesto lleva el color de su sector, y el elegido va en el renglón con el suyo`, async ({ page }) => {
    await abrir(page, 390, 844, tema);
    await renglon(page).click();
    const fondo = (puesto: string) =>
      laHoja(page).locator(`[data-oficio="${puesto}"]`).first().evaluate((e) => getComputedStyle(e).backgroundColor);
    const salon = await fondo("mozo");
    const cocina = await fondo("cocinero");
    const barra = await fondo("bartender");
    expect(new Set([salon, cocina, barra]).size).toBe(3);
    expect(await fondo("runner")).toBe(salon);
    await laHoja(page).getByRole("button", { name: "Bartender", exact: true }).click();
    await expect(page.locator('#turno-puesto [data-oficio="bartender"]')).toHaveCSS("background-color", barra);
  });
}
