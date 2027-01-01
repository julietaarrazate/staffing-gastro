import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { ANTES_DEL_TURNO, ID_TURNO as ID, PUERTO_TURNO as PUERTO, TURNO_PUBLICO as PUBLICO, TURNO_YA_EMPEZADO } from "./turno-api-simulada";

/**
 * ADR-0033 (2026-12-08; maqueta `compu-tarjetas/detalle-turno.html`): el detalle
 * del turno de quien trabaja, desde `lg`, es el lienzo con una grilla de 8 + 4:
 * «Cuándo y dónde», «Qué incluye» y «El local» a la izquierda, «Pago» con
 * «Postularme» a la derecha. Sin cielo, portada ni hoja. En el celular sigue
 * como siempre. Necesita la API simulada de `turno-api-simulada.ts`.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

test.skip(!PUERTO, "necesita un build apuntando a una API simulada (TURNO_API_PORT)");
test.describe.configure({ mode: "serial" });



const COMPLETO = {
  ...PUBLICO, company_id: "c1", company_logo_url: null, company_verified: true, quantity: 1, status: "publicado",
  address: "Av. Lavalle 1234", latitude: -34.6, longitude: -58.4, title: null, description: "Buscamos mozo con experiencia.",
  worker_profile_id: null, created_at: "2026-11-01T12:00:00-03:00", apply_commits: false,
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(ANTES_DEL_TURNO);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json({ id: "u1", email: "w@oido.test", full_name: "Lu", role: "worker", status: "activo", is_active: true, is_verified: true })));
  await page.route(`**/api/v1/shifts/${ID}`, (r) => r.fulfill(json(COMPLETO)));
  await page.route("**/api/v1/applications/mine**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/saved-shifts**", (r) => r.fulfill(json([])));
});

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: tarjetas sobre el lienzo, «Cuándo y dónde» y «Pago» a la misma altura, «El local» con su enlace`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto(`/turno/${ID}`);
    const raiz = page.getByTestId("turno-compu");
    await expect(raiz.getByRole("heading", { level: 1, name: "Mozo/a" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    // Sin cielo, portada ni hoja.
    await expect(page.getByRole("region", { name: "El turno" })).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await expect(page.locator("header").filter({ has: page.locator(".boton-vidrio") })).toHaveCount(0);
    // La vuelta, guardar y compartir arriba; «Urgente» junto al puesto.
    await expect(raiz.getByRole("button", { name: "Volver" })).toBeVisible();
    await expect(raiz.getByRole("button", { name: "Compartir" })).toBeVisible();
    await expect(raiz.getByText("Urgente", { exact: true })).toBeVisible();
    // Misma altura de arranque y proporción 8 + 4.
    const cuando = (await raiz.getByRole("region", { name: "Cuándo y dónde" }).boundingBox())!;
    const pago = (await raiz.getByRole("region", { name: "Pago" }).boundingBox())!;
    expect(Math.abs(cuando.y - pago.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(cuando.width / pago.width - 2)).toBeLessThan(0.2);
    // «El local»: enlace al perfil.
    const local = raiz.getByRole("region", { name: "El local" });
    await expect(local.getByRole("link", { name: "Ver perfil del local" })).toHaveAttribute("href", "/companies/c1");
    await expect(local.getByText("Comercio verificado")).toBeVisible();
    // Un solo relleno ámbar: «Postularme».
    const ambar = await page.evaluate(() =>
      [...document.querySelectorAll("main *, [data-testid=turno-compu] *")].filter((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.width < 24 || r.height < 24) return false;
        return /rgb\((24\d|2[0-5]\d), (1[3-9]\d|20\d), (\d{1,2}|1[0-5])\b/.test(getComputedStyle(el).backgroundColor + getComputedStyle(el).backgroundImage);
      }).length
    );
    expect(ambar).toBeLessThanOrEqual(1);
    await expect(raiz.getByRole("button", { name: "Postularme" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test("a 1440 «Pago» queda pegada bajo la barra al bajar", async ({ page }) => {
  await page.route(`**/api/v1/shifts/${ID}`, (r) => r.fulfill(json({ ...COMPLETO, description: "Buscamos mozo con experiencia. ".repeat(120) })));
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`/turno/${ID}`);
  const pago = page.getByRole("region", { name: "Pago" });
  await expect(pago).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(page.getByRole("button", { name: "Postularme" })).toBeInViewport({ ratio: 1 });
  expect((await pago.boundingBox())!.y).toBeGreaterThanOrEqual(64);
});

test("a 390 sigue la portada y la hoja de siempre", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/turno/${ID}`);
  await expect(page.getByRole("region", { name: "El turno" })).toBeVisible();
  await expect(page.getByTestId("turno-compu")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Postularme" })).toBeVisible();
});

for (const ancho of [390, 1440]) {
  test(`a ${ancho}: un turno que ya empezó no ofrece postularse`, async ({ page }) => {
    await page.clock.setFixedTime(TURNO_YA_EMPEZADO);
    await page.setViewportSize({ width: ancho, height: 844 });
    await page.goto(`/turno/${ID}`);
    const aviso = page.getByTestId("turno-ya-empezo");
    await expect(aviso).toContainText("Este turno ya empezó");
    await expect(aviso).toContainText("Ya no se puede postular.");
    await expect(page.getByRole("button", { name: /Postularme|Puedo ir/ })).toHaveCount(0);
  });
}

test("a 390, quien ya se había postulado sigue viendo su postulación aunque el turno haya empezado", async ({ page }) => {
  await page.clock.setFixedTime(TURNO_YA_EMPEZADO);
  await page.route("**/api/v1/applications/mine**", (r) =>
    r.fulfill(json([{ id: "a1", shift_id: ID, status: "pendiente", created_at: "2026-12-09T12:00:00-03:00" }]))
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/turno/${ID}`);
  await expect(page.getByRole("link", { name: "Ver" })).toBeVisible();
  await expect(page.getByTestId("turno-ya-empezo")).toHaveCount(0);
});


test("a 390, si el servidor contesta que el turno ya empezó, el detalle deja de ofrecer postularse", async ({ page }) => {
  // El reloj del teléfono atrasa: la pantalla ofrece el botón y decide el servidor.
  await page.route(`**/api/v1/applications/shifts/${ID}`, (r) =>
    r.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ detail: { code: "turno_ya_empezo", message: "Este turno ya empezó: ya no se puede postular." } }),
    })
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/turno/${ID}`);
  await page.getByRole("button", { name: "Postularme" }).click();
  await expect(page.getByText("Este turno ya empezó: ya no se puede postular.")).toBeVisible();
  await expect(page.getByTestId("turno-ya-empezo")).toBeVisible();
  await expect(page.getByRole("button", { name: /Postularme|Puedo ir/ })).toHaveCount(0);
});
