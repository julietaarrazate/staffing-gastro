import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * Mi plan con la dirección suave (ADR-0028, 2026-11-21,
 * docs/historial/2026-11-21-mi-plan-direccion-suave.md; sin maqueta): el cielo
 * corto con el título y la vuelta al perfil, la hoja con el plan actual, los
 * planes y la baja como tarjetas suaves, y **un solo botón ámbar**. Los
 * textos, los precios y las acciones son los de antes. Renderizado, en claro
 * y de noche.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function miPlan(page: Page, caso: "suscripcion_comercio" | "suscripcion_cobro_pendiente", extra: Record<string, unknown> = {}, tema: "light" | "dark" = "light") {
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_employer"))));
  await page.route("**/api/v1/subscription", (r) => r.fulfill(json(deContrato(caso, extra))));
  await page.route("**/api/v1/subscription/plans", (r) => r.fulfill(json(deContrato("planes"))));
  await page.goto("/subscription");
  await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
  await expect(page.getByRole("heading", { level: 2, name: "Planes disponibles" })).toBeVisible();
}

/** Los botones y links a la vista con el tomate del botón principal. */
const ambares = (page: Page) =>
  page.locator("main a, main button").evaluateAll((els) =>
    els
      .filter((el) => getComputedStyle(el).backgroundImage.includes("rgb(184, 50, 28)") && !(el as HTMLButtonElement).disabled)
      .map((el) => (el.textContent ?? "").trim())
  );

for (const tema of ["light", "dark"] as const) {
  test(`${tema}: arriba el título y la vuelta, y los planes como tarjetas con filete sobre la hoja`, async ({ page }) => {
    await miPlan(page, "suscripcion_comercio", {}, tema);
    const cielo = page.locator(".app-cielo");
    await expect(cielo.getByRole("heading", { level: 1 })).toHaveText("Mi plan");
    await expect(cielo.getByRole("link", { name: "Volver al perfil" })).toHaveAttribute("href", "/profile");
    await expect(cielo).toContainText("Gestioná la suscripción de tu comercio a Oído.");
    // ADR-0039: tarjetas planas; el borde es un filete de 1 px, sin sombra difusa.
    const tarjetas = page.locator(".hoja .tarjeta-suave");
    expect(await tarjetas.count()).toBeGreaterThanOrEqual(4);
    const filete = tema === "dark" ? "rgba(255, 255, 255, 0.14) 0px 0px 0px 1px" : "rgba(10, 10, 10, 0.1) 0px 0px 0px 1px";
    for (const sombra of await tarjetas.evaluateAll((els) => els.map((el) => getComputedStyle(el).boxShadow))) {
      expect(sombra).toBe(filete);
    }
    // Los precios y los nombres, los de siempre.
    for (const texto of ["Inicial", "Básico", "Pro", "$9.900", "$20.000", "$45.000"]) {
      await expect(page.locator(".hoja")).toContainText(texto);
    }
  });
}

test("en la beta, un solo tomate: el plan siguiente al actual; los demás, quietos", async ({ page }) => {
  await miPlan(page, "suscripcion_comercio");
  expect(await ambares(page)).toEqual(["Mejorá tu plan"]);
  // El ámbar es el de Básico (el siguiente a Inicial), no el de Pro.
  const basico = page.locator(".tarjeta-suave", { has: page.getByRole("heading", { name: "Básico" }) });
  const pro = page.locator(".tarjeta-suave", { has: page.getByRole("heading", { name: "Pro" }) });
  const fondo = (el: Element) => getComputedStyle(el).backgroundImage;
  expect(await basico.getByRole("button", { name: "Mejorá tu plan" }).evaluate(fondo)).toContain("rgb(184, 50, 28)");
  expect(await pro.getByRole("button", { name: "Mejorá tu plan" }).evaluate(fondo)).not.toContain("rgb(184, 50, 28)");
  // Pro se sigue pudiendo elegir.
  await expect(pro.getByRole("button", { name: "Mejorá tu plan" })).toBeEnabled();
});

test("con el cobro prendido y falta pagar, el único tomate es «Pagar el mes» de arriba", async ({ page }) => {
  await miPlan(page, "suscripcion_cobro_pendiente");
  expect(await ambares(page)).toEqual(["Pagar el mes"]);
  // Los planes superiores siguen ahí, sin acento.
  await expect(page.getByRole("button", { name: "Mejorá tu plan" })).toHaveCount(2);
});

test("al llegar al límite del plan, el tomate es «Mejorá tu plan» del aviso y lleva a los planes", async ({ page }) => {
  await miPlan(page, "suscripcion_comercio", { limite_exigido: true, max_turnos_mes: 5, turnos_usados_mes: 5 });
  await expect(page.getByText("Alcanzaste el límite de turnos de tu plan este mes.")).toBeVisible();
  expect(await ambares(page)).toEqual(["Mejorá tu plan"]);
  const aviso = page.locator(".tarjeta-suave", { hasText: "Alcanzaste el límite" }).getByRole("button", { name: "Mejorá tu plan" });
  expect(await aviso.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("rgb(184, 50, 28)");
});

test("al límite y con falta pagar a la vez, el único tomate es «Pagar el mes»", async ({ page }) => {
  await miPlan(page, "suscripcion_cobro_pendiente", { limite_exigido: true, max_turnos_mes: 5, turnos_usados_mes: 5 });
  await expect(page.getByText("Alcanzaste el límite de turnos de tu plan este mes.")).toBeVisible();
  expect(await ambares(page)).toEqual(["Pagar el mes"]);
});

test("con el aviso del plan elegido en la landing, el único tomate es el del aviso, también al límite", async ({ page }) => {
  await miPlan(page, "suscripcion_comercio", { limite_exigido: true, max_turnos_mes: 5, turnos_usados_mes: 5 });
  await page.goto("/subscription?plan=basico");
  await expect(page.getByText(/Elegiste el plan/)).toBeVisible();
  await expect(page.getByText("Alcanzaste el límite de turnos de tu plan este mes.")).toBeVisible();
  expect(await ambares(page)).toHaveLength(1);
  const aviso = page.locator(".nota-ayuda").getByRole("button");
  expect(await aviso.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("rgb(184, 50, 28)");
});

test("una pestaña que quedó abierta hasta pasar el vencimiento pide pagar al volver, sin recargar", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-21T12:00:00-03:00") });
  const sub = { status: "activa", billing_enabled: true, can_publish: true, renews: true, paid_until: "2026-11-22T00:00:00-03:00" };
  await miPlan(page, "suscripcion_comercio", sub);
  await expect(page.getByText(/Pagado hasta/)).toBeVisible();
  expect(await ambares(page)).toEqual(["Mejorá tu plan"]);

  // Pasan dos días con la pantalla abierta; al volver a primer plano se relee el plan.
  await page.clock.setFixedTime(new Date("2026-11-23T12:00:00-03:00"));
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("button", { name: "Pagar el mes" })).toBeVisible();
  expect(await ambares(page)).toEqual(["Pagar el mes"]);
});

test("a 320 px nada corre la página y los precios entran enteros", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await miPlan(page, "suscripcion_cobro_pendiente");
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(0);
  const precio = await page.getByText("$45.000").first().boundingBox();
  expect(precio!.x + precio!.width).toBeLessThanOrEqual(320);
});

// ADR-0033 (2026-12-05): los planes de la compu ya no son `.tarjeta-suave` sino
// `.tarjeta-compu`; se miden los hijos de `planes-grilla` (mismo criterio).
test("en la compu los tres planes van en tres columnas", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await miPlan(page, "suscripcion_comercio");
  const cajas = await page.locator('[data-testid="planes-grilla"] > *').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  expect(cajas).toHaveLength(3);
  expect(Math.max(...cajas) - Math.min(...cajas)).toBeLessThan(2);
});

// Escritorio, renglón 6 (2026-11-24): en la compu los tres planes van lado a
// lado y el celular los sigue apilando. ADR-0032 (2026-11-30): ya no dentro
// del marco de 1024 px sino dentro de la hoja de la grilla.
test("en la compu los tres planes van lado a lado, dentro del marco; en el celular, apilados", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await miPlan(page, "suscripcion_comercio");
  const tarjetas = page.locator('[data-testid="planes-grilla"] > *');
  const cajas = await Promise.all([0, 1, 2].map(async (i) => (await tarjetas.nth(i).boundingBox())!));
  expect(Math.max(...cajas.map((c) => c.y)) - Math.min(...cajas.map((c) => c.y))).toBeLessThan(2);
  expect(cajas[0].x + cajas[0].width).toBeLessThan(cajas[1].x);
  expect(cajas[1].x + cajas[1].width).toBeLessThan(cajas[2].x);
  for (const c of cajas) expect(c.width).toBeGreaterThan(260);
  const hoja = (await page.locator(".hoja").boundingBox())!;
  expect(hoja.width).toBe(1440 - 96);
  expect(cajas[2].x + cajas[2].width).toBeLessThanOrEqual(hoja.x + hoja.width);
  await page.setViewportSize({ width: 390, height: 844 });
  // ADR-0033: al cruzar `lg`, `useEsCompu` cambia la disposición (tarjetas de la
  // compu → las del celular) y por un instante las tarjetas no tienen caja; se
  // mide cuando el celular ya terminó de pintarse, no en el mismo tick del cambio.
  await expect
    .poll(async () => {
      const ys = await tarjetas.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      return ys.length === 3 && ys[1] > ys[0] && ys[2] > ys[1];
    })
    .toBe(true);
});

// ADR-0033 (2026-12-05): desde `lg` Mi plan es el lienzo con el título de una
// fila y tarjetas (antes, ADR-0032: cielo de borde a borde y hoja de la grilla,
// que ya no están). Se mide lo que sigue valiendo: el título alineado a la
// barra (x = margen), sin cielo detrás, los tres planes del mismo ancho (4
// columnas) a lo ancho de la grilla y sin scroll de costado. La geometría fina
// de la fila de arriba y de los botones la mide `compu-tarjetas-miplan.spec.ts`.
for (const [ancho, tema] of [[1024, "light"], [1440, "light"], [1920, "light"], [1440, "dark"]] as const) {
  test(`Mi plan a ${ancho} px (${tema}): título alineado a la barra, sin cielo ni hoja, y los tres planes del mismo ancho a lo ancho de la grilla`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await miPlan(page, "suscripcion_comercio", {}, tema);
    const margen = ancho >= 1920 ? 64 : ancho >= 1440 ? 48 : 32;
    const cielo = page.locator(".cielo-compu");
    expect(await cielo.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    const titulo = (await cielo.getByRole("heading", { level: 1 }).boundingBox())!;
    expect(titulo.x).toBe(margen);
    const hoja = (await page.locator(".hoja").boundingBox())!;
    expect(hoja.x).toBe(margen);
    expect(hoja.width).toBe(ancho - 2 * margen);
    // De 4 columnas cada uno, con 20 px entre sí: ocupan todo el ancho de la grilla.
    const planes = await page.locator('[data-testid="planes-grilla"] > *').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, w: r.width })));
    expect(planes).toHaveLength(3);
    expect(Math.max(...planes.map((p) => p.w)) - Math.min(...planes.map((p) => p.w))).toBeLessThan(2);
    expect(Math.abs(planes[0].x - hoja.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(planes[2].x + planes[2].w - (hoja.x + hoja.width))).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
