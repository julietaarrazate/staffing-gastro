import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * La ficha pública (`/workers/[id]`) y Mi perfil de quien trabaja (`/profile`)
 * en tarjetas (ADR-0033, 2026-12-08; maquetas
 * `docs/design-system/propuestas/compu-tarjetas/ficha-trabajador.html` y
 * `perfil-trabajador.html`), a 1440 y 1920 px: sin cielo ni hoja, la tarjeta
 * protagonista y la primera de la derecha a la misma y, los cuatro indicadores
 * parejos, «Agregar a favoritos» (y ningún «Elegir») en la ficha vista por un
 * comercio, la cámara y los dos lápices con su `aria-label` y el texto entero de
 * «Disponible ahora» en el perfil, un solo ámbar y sin scroll de costado. A 390
 * las dos siguen con el cielo de hoy. Toda la API mockeada.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const claim = (status: string) => ({ claim_type: "documento_verificado", status, confidence: null, decided_at: null, rejection_reason: null });
const FICHA = {
  id: "wp-1", user_id: "u-9", full_name: "Vera Mozo", photo_url: null, birth_date: null, age: 29, city: "Palermo, CABA",
  bio: "Seis años en salón y barra.", latitude: null, longitude: null, skills: ["mozo", "bartender"], years_experience: 6,
  languages: ["Español", "Inglés"], certifications: ["Manipulación de alimentos"], cv_url: null, cv_filename: null, cv_kind: null,
  is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.95, cancellations: 1, no_shows: 0, badges: ["puntual"],
  level: "plata", identidad_verificada: true,
};
const RESENAS_FICHA = [
  { id: "r1", shift_id: "s1", reviewer_user_id: "x", reviewee_user_id: "u-9", rating: 5, comment: "Impecable, llegó antes.", created_at: "2026-11-10T12:00:00-03:00" },
  { id: "r2", shift_id: "s2", reviewer_user_id: "y", reviewee_user_id: "u-9", rating: 4, comment: null, created_at: "2026-10-01T12:00:00-03:00" },
];
const PERFIL = {
  ...FICHA, id: "profile-1", user_id: "user-1", full_name: "Camila Rojas", age: null, bio: null, rating: 4.86, events_completed: 32,
  punctuality_rate: 0.97, years_experience: 4, languages: [], certifications: [], badges: ["nunca_falto"], level: "oro",
};
const RESENAS_PERFIL = [
  { id: "r1", shift_id: "s1", reviewer_user_id: "c1", reviewee_user_id: "user-1", rating: 4, comment: null, created_at: "2026-11-16T23:00:00Z" },
  { id: "r2", shift_id: "s2", reviewer_user_id: "c1", reviewee_user_id: "user-1", rating: 5, comment: "Llegó antes de hora.", created_at: "2026-11-14T23:00:00Z" },
];
const TEXTO_DISPONIBLE =
  "Compartís tu posición UNA vez (no un seguimiento): ves los turnos cerca de donde estás y los comercios de la zona te ven a la distancia real, no a la de tu domicilio. Se apaga solo a las 2 horas, o cuando quieras; un rato antes te preguntamos si seguís.";

async function abrirFicha(page: Page, ancho: number, rol: "employer" | "worker" = "employer", tema: "light" | "dark" = "light") {
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato(rol === "worker" ? "auth_me_worker" : "auth_me_employer", {}))));
  await page.route("**/api/v1/favorites/**", (r) => r.fulfill(json({ is_favorite: false })));
  await page.route("**/api/v1/reviews/workers/*", (r) => r.fulfill(json(RESENAS_FICHA)));
  await page.route("**/api/v1/workers/wp-*", (r) => r.fulfill(json(FICHA)));
  await page.goto("/workers/wp-1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vera Mozo, 29");
}

async function abrirPerfil(page: Page, ancho: number, datos: object = PERFIL) {
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill(json({ id: "user-1", email: "camila@oido.test", full_name: "Camila Rojas", role: "worker", status: "activo", is_active: true, is_verified: true }))
  );
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(datos)));
  await page.route("**/api/v1/workers/me/earnings", (r) => r.fulfill(json({ total_earned: "480000", this_month_earned: "120000", shifts_completed: 32 })));
  await page.route("**/api/v1/reviews/received", (r) => r.fulfill(json(RESENAS_PERFIL)));
  await page.route("**/api/v1/identity/me", (r) => r.fulfill(json({ user_id: "user-1", assurance_level: "basico", claims: [claim("verificada")] })));
  await page.route("**/api/v1/workers/me/available-now", (r) => r.fulfill(json({ active: false, until: null })));
  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1, name: "Camila Rojas" })).toBeAttached();
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** Los botones ámbar visibles del contenido (la barra de arriba tiene el suyo en el comercio). */
const ambarEnElContenido = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
    }).length
  );
/** Los cuatro indicadores: misma y y misma altura. */
async function indicadoresParejos(page: Page) {
  const cajas = await page.getByTestId("ficha-indicadores").locator(":scope > li").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  expect(cajas).toHaveLength(4);
  for (const c of cajas) {
    expect(Math.abs(c.y - cajas[0].y)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.height - cajas[0].height)).toBeLessThanOrEqual(1);
  }
}

for (const ancho of [1440, 1920]) {
  test(`ficha a ${ancho}: sin cielo, protagonista y reseñas a la misma y, cuatro indicadores parejos, favoritos sin «Elegir»`, async ({ page }) => {
    await abrirFicha(page, ancho);
    await expect(page.locator(".app-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Volver" })).toBeVisible();

    const prota = await box(page, '[data-testid="ficha-protagonista"]');
    const resenas = await box(page, 'section[aria-labelledby="resenas"]');
    expect(Math.abs(prota.y - resenas.y)).toBeLessThanOrEqual(1);
    expect(resenas.x).toBeGreaterThan(prota.x + prota.width);
    // 8 + 4 columnas.
    expect(Math.abs((prota.width + 20) / (resenas.width + 20) - 2)).toBeLessThan(0.1);
    await indicadoresParejos(page);

    await expect(page.getByRole("button", { name: "Agregar a favoritos" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Elegir/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Sobre Vera" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Insignias" })).toBeVisible();
    await expect(page.getByText("Identidad verificada")).toBeVisible();
    await sinScrollLateral(page);
  });

  test(`perfil a ${ancho}: sin cielo, protagonista y «Disponible ahora» a la misma y, cámara y lápices con nombre, un solo tomate`, async ({ page }) => {
    await abrirPerfil(page, ancho, { ...PERFIL, photo_url: null });
    await expect(page.locator(".app-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);

    const prota = await box(page, '[data-testid="perfil-protagonista"]');
    const disponible = await box(page, '[data-testid="disponible-ahora"]');
    expect(Math.abs(prota.y - disponible.y)).toBeLessThanOrEqual(1);
    expect(disponible.x).toBeGreaterThan(prota.x + prota.width);
    expect(Math.abs((prota.width + 20) / (disponible.width + 20) - 2)).toBeLessThan(0.1);
    await indicadoresParejos(page);

    // La cámara de la foto, el lápiz del nombre y «Editar perfil» (con texto, sin segundo lápiz).
    await expect(page.getByRole("button", { name: "Subir foto de perfil" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Editar nombre" })).toBeVisible();
    const editar = page.getByRole("link", { name: "Editar perfil" });
    await expect(editar).toHaveAttribute("href", "/profile/edit");
    await expect(editar).toHaveText("Editar perfil");
    await expect(editar.locator("svg")).toHaveCount(0);

    // El aviso de privacidad de «Disponible ahora», entero.
    await expect(page.getByTestId("disponible-ahora")).toContainText(TEXTO_DISPONIBLE);
    expect(await ambarEnElContenido(page)).toBe(1);

    await expect(page.getByRole("region", { name: "Reseñas recibidas" }).getByRole("button", { name: "Ver las 2 reseñas" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Insignias" })).toBeVisible();
    await expect(page.getByText("Ganado este mes")).toBeVisible();
    await expect(page.getByRole("button", { name: "Invitá a tu comercio" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ajustes" })).toHaveAttribute("href", "/profile/settings");
    await expect(page.getByText(/No guardamos tu DNI/)).toBeVisible();
    await sinScrollLateral(page);
  });
}

test("a 390 la ficha sigue con el cielo de hoy", async ({ page }) => {
  await abrirFicha(page, 390);
  await expect(page.locator(".app-cielo")).toHaveCount(1);
  await expect(page.locator(".hoja")).toHaveCount(1);
  await expect(page.getByTestId("ficha-protagonista")).toHaveCount(0);
});

test("a 390 el perfil sigue con el cielo de hoy", async ({ page }) => {
  await abrirPerfil(page, 390);
  await expect(page.locator(".app-cielo")).toHaveCount(1);
  await expect(page.locator(".hoja")).toHaveCount(1);
  await expect(page.getByTestId("perfil-protagonista")).toHaveCount(0);
});

test("la ficha vista por otra persona que trabaja no tiene favoritos ni «Elegir»", async ({ page }) => {
  await abrirFicha(page, 1440, "worker");
  await expect(page.getByRole("button", { name: /favorito/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Elegir/ })).toHaveCount(0);
  await expect(page.getByTestId("ficha-protagonista")).toBeVisible();
});
