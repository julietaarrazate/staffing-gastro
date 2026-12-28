import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Quién puede buscar personas (auditoría antes de la beta, W1): hace falta el
 * mail confirmado y el perfil del local. Sin el mail confirmado la pantalla
 * no le pide nada al servidor: lo dice, y la banda de arriba tiene «Reenviar
 * mail». Sin el perfil del local, muestra lo que contesta el servidor.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const DUENIO = {
  id: "user-1",
  email: "dani@barpalermo.com",
  full_name: "Dani Bar",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: false,
  email_confirmation_required: true,
};

const LOCAL = {
  id: "company-1",
  user_id: "user-1",
  name: "Bar Palermo",
  logo_url: null,
  category: "bar",
  description: null,
  address: "Honduras 5200, Palermo",
  city: "Palermo, CABA",
  latitude: -34.5875,
  longitude: -58.4257,
  capacity: null,
  opening_hours: null,
  rating: 4.5,
  events_published: 3,
  on_time_payment_rate: 1,
  late_cancellations: 0,
};

async function preparar(page: Page, cuenta: Record<string, unknown>) {
  const busquedas: string[] = [];
  await skipSplash(page);
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(cuenta)));
  await page.route("**/api/v1/matching/search**", (r) => {
    busquedas.push(r.request().url());
    return r.fulfill(json([]));
  });
  return busquedas;
}

for (const tema of ["light", "dark"] as const) {
  test(`sin confirmar el mail, «Buscar personas» lo dice y no pide la lista (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    const busquedas = await preparar(page, DUENIO);
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(LOCAL)));

    await page.goto("/search");

    const aviso = page.getByTestId("buscar-sin-confirmar").first();
    await expect(aviso).toContainText("Confirmá tu email para buscar personas");
    await expect(aviso).toContainText("pedilo de nuevo con «Reenviar mail», acá arriba");
    // La banda de arriba es la que tiene el botón.
    await expect(
      page.getByTestId("banda-email-sin-confirmar").getByRole("button", { name: "Reenviar mail" })
    ).toBeVisible();
    // No se abre el cartel que frena ni queda un error de búsqueda.
    await expect(page.getByRole("dialog", { name: "Confirmá tu email" })).toHaveCount(0);
    await expect(page.getByText("No se pudo buscar trabajadores")).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(busquedas).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/buscar-sin-confirmar-${tema}.png` });
    }
  });
}

test("con el mail confirmado, busca como siempre", async ({ page }) => {
  const busquedas = await preparar(page, { ...DUENIO, is_verified: true, email_confirmation_required: false });
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(LOCAL)));

  await page.goto("/search");

  await expect.poll(() => busquedas.length).toBeGreaterThan(0);
  await expect(page.getByTestId("buscar-sin-confirmar")).toHaveCount(0);
});

test("sin el perfil del local, muestra lo que contesta el servidor", async ({ browser }) => {
  const context = await browser.newContext({
    geolocation: { latitude: -34.5875, longitude: -58.4257 },
    permissions: ["geolocation"],
  });
  const page = await context.newPage();
  await skipSplash(page);
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill(json({ ...DUENIO, is_verified: true, email_confirmation_required: false }))
  );
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ detail: "Perfil no encontrado" }, 404)));
  await page.route("**/api/v1/matching/search**", (r) =>
    r.fulfill(json({ detail: "Primero creá el perfil de tu local para buscar personas." }, 400))
  );

  await page.goto("/search");

  await expect(page.getByText("Primero creá el perfil de tu local para buscar personas.").first()).toBeAttached();
  await context.close();
});
