import { test, expect, type Locator, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Quién puede buscar personas (auditoría antes de la beta, W1): hace falta el
 * mail confirmado y el perfil del local. Sin el mail confirmado la pantalla
 * no le pide nada al servidor: lo dice, y la banda de arriba tiene «Reenviar
 * mail». Sin el perfil del local tampoco pide nada: dice que falta y lleva a
 * crearlo (el servidor contestaría 400).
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
    // La hoja arranca desplegada: el aviso se lee sin arrastrarla.
    await expect(
      page.getByRole("heading", { name: "Confirmá tu email para buscar personas" })
    ).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("pedilo de nuevo con «Reenviar mail», acá arriba").locator("visible=true")).toBeInViewport({
      ratio: 1,
    });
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

for (const tema of ["light", "dark"] as const) {
  test(`sin el perfil del local, lo dice, lleva a crearlo y no pide la lista (${tema})`, async ({ browser }) => {
    // Con permiso de ubicación a propósito: antes de este cambio el comercio
    // sin perfil veía «No pudimos cargar la ubicación de tu local» con
    // «Reintentar», que no arreglaba nada.
    const context = await browser.newContext({
      geolocation: { latitude: -34.5875, longitude: -58.4257 },
      permissions: ["geolocation"],
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await setTheme(page, tema);
    const busquedas = await preparar(page, { ...DUENIO, is_verified: true, email_confirmation_required: false });
    await page.route("**/api/v1/companies/me/profile", (r) =>
      r.fulfill(json({ detail: "Perfil de comercio no encontrado" }, 404))
    );

    await page.goto("/search");

    await expect(page.getByRole("heading", { level: 1, name: "Falta el perfil de tu local" })).toBeAttached();
    await expect(page.getByTestId("buscar-sin-perfil").first()).toContainText("Primero creá el perfil de tu local");
    // La hoja arranca desplegada: el botón se ve y se toca sin arrastrarla.
    await expect(page.getByRole("button", { name: "Crear el perfil", exact: true })).toBeInViewport({ ratio: 1 });
    // No es un error para reintentar.
    await expect(page.getByText("No pudimos cargar la ubicación de tu local.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/buscar-sin-perfil-${tema}.png` });
    }
    // Al servidor no se le pide la lista: la contestaría con un 400.
    expect(busquedas).toEqual([]);

    await page.getByRole("link", { name: "Crear el perfil del local" }).click();
    await expect(page).toHaveURL(/\/profile\/edit$/);
    await context.close();
  });
}

test("si el perfil del local no se pudo cargar (no es que falte), se sigue pudiendo reintentar", async ({ page }) => {
  const busquedas = await preparar(page, { ...DUENIO, is_verified: true, email_confirmation_required: false });
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ detail: "Error interno" }, 500)));

  await page.goto("/search");

  await expect(page.getByText("No pudimos cargar la ubicación de tu local.").first()).toBeAttached();
  await expect(page.getByTestId("buscar-sin-perfil")).toHaveCount(0);
  expect(busquedas).toEqual([]);
});

/**
 * En un teléfono bajo la hoja queda corta. El aviso y su botón tienen que
 * verse enteros por encima de la barra de abajo, sin arrastrar ni deslizar.
 * `toBeInViewport` no ve lo que tapa la barra flotante: además se compara con
 * el borde de arriba de la píldora. Lo pidió la revisión del cambio.
 */
async function enteroYPorEncimaDeLaBarra(page: Page, pieza: Locator) {
  await expect(pieza).toBeInViewport({ ratio: 1 });
  await expect(async () => {
    const caja = await pieza.boundingBox();
    const barra = await page.locator(".barra-app-pildora").boundingBox();
    expect(caja).not.toBeNull();
    expect(barra).not.toBeNull();
    expect(caja!.y + caja!.height).toBeLessThanOrEqual(barra!.y);
  }).toPass({ timeout: 4000 });
}

for (const [ancho, alto] of [
  [360, 640],
  [375, 667],
] as const) {
  test.describe(`en un teléfono bajo (${ancho}×${alto})`, () => {
    test.use({ viewport: { width: ancho, height: alto } });

    test("sin confirmar el mail, el aviso se lee entero por encima de la barra", async ({ page }) => {
      await preparar(page, DUENIO);
      await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(LOCAL)));

      await page.goto("/search");

      await enteroYPorEncimaDeLaBarra(
        page,
        page.getByRole("heading", { name: "Confirmá tu email para buscar personas" })
      );
      await enteroYPorEncimaDeLaBarra(
        page,
        page.getByText("pedilo de nuevo con «Reenviar mail», acá arriba").locator("visible=true")
      );
      if (process.env.CAPTURAS_MAIL) {
        await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/buscar-sin-confirmar-${ancho}x${alto}.png` });
      }
    });

    test("sin el perfil del local, «Crear el perfil» se ve entero por encima de la barra", async ({ page }) => {
      await preparar(page, { ...DUENIO, is_verified: true, email_confirmation_required: false });
      await page.route("**/api/v1/companies/me/profile", (r) =>
        r.fulfill(json({ detail: "Perfil de comercio no encontrado" }, 404))
      );

      await page.goto("/search");

      await enteroYPorEncimaDeLaBarra(page, page.getByRole("heading", { name: "Primero creá el perfil de tu local" }));
      await enteroYPorEncimaDeLaBarra(page, page.getByRole("button", { name: "Crear el perfil", exact: true }));
      if (process.env.CAPTURAS_MAIL) {
        await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/buscar-sin-perfil-${ancho}x${alto}.png` });
      }
    });
  });
}
