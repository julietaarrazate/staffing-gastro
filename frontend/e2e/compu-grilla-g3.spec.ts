import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * ADR-0032, tanda 2, grupo 3: Inicio de quien trabaja, perfiles propios y
 * fichas públicas, a 1440 px: el cielo va de borde a borde (x = 0, ancho
 * 1440), la hoja se alinea con el logo de la barra (x = 48) y mide la grilla
 * (1344), las columnas son las diseñadas y la página no corre de costado.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const ahora = Date.now();
const en = (min: number) => new Date(ahora + min * 60_000).toISOString();
const turno = (id: string, min: number, extra: Record<string, unknown> = {}) => ({
  id, company_id: "c1", position: "mozo", quantity: 1, start_at: en(min), end_at: en(min + 300), pay_amount: "42000", currency: "ARS", tips: true, meal: false,
  dress_code: null, urgent: false, address: "Thames 1234", city: "Palermo", latitude: -34.5875, longitude: -58.4257, title: null, description: null, status: "publicado",
  worker_profile_id: null, created_at: en(-1000), company_name: `Local ${id}`, company_logo_url: null, company_verified: false, ...extra,
});
const FEED = ["a", "b", "c", "d", "e", "f"].map((id, i) => turno(id, 60 * (i + 1) * (i < 2 ? 1 : 8)));
const RESENAS = [{ id: "r1", shift_id: "s1", reviewer_user_id: "x", reviewee_user_id: "u-9", rating: 5, comment: "Impecable.", created_at: "2026-11-10T12:00:00-03:00" }];

async function preparar(page: Page, rol: "worker" | "employer", ancho = 1440) {
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/identity/me", (r) => r.fulfill(json({ user_id: "u", assurance_level: "L0", identidad_verificada: false, claims: [] })));
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato(rol === "worker" ? "auth_me_worker" : "auth_me_employer", {}))));
}
const sinCorrerseDeCostado = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const caja = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

async function cieloYHoja(page: Page) {
  const cielo = await caja(page, ".app-cielo:visible");
  const hoja = await caja(page, ".hoja:visible");
  expect(cielo.x).toBe(0);
  expect(cielo.width).toBe(1440);
  expect(hoja.x).toBe(48);
  expect(hoja.width).toBe(1344);
  expect(await sinCorrerseDeCostado(page)).toBe(true);
  return { cielo, hoja };
}

test("Inicio a 1440: cielo de borde a borde, 7 + 5 columnas, y grilla de 4 tarjetas bajas", async ({ page }) => {
  await preparar(page, "worker");
  await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(FEED)));
  await page.route("**/api/v1/applications/mine**", (r) =>
    r.fulfill(json([{ id: "a1", status: "aceptada", shift_id: "m1", worker_profile_id: "wp", created_at: en(-500), shift: turno("m1", 240, { status: "asignado", company_name: "Bodegón Lucio" }) }]))
  );
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador", { skills: ["mozo"], latitude: -34.5875, longitude: -58.4257 }))));
  await page.goto("/feed");
  await expect(page.getByTestId("feed-grid-card").first()).toBeVisible();
  await expect(page.getByTestId("inicio-proximo")).toBeVisible();
  const { cielo } = await cieloYHoja(page);
  // Cielo en 12: el buscador a la izquierda (≤ 600 px), la tarjeta de vidrio a la derecha (5 columnas).
  const proximo = page.getByTestId("inicio-proximo");
  await expect(proximo).toBeVisible();
  await expect(proximo).toContainText("Bodegón Lucio");
  await expect(proximo.getByRole("link", { name: "Mensaje" })).toHaveAttribute("href", "/chats/m1");
  const pb = (await proximo.boundingBox())!;
  const columna = (1344 - 11 * 32) / 12 * 5 + 4 * 32;
  expect(Math.abs(pb.width - columna)).toBeLessThan(2);
  expect(pb.x + pb.width).toBeLessThanOrEqual(cielo.width - 48 + 1);
  const buscador = (await page.getByTestId("inicio-buscador").boundingBox())!;
  expect(buscador.width).toBeLessThanOrEqual(600);
  // Cuatro tarjetas por fila, bajas (≤ 400 px), y un solo «Postularme» ámbar.
  const tarjetas = page.getByTestId("feed-grid-card");
  await expect(tarjetas).toHaveCount(6);
  const xs = new Set<number>();
  for (let i = 0; i < 6; i++) { const b = (await tarjetas.nth(i).boundingBox())!; xs.add(Math.round(b.x)); expect(b.height).toBeLessThanOrEqual(400); }
  expect(xs.size).toBe(4);
  expect((await tarjetas.nth(0).boundingBox())!.width).toBeGreaterThanOrEqual(296);
});

test("Inicio a 1024: tres tarjetas por fila y sin la tarjeta de vidrio sin turno", async ({ page }) => {
  await preparar(page, "worker", 1024);
  await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(FEED)));
  await page.route("**/api/v1/applications/mine**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador", { skills: ["mozo"], latitude: -34.5875, longitude: -58.4257 }))));
  await page.goto("/feed");
  await expect(page.getByTestId("feed-grid-card")).toHaveCount(6);
  await expect(page.getByTestId("inicio-proximo")).toHaveCount(0);
  const xs = new Set<number>();
  for (let i = 0; i < 6; i++) xs.add(Math.round((await page.getByTestId("feed-grid-card").nth(i).boundingBox())!.x));
  expect(xs.size).toBe(3);
  expect(await sinCorrerseDeCostado(page)).toBe(true);
});

test("Perfil de quien trabaja a 1440: hoja de 8 + 4 columnas", async ({ page }) => {
  await preparar(page, "worker");
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador", { events_completed: 12, rating: 4.6 }))));
  await page.route("**/api/v1/reviews/received", (r) => r.fulfill(json(RESENAS)));
  await page.goto("/profile");
  await expect(page.getByRole("main").getByRole("link", { name: "Ajustes" })).toBeVisible();
  await cieloYHoja(page);
  const ajustes = (await page.getByRole("main").getByRole("link", { name: "Ajustes" }).boundingBox())!;
  // El costado de 4 columnas termina en el borde derecho del contenido de la hoja (1392 - 24).
  expect(Math.round(ajustes.x + ajustes.width)).toBe(1368);
  expect(ajustes.width).toBeGreaterThan(380);
  expect(ajustes.width).toBeLessThan(440);
});

test("Perfil del comercio a 1440: hoja de 8 + 4 columnas", async ({ page }) => {
  await preparar(page, "employer");
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(deContrato("perfil_comercio", { name: "Bar Lavalle" }))));
  await page.goto("/profile");
  await expect(page.getByRole("main").getByRole("link", { name: "Mi plan" })).toBeVisible();
  await cieloYHoja(page);
  const plan = (await page.getByRole("main").getByRole("link", { name: "Mi plan" }).boundingBox())!;
  expect(Math.round(plan.x + plan.width)).toBe(1368);
  expect(plan.width).toBeGreaterThan(380);
  expect(plan.width).toBeLessThan(440);
});

test("Ficha de un comercio a 1440: datos en 8 columnas y el mapa en 4", async ({ page }) => {
  await preparar(page, "worker");
  await page.route("**/api/v1/companies/c-1", (r) =>
    r.fulfill(json({ id: "c-1", user_id: "u", owner_full_name: null, name: "Bar Lavalle", logo_url: null, cover_photo_url: null, category: "bar", description: "Bar de barrio con música en vivo los jueves, con cocina abierta hasta la madrugada y una carta que cambia cada temporada.", address: "Lavalle 1234", city: "Palermo", latitude: -34.6, longitude: -58.43, capacity: 80, opening_hours: "18 a 2", rating: 4.7, events_published: 23, on_time_payment_rate: 0.96, payments_recorded: 18, late_cancellations: 0 }))
  );
  await page.goto("/companies/c-1");
  await expect(page.getByRole("heading", { level: 1, name: "Bar Lavalle" })).toBeVisible();
  await cieloYHoja(page);
  const mapa = (await page.getByRole("button", { name: "Cómo llegar" }).boundingBox())!;
  expect(Math.round(mapa.x + mapa.width)).toBe(1368);
  expect(mapa.width).toBeGreaterThan(380);
  expect(mapa.width).toBeLessThan(440);
  // El texto no pasa de ~68 caracteres por renglón.
  const desc = (await page.getByText(/Bar de barrio con música/).boundingBox())!;
  expect(desc.width).toBeLessThanOrEqual(700);
});

test("Ficha de una persona a 1440: lo principal en 8 columnas y las reseñas en 4", async ({ page }) => {
  await preparar(page, "employer");
  await page.route("**/api/v1/workers/wp-1", (r) =>
    r.fulfill(json({ id: "wp-1", user_id: "u-9", full_name: "Vera Mozo", photo_url: null, birth_date: null, age: 29, city: "Palermo", bio: "Seis años en salón y barra.", latitude: null, longitude: null, skills: ["mozo"], years_experience: 6, languages: [], certifications: [], cv_url: null, cv_filename: null, cv_kind: null, is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.95, cancellations: 0, no_shows: 0, badges: [], level: "plata", identidad_verificada: false }))
  );
  await page.route("**/api/v1/reviews/worker/**", (r) => r.fulfill(json(RESENAS)));
  await page.goto("/workers/wp-1");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Vera");
  await cieloYHoja(page);
  const resenas = (await page.getByRole("heading", { name: "Reseñas" }).boundingBox())!;
  expect(resenas.x).toBeGreaterThan(900);
});
