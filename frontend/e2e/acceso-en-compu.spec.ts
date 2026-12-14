import { test, expect } from "@playwright/test";
import { blockExternalHosts, skipSplash } from "./mocks";

/**
 * El acceso en la compu (2026-11-24, `docs/planning/ESCRITORIO_PANTALLAS.md`,
 * renglón 18): desde `lg` va en dos tarjetas, la del formulario y la de qué
 * es Oído. En el celular, una sola columna y sin el bloque de qué es Oído (el
 * formulario va primero). Desde el ADR-0038 (2026-12-14) llevan la estética
 * de la landing «Pase»: la disposición es la misma.
 */
const QUE_ES = "Turnos de gastronomía en CABA";

// ADR-0033 (2026-12-08): desde `lg` son dos tarjetas en la grilla (el formulario y la de Oído), una
// al lado de la otra a la misma y; el título va sobre el lienzo.
for (const ruta of ["/login", "/register", "/register?rol=trabajador"]) {
  test(`${ruta} en la compu: dos tarjetas lado a lado, sin desborde`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await skipSplash(page);
    await blockExternalHosts(page);
    await page.goto(ruta);
    const lateral = page.locator(".acceso > .acceso-lateral");
    const hoja = page.locator(".acceso > .acceso-hoja");
    await expect(page.getByText(QUE_ES)).toBeVisible();
    const c = (await lateral.boundingBox())!;
    const h = (await hoja.boundingBox())!;
    // La tarjeta del formulario va a la izquierda y la de Oído a su lado, a 20 px.
    expect(c.x).toBeGreaterThanOrEqual(h.x + h.width + 18);
    expect(Math.abs(h.y - c.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(h.height - c.height)).toBeLessThanOrEqual(1);
    expect(await page.locator("h1").count()).toBe(1);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(ancho).toBeLessThanOrEqual(0);
  });
}

test("/login en el celular: una columna y sin el bloque de qué es Oído", async ({ page }) => {
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  await expect(page.getByText(QUE_ES)).toBeHidden();
  const c = (await page.locator(".acceso > .acceso-pase-arriba").boundingBox())!;
  const h = (await page.locator(".acceso > .acceso-hoja").boundingBox())!;
  expect(h.y).toBeGreaterThan(c.y + c.height - 40);
});

// ADR-0033: a 1440 px el título y el logo de la barra en la grilla (48 px), y las dos tarjetas de borde a borde de la grilla.
test("/login a 1440 px: el título alineado al logo y las tarjetas de borde a borde de la grilla", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.goto("/login");
  await expect(page.getByText(QUE_ES)).toBeVisible();
  const h = (await page.locator(".acceso > .acceso-hoja").boundingBox())!;
  const c = (await page.locator(".acceso > .acceso-lateral").boundingBox())!;
  expect(h.x).toBe(48);
  expect(Math.round(c.x + c.width)).toBe(1440 - 48);
  const logo = (await page.locator("header").getByRole("link", { name: "Inicio" }).boundingBox())!;
  const titulo = (await page.locator("h1").boundingBox())!;
  expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
  // El campo queda dentro de la tarjeta del formulario.
  const campo = (await page.getByLabel("Email").boundingBox())!;
  expect(campo.x + campo.width).toBeLessThanOrEqual(h.x + h.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
