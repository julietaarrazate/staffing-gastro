import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * Mi plan en tarjetas (ADR-0033, 2026-12-05; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/miplan.html`), a 1440 y 1920 px:
 * el encabezado sin cielo y alineado al logo, «Tu plan» (8 columnas) y «Este
 * mes» (4) a la misma altura, los tres planes con la misma y y la misma altura,
 * los botones al pie a la misma y, un solo ámbar en el contenido (el caso
 * normal y el vencido) y sin scroll de costado. A 390 sigue el cielo de hoy.
 * Toda la API mockeada.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, ancho: number, caso: "suscripcion_comercio" | "suscripcion_cobro_pendiente", extra: Record<string, unknown> = {}, alto = 900) {
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_employer"))));
  await page.route("**/api/v1/subscription", (r) => r.fulfill(json(deContrato(caso, extra))));
  await page.route("**/api/v1/subscription/plans", (r) => r.fulfill(json(deContrato("planes"))));
  await page.goto("/subscription");
  await expect(page.getByRole("heading", { level: 2, name: "Planes disponibles" })).toBeVisible();
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** Los botones ámbar visibles del contenido (la barra de arriba tiene el suyo). */
const ambarEnElContenido = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
    }).length
  );

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: encabezado sin cielo alineado al logo, «Tu plan» y «Este mes» parejas, planes parejos, un solo tomate`, async ({ page }) => {
    await abrir(page, ancho, "suscripcion_comercio");

    // Encabezado: sin cielo ni nube, el título y la bajada a la x del logo de la barra.
    const logo = await box(page, "header.barra-compu a");
    const titulo = await box(page, "main h1");
    expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
    const cielo = page.locator(".cielo-compu");
    expect(await cielo.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    await expect(page.locator(".app-cielo svg:visible")).toHaveCount(0);
    await expect(page.getByText("Gestioná la suscripción de tu comercio a Oído.")).toBeVisible();

    // Fila 1: «Tu plan» (8) y «Este mes» (4), misma y y misma altura.
    const fila = page.getByTestId("plan-franja").locator(":scope > *");
    await expect(fila).toHaveCount(2);
    const tuPlan = (await fila.first().boundingBox())!;
    const esteMes = (await fila.last().boundingBox())!;
    expect(Math.abs(tuPlan.x - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(tuPlan.y - esteMes.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(tuPlan.height - esteMes.height)).toBeLessThanOrEqual(1);
    expect(Math.abs((tuPlan.width + 20) / (esteMes.width + 20) - 2)).toBeLessThan(0.05);
    await expect(fila.first()).toContainText("Tu plan");
    await expect(fila.first()).toContainText("Activo");
    await expect(fila.last()).toContainText("Este mes");
    await expect(fila.last()).toContainText("turnos completados este mes");

    // Fila 2: tres planes, la misma y y la misma altura, los botones al pie a la misma y.
    const planes = page.getByTestId("planes-grilla").locator(":scope > *");
    await expect(planes).toHaveCount(3);
    const cajas = await Promise.all([0, 1, 2].map(async (i) => (await planes.nth(i).boundingBox())!));
    for (const c of cajas) {
      expect(Math.abs(c.y - cajas[0].y)).toBeLessThanOrEqual(1);
      expect(Math.abs(c.height - cajas[0].height)).toBeLessThanOrEqual(1);
    }
    const botones = await Promise.all([0, 1, 2].map(async (i) => (await planes.nth(i).getByRole("button").boundingBox())!));
    for (const b of botones) expect(Math.abs(b.y - botones[0].y)).toBeLessThanOrEqual(1);
    // Los nombres y los precios también a la misma y.
    const nombres = await planes.evaluateAll((els) => els.map((e) => e.querySelector("h3")!.getBoundingClientRect().y));
    expect(Math.max(...nombres) - Math.min(...nombres)).toBeLessThanOrEqual(1);
    const precios = await planes.evaluateAll((els) => els.map((e) => e.querySelector(".indicador-compu-numero")!.getBoundingClientRect().y));
    expect(Math.max(...precios) - Math.min(...precios)).toBeLessThanOrEqual(1);
    // Los bordes de las dos filas coinciden: el primero con «Tu plan»; el último con «Este mes».
    expect(Math.abs(cajas[0].x - tuPlan.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(cajas[2].x + cajas[2].width - (esteMes.x + esteMes.width))).toBeLessThanOrEqual(1);
    // El plan actual con el anillo azul hondo de 2 px; los otros, no.
    expect(await planes.first().evaluate((e) => getComputedStyle(e).boxShadow)).toContain("inset");
    expect(await planes.nth(1).evaluate((e) => getComputedStyle(e).boxShadow)).not.toContain("inset");
    await expect(planes.first()).toContainText("Tu plan actual");

    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: con el plan vencido el único tomate es «Pagar el mes» de «Tu plan»`, async ({ page }) => {
    await abrir(page, ancho, "suscripcion_cobro_pendiente", { status: "vencida" });
    const tuPlan = page.getByTestId("plan-franja").locator(":scope > *").first();
    await expect(tuPlan.getByRole("button", { name: "Pagar el mes" })).toBeVisible();
    expect(await ambarEnElContenido(page)).toBe(1);
    const ambar = await tuPlan.getByRole("button", { name: "Pagar el mes" }).evaluate((e) => getComputedStyle(e).backgroundImage);
    expect(ambar).toContain("rgb(184, 50, 28)");
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: con el cobro activo aparece «Baja y arrepentimiento», una tarjeta a todo el ancho debajo de los planes`, async ({ page }) => {
    await abrir(page, ancho, "suscripcion_comercio", {
      status: "activa", billing_enabled: true, can_publish: true, renews: true, paid_until: "2099-12-30T00:00:00-03:00", withdrawal_until: "2099-12-10",
    });
    const baja = page.locator(".tarjeta-compu", { has: page.getByRole("heading", { name: "Baja y arrepentimiento" }) });
    await expect(baja).toBeVisible();
    await expect(baja.getByRole("button", { name: "Dar de baja" })).toBeVisible();
    await expect(baja.getByRole("button", { name: "Arrepentirme" })).toBeVisible();
    const planes = page.getByTestId("planes-grilla").locator(":scope > *");
    const primero = (await planes.first().boundingBox())!;
    const ultimo = (await planes.last().boundingBox())!;
    const b = (await baja.boundingBox())!;
    expect(b.y).toBeGreaterThan(primero.y + primero.height);
    expect(Math.abs(b.x - primero.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.x + b.width - (ultimo.x + ultimo.width))).toBeLessThanOrEqual(1);
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });
}

test("a 390 sigue el encabezado de arriba (negro liso), con la vuelta, y la franja es una sola tarjeta", async ({ page }) => {
  await abrir(page, 390, "suscripcion_comercio", {}, 844);
  const cielo = page.locator(".app-cielo");
  // ADR-0039: arriba ya no hay degradé de cielo; es el negro liso.
  expect(await cielo.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).backgroundImage])).toEqual(["rgb(10, 10, 10)", "none"]);
  await expect(cielo.getByRole("link", { name: "Volver al perfil" })).toBeVisible();
  await expect(page.getByTestId("plan-franja").locator(":scope > *")).toHaveCount(1);
  await expect(page.locator(".tarjeta-compu")).toHaveCount(0);
  await sinScrollLateral(page);
});
