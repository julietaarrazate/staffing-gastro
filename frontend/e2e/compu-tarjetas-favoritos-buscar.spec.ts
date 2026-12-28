import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * Favoritos y Buscar personal del comercio en tarjetas (ADR-0033, 2026-12-08;
 * maquetas `docs/design-system/propuestas/compu-tarjetas/favoritos.html` y
 * `buscar-comercio.html`), a 1440 y 1920 px: los encabezados sin cielo y
 * alineados al logo; Favoritos con tarjetas de a 3 parejas (misma y y altura,
 * «Ver perfil» a la misma y); Buscar con la lista y el mapa a la misma y y
 * altura, sin scroll de la página a 1440×900 y con el mapa de esquinas
 * redondeadas; ningún botón ámbar en el contenido. A 390 siguen con el cielo de
 * hoy. Toda la API mockeada.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const fav = (id: string, name: string, extra: object = {}) => ({
  worker_profile_id: id, full_name: name, photo_url: null, rating: 4.5, skills: ["mozo"], is_available: false,
  events_completed: 3, shifts_together: 2, favorited_at: "2026-08-01T12:00:00-03:00", ...extra,
});
const FAVORITOS = [
  fav("w1", "Juana Pérez", { is_available: true }),
  fav("w2", "Maximiliano Alejandro Fernández Gutiérrez de la Serna", { skills: ["bartender", "barista"], shifts_together: 0 }),
  fav("w3", "Carla Gómez", { skills: ["cocinero"], rating: 4.9, shifts_together: 5, events_completed: 12 }),
  fav("w4", "Tomás Ruiz", { is_available: true, skills: ["runner", "mozo"], shifts_together: 1 }),
  fav("w5", "Lucía Benítez", { skills: ["cajero"], rating: 4.7, events_completed: 1, shifts_together: 3 }),
];
const trabajador = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  profile_id: id, user_id: `u-${id}`, full_name: nombre, photo_url: null, rating: 4.6, distance_km: 1.2, latitude: -34.585, longitude: -58.43,
  skills: ["mozo"], is_live: false, position_updated_at: null, ...extra,
});
const GENTE = Array.from({ length: 12 }, (_, i) => trabajador(`w${i}`, `Persona Número ${i + 1}`, { distance_km: 1 + i * 0.3, latitude: -34.585 - i * 0.002, longitude: -58.43 + i * 0.002 }));

async function preparar(page: Page, ancho: number, alto: number) {
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_employer"))));
}
async function abrirFavoritos(page: Page, ancho: number, alto = 900) {
  await preparar(page, ancho, alto);
  await page.route("**/api/v1/favorites", (r) => r.fulfill(json(FAVORITOS)));
  await page.goto("/favorites");
  await expect(page.getByRole("heading", { level: 1, name: "Trabajadores favoritos" })).toBeVisible();
  await expect(page.getByText("Juana Pérez").first()).toBeVisible();
}
async function abrirBuscar(page: Page, ancho: number, alto = 900) {
  await preparar(page, ancho, alto);
  await page.route("**/api/v1/companies/me/profile", (r) =>
    r.fulfill(json({ id: "c1", user_id: "u-e", name: "Bar Central", logo_url: null, category: null, description: null, address: "Honduras 5200", city: "Palermo, CABA", latitude: -34.5875, longitude: -58.4257, capacity: null, opening_hours: null, rating: 4.5, events_published: 0, on_time_payment_rate: 1, late_cancellations: 0 })),
  );
  await page.route("**/api/v1/matching/search**", (r) => r.fulfill(json(GENTE)));
  await page.goto("/search");
  // De la gente de la zona no se dice que está cerca (ADR-0059).
  await expect(page.getByRole("heading", { level: 1, name: "12 personas de la zona" })).toBeVisible();
  // En el celular la lista vive en la hoja replegada: sólo se espera en la compu.
  if (ancho >= 1024) await expect(page.getByText("Persona Número 1", { exact: true }).locator("visible=true").first()).toBeVisible();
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
  test(`Favoritos a ${ancho}: encabezado sin cielo alineado al logo, tarjetas de a 3 parejas, estrellas y trabajos, «Buscar personal» lleva a /search`, async ({ page }) => {
    await abrirFavoritos(page, ancho);

    const logo = await box(page, "header.barra-compu a");
    const titulo = await box(page, "main h1");
    expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
    expect(await page.locator(".cielo-compu").evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    await expect(page.locator(".app-cielo > svg:visible")).toHaveCount(0);
    await expect(page.getByText("La gente que ya te dio confianza. Encontralos rápido para el próximo turno.")).toBeVisible();

    // Tres por fila: la misma y y la misma altura; la segunda fila, debajo y a la misma x.
    const tarjetas = page.getByTestId("favorito-tarjeta");
    await expect(tarjetas).toHaveCount(5);
    const c = await Promise.all([0, 1, 2, 3, 4].map(async (i) => (await tarjetas.nth(i).boundingBox())!));
    for (const i of [1, 2]) {
      expect(Math.abs(c[i].y - c[0].y)).toBeLessThanOrEqual(1);
      expect(Math.abs(c[i].height - c[0].height)).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(c[4].y - c[3].y)).toBeLessThanOrEqual(1);
    expect(c[3].y).toBeGreaterThan(c[0].y + c[0].height);
    expect(Math.abs(c[3].x - c[0].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(c[0].x - logo.x)).toBeLessThanOrEqual(1);
    expect(c[1].x).toBeGreaterThan(c[0].x + c[0].width);
    expect(c[2].x).toBeGreaterThan(c[1].x + c[1].width);
    // «Ver perfil» de una fila, a la misma y.
    const ys = await Promise.all([0, 1, 2].map(async (i) => (await tarjetas.nth(i).getByRole("link", { name: "Ver perfil" }).boundingBox())!.y));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(1);
    // Estrellas y «N trabajos».
    await expect(tarjetas.first().getByRole("img", { name: "4,5 de 5 estrellas" })).toBeVisible();
    await expect(tarjetas.first()).toContainText("4,5");
    await expect(tarjetas.first()).toContainText("3 trabajos");
    await expect(tarjetas.nth(4)).toContainText("1 trabajo");
    await expect(tarjetas.nth(4)).not.toContainText("1 trabajos");
    await expect(tarjetas.nth(1)).toContainText("Todavía sin turnos juntos");
    await expect(tarjetas.first()).toContainText("2 turnos juntos");
    await expect(tarjetas.first()).toContainText("Disponible");
    // El nombre largo se corta en una línea.
    const nombre = tarjetas.nth(1).locator(".persona-nombre-compu");
    expect((await nombre.boundingBox())!.height).toBeLessThan(30);

    expect(await ambarEnElContenido(page)).toBe(0);
    await sinScrollLateral(page);

    await page.locator(".cola-compu").getByRole("link", { name: "Buscar personal" }).click();
    await expect(page).toHaveURL(/\/search$/);
  });

  test(`Buscar a ${ancho}: encabezado sin cielo alineado al logo, lista y mapa parejos, sin scroll de la página, mapa redondeado`, async ({ page }) => {
    await abrirBuscar(page, ancho);

    const logo = await box(page, "header.barra-compu a");
    const titulo = await box(page, "main h1");
    expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
    expect(await page.locator(".cielo-compu").evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    await expect(page.locator(".app-cielo > svg:visible")).toHaveCount(0);
    const origen = page.getByTestId("search-origin").locator("visible=true");
    await expect(origen).toHaveCount(1);
    await expect(origen).toContainText("Desde tu local · Honduras 5200");
    expect((await origen.boundingBox())!.y).toBeGreaterThan(titulo.y + titulo.height - 1);

    const lista = await box(page, ".buscar-tarjeta-compu");
    const mapa = await box(page, ".buscar-mapa");
    expect(Math.abs(lista.y - mapa.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(lista.height - mapa.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(lista.x - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((lista.width + 20) / (mapa.width + 20) - 0.5)).toBeLessThan(0.05);
    expect(lista.height).toBeGreaterThanOrEqual(560);
    if (ancho === 1440) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= document.documentElement.clientHeight)).toBe(true);
    }
    // La lista scrollea adentro de la tarjeta (12 personas no entran).
    const scroll = page.locator(".buscar-tarjeta-compu > div.overflow-y-auto");
    expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    // El mapa llena su tarjeta, con las esquinas redondeadas y recortado.
    const estilo = await page.locator(".buscar-mapa").evaluate((el) => {
      const s = getComputedStyle(el);
      return { radio: parseFloat(s.borderTopLeftRadius), overflow: s.overflow };
    });
    expect(estilo.radio).toBeGreaterThanOrEqual(16);
    expect(estilo.overflow).toBe("hidden");
    // Los filtros de hoy, con sus nombres de hoy.
    await expect(page.getByLabel("Rubro").locator("visible=true")).toHaveCount(1);
    await expect(page.getByLabel("Radio en kilómetros").locator("visible=true")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Buscar" }).locator("visible=true")).toHaveCount(1);

    expect(await ambarEnElContenido(page)).toBe(0);
    await sinScrollLateral(page);
  });
}

test("a 390 las dos siguen con el encabezado de arriba (negro liso)", async ({ page }) => {
  await abrirFavoritos(page, 390, 844);
  const cielo = page.locator(".app-cielo");
  // ADR-0039: arriba ya no hay degradé de cielo; es el negro liso.
  expect(await cielo.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).backgroundImage])).toEqual(["rgb(10, 10, 10)", "none"]);
  await expect(cielo.getByRole("link", { name: "Volver al perfil" })).toBeVisible();
  await expect(page.getByTestId("favorito-tarjeta")).toHaveCount(0);
  await expect(page.locator(".cola-compu:visible")).toHaveCount(0);
  await sinScrollLateral(page);

  await abrirBuscar(page, 390, 844);
  await expect(page.locator(".buscar-cielo")).toBeVisible();
  expect(await page.locator(".buscar-cielo").evaluate((el) => getComputedStyle(el).position)).toBe("absolute");
  await expect(page.locator(".buscar-tarjeta-compu")).toBeHidden();
  await sinScrollLateral(page);
});
