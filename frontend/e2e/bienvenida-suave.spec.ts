import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * La bienvenida con la dirección suave (ADR-0028, 2026-11-21,
 * docs/historial/2026-11-21-acceso-direccion-suave.md): el cielo con el «oído»
 * y el título en letra normal, la hoja con el paso, un solo ámbar, sin
 * relieve. Las pantallas de acceso ya no van acá: desde el ADR-0038 llevan la
 * estética de la landing (`acceso-pase.spec.ts`).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const ambares = (page: Page) =>
  page.locator("button:visible, a:visible").evaluateAll(
    (els) =>
      els.filter(
        (el) =>
          /rgb\(184, 50, 28\)/.test(getComputedStyle(el).backgroundImage) ||
          getComputedStyle(el).backgroundColor === "rgb(217, 119, 6)",
      ).length,
  );

async function cieloYHoja(page: Page, titulo: string | RegExp) {
  const h1 = page.getByRole("heading", { level: 1, name: titulo });
  await expect(h1).toHaveClass(/titulo-pantalla/);
  await expect(h1.locator("xpath=..")).toHaveClass(/app-cielo/);
  await expect(page.locator(".estilo-suave .hoja")).toBeVisible();
  // El «oído» plano del cielo (el del Inicio), sin el fileteado ni la brocha.
  await expect(page.locator(".app-cielo").getByRole("link", { name: "Inicio" })).toBeVisible();
  await expect(page.locator(".app-cielo svg")).toHaveCount(0);
  // Sin relieve, sin filete de antes, sin letra serif ni brocha.
  await expect(page.locator(".tarjeta-relieve, .letra-cartel")).toHaveCount(0);
  await expect(h1).not.toHaveCSS("font-family", /Young Serif/);
  // Sin encabezado de visitante: el «oído» del cielo lo reemplaza.
  await expect(page.locator("header")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

for (const rol of ["employer", "worker"] as const) {
  test(`la bienvenida de ${rol}: el cielo con los pasos tachados y la hoja con el paso`, async ({ page }) => {
    await setTheme(page, "light");
    await skipSplash(page);
    await injectSession(page);
    await blockExternalHosts(page);
    await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
    await mockEmptyNotifications(page);
    await page.route("**/api/v1/auth/me", (r) =>
      r.fulfill(json({ id: "u", email: "n@oido.test", full_name: "Nuevo", role: rol, status: "activo", is_active: true, is_verified: true })),
    );
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ detail: "no" }, 404)));
    await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json({ detail: "no" }, 404)));
    await page.goto(rol === "employer" ? "/bienvenida" : "/bienvenida?paso=zona");
    await cieloYHoja(page, rol === "employer" ? /Cómo se llama tu comercio/ : /Dónde querés trabajar/);
    const pasos = page.locator(".app-cielo").getByRole("list", { name: /^Paso 1 de/ });
    await expect(pasos).toBeVisible();
    if (rol === "employer") {
      await page.getByRole("textbox", { name: "Nombre del comercio" }).fill("Bar Lavalle");
      expect(await ambares(page)).toBe(1);
      await page.getByRole("button", { name: "Continuar" }).click();
      const paso2 = page.getByRole("list", { name: "Paso 2 de 2: Ubicación" });
      await expect(paso2.locator("li").first().locator("svg.tacha")).toHaveCount(1);
      // Sin dirección elegida, «Terminar» está apagado y dice qué falta.
      await expect(page.getByTestId("falta-para-seguir")).toHaveText("Elegí la dirección en el mapa para terminar.");
    } else {
      // «Continuar» está desactivado hasta elegir la zona: ningún ámbar todavía.
      await expect(page.getByTestId("falta-para-seguir")).toHaveText("Elegí tu barrio para seguir.");
      expect(await ambares(page)).toBe(0);
    }
  });
}
