import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, confirmarEleccion, injectSession, isoEnDias, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * ADR-0033 (2026-12-01): Candidatos en tarjetas (maqueta
 * `docs/design-system/propuestas/compu-tarjetas/candidatos.html`). A 1440 y
 * 1920 px: el encabezado sin cielo y alineado al logo de la barra, la lista (5
 * columnas) y la ficha de la persona elegida (7) arrancando a la misma altura,
 * un solo botón ámbar en el contenido, elegir otra fila cambia la ficha, el
 * corazón con su nombre accesible, «Elegir a <nombre>» asigna como antes y sin
 * correr de costado. En el celular (390) sigue el cielo de hoy.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "user-1", email: "c@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const persona = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  application_id: `app-${id}`, worker_profile_id: `wp-${id}`, full_name: nombre, photo_url: null, rating: 4.6, is_available: true,
  status: "pendiente", created_at: "2026-11-10T12:00:00-03:00", events_completed: 8, punctuality_rate: 0.92, years_experience: 2,
  badges: [], level: "bronce", identidad_verificada: true, falta_verificar: false,
  es_favorito: false, trabajo_aca: false, turnos_en_el_puesto: 0, nuevo_verificado: false, ...extra,
});
const SHIFT = {
  id: "shift-1", company_id: "c1", position: "mozo", quantity: 1, start_at: isoEnDias(0, "21:00"), end_at: isoEnDias(1, "02:00"),
  pay_amount: "20000", currency: "ARS", tips: true, dress_code: null, urgent: false, address: null, city: "Palermo", latitude: null, longitude: null,
  title: null, description: null, status: "publicado", worker_profile_id: null, created_at: "2026-11-01T12:00:00-03:00", company_name: "Bar Lavalle", company_logo_url: null,
};
const PERFIL = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, user_id: `u-${id}`, full_name: nombre, photo_url: null, city: "Palermo, CABA", skills: ["mozo", "bartender"], years_experience: 4, is_available: true,
  rating: 4.9, events_completed: 38, punctuality_rate: 0.97, badges: [], level: "oro", languages: ["Inglés"], certifications: [],
  bio: "Cuatro años en salón y barra.", cv_url: null, cv_filename: null, cv_kind: null, birth_date: null, age: 27, latitude: null, longitude: null,
  cancellations: 0, no_shows: 0, identidad_verificada: true, ...extra,
});

async function abrir(page: Page, ancho: number, o: { tema?: "light" | "dark"; apps?: unknown[]; perfil?: (id: string, nombre: string) => unknown } = {}) {
  await page.setViewportSize({ width: ancho, height: 1000 });
  await setTheme(page, o.tema ?? "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  const apps = o.apps ?? [persona("1", "Sofía Ramírez"), persona("2", "Lucas Medina"), persona("3", "Valentina Gómez")];
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/shift-1", (r) => r.fulfill(json(SHIFT)));
  await page.route("**/api/v1/applications/shifts/shift-1", (r) => r.fulfill(json(apps)));
  await page.route("**/api/v1/shifts/shift-1/candidates", (r) => r.fulfill(json([])));
  await page.route(/\/api\/v1\/workers\/wp-\d+$/, (r) => {
    const id = r.request().url().split("/").pop()!;
    const nombre = (apps as { worker_profile_id: string; full_name: string }[]).find((a) => a.worker_profile_id === id)?.full_name ?? "Sofía Ramírez";
    return r.fulfill(json(o.perfil ? o.perfil(id, nombre) : PERFIL(id, nombre)));
  });
  await page.route("**/api/v1/favorites/**", (r) => r.fulfill(json({ is_favorite: false })));
  await page.route("**/api/v1/reviews/**", (r) => r.fulfill(json([])));
  await page.goto("/shifts/shift-1/candidates");
}
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

/** Los botones ámbar visibles del contenido (la barra de arriba tiene el suyo): el relleno es el degradé `--barra-ambar`. */
async function ambarEnElContenido(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
    }).length
  );
}

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: encabezado sin cielo alineado al logo, lista y ficha parejas, un solo tomate`, async ({ page }) => {
    await abrir(page, ancho);
    await expect(page.getByRole("heading", { level: 1, name: "Se postularon 3" })).toBeVisible();
    await expect(page.getByTestId("candidatos-turno")).toHaveText("Mozo/a · Hoy, 21:00 – 02:00 · Palermo");
    await expect(page.getByRole("button", { name: "Elegir a Sofía", exact: true })).toBeVisible();

    // Encabezado: sin cielo ni nube, la vuelta (44) alineada al logo de la barra.
    const logo = await box(page, "header.barra-compu a");
    const vuelta = await box(page, 'a[aria-label="Volver al panel"]');
    expect(vuelta.width).toBe(44);
    expect(Math.abs(vuelta.x - logo.x)).toBeLessThanOrEqual(1);
    const cielo = page.locator(".cielo-compu");
    expect(await cielo.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");

    // La lista y la ficha arrancan a la misma altura; la lista, en 5 columnas y la ficha en 7.
    const lista = await box(page, ".tarjeta-compu-lista");
    const ficha = await box(page, '[data-testid="ficha-candidato"]');
    expect(Math.abs(lista.x - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(lista.y - ficha.y)).toBeLessThanOrEqual(1);
    expect(ficha.x).toBeGreaterThan(lista.x + lista.width);
    expect(Math.abs((ficha.width + 20) / (lista.width + 20) - 7 / 5)).toBeLessThan(0.08);

    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });
}

test("a 1440: elegir otra fila cambia la ficha; el corazón tiene nombre y estado", async ({ page }) => {
  await abrir(page, 1440);
  const ficha = page.getByTestId("ficha-candidato");
  await expect(ficha.getByRole("heading", { level: 2, name: "Sofía Ramírez, 27" })).toBeVisible();
  await expect(ficha.getByRole("heading", { name: "Sobre Sofía" })).toBeVisible();
  await expect(page.locator("[data-fila-candidato][data-seleccionada]")).toContainText("Sofía Ramírez");

  await page.getByRole("link", { name: /Lucas Medina/ }).click();
  await expect(page).toHaveURL(/candidates/);
  await expect(page.locator("[data-fila-candidato][data-seleccionada]")).toContainText("Lucas Medina");
  await expect(ficha).toHaveAttribute("aria-label", "Ficha de Lucas Medina");
  await expect(ficha.getByRole("heading", { name: "Sobre Lucas" })).toBeVisible();
  await expect(ficha.getByRole("button", { name: "Elegir a Lucas", exact: true })).toBeVisible();

  let favoritos = 0;
  await page.route("**/api/v1/favorites/wp-2", (r) => {
    favoritos += 1;
    return r.fulfill(json({ is_favorite: true }));
  });
  const corazon = ficha.getByRole("button", { name: "Agregar a favoritos" });
  await expect(corazon).toHaveAttribute("aria-pressed", "false");
  expect((await corazon.boundingBox())!.width).toBe(46);
  await corazon.click();
  await expect(ficha.getByRole("button", { name: "Quitar de favoritos" })).toHaveAttribute("aria-pressed", "true");
  // El corazón cambia al instante (optimista), antes de que salga el pedido: se espera el pedido.
  await expect.poll(() => favoritos).toBe(1);
});

test("a 1440: la ficha dice sólo lo que hay (sin turnos ni nota, «Nuevo en Oído»)", async ({ page }) => {
  await abrir(page, 1440, { perfil: (id, nombre) => PERFIL(id, nombre, { rating: 0, events_completed: 0, punctuality_rate: 0, years_experience: 0, bio: null, skills: [] }) });
  const ind = page.getByTestId("ficha-indicadores");
  await expect(ind).toContainText("Nuevo en Oído");
  await expect(ind).not.toContainText("0%");
  await expect(ind.locator("li")).toHaveCount(1);
  // La experiencia sin años se queda en «Sobre» (no se pierde).
  await expect(page.getByTestId("ficha-candidato").getByText("0 años")).toBeVisible();
});

test("a 1440: sin turnos ni nota pero con años, sale «Nuevo en Oído» junto con la experiencia", async ({ page }) => {
  await abrir(page, 1440, { perfil: (id, nombre) => PERFIL(id, nombre, { rating: null, events_completed: 0, punctuality_rate: 0, years_experience: 5 }) });
  const ind = page.getByTestId("ficha-indicadores");
  await expect(ind).toContainText("Nuevo en Oído");
  await expect(ind).toContainText("5 años");
  await expect(ind.locator("li")).toHaveCount(2);
});

test("a 1440: «Elegir a <nombre>» asigna como antes", async ({ page }) => {
  await abrir(page, 1440);
  let pedido: unknown = null;
  await page.route("**/api/v1/shifts/shift-1/assign", (r) => {
    pedido = r.request().postDataJSON();
    return r.fulfill(json({ ...SHIFT, status: "asignado", worker_profile_id: "wp-1" }));
  });
  await page.getByRole("button", { name: "Elegir a Sofía", exact: true }).click();
  await confirmarEleccion(page, "Sofía");
  await expect(page.getByRole("dialog", { name: "¡Oído! Elegiste a Sofía" })).toBeVisible();
  expect(pedido).toEqual({ worker_profile_id: "wp-1" });
});

test("a 1440: quien no verificó su identidad muestra el aviso en la tarjeta y no el botón", async ({ page }) => {
  await abrir(page, 1440, { apps: [persona("1", "Sofía Ramírez", { identidad_verificada: false, falta_verificar: true }), persona("2", "Lucas Medina")] });
  const ficha = page.getByTestId("ficha-candidato");
  await expect(ficha.getByTestId("falta-verificar-candidato")).toContainText("Todavía no verificó su identidad");
  await expect(ficha.getByRole("button", { name: /^Elegir a/ })).toHaveCount(0);
});

test("a 1440: sin postulantes, el vacío va centrado y a lo ancho, sin ficha", async ({ page }) => {
  await abrir(page, 1440, { apps: [] });
  await expect(page.getByText("Todavía nadie se postuló")).toBeVisible();
  await expect(page.getByTestId("ficha-candidato")).toHaveCount(0);
  const tarjeta = await box(page, ".tarjeta-compu-lista");
  const titulo = await box(page, "text=Todavía nadie se postuló");
  expect(tarjeta.width).toBeGreaterThan(1200);
  expect(Math.abs(titulo.x + titulo.width / 2 - (tarjeta.x + tarjeta.width / 2))).toBeLessThanOrEqual(2);
  await expect(page.getByText("Si algo falla")).toHaveCount(0);
});

test("a 1024: el nombre cabe en una línea y no hay scroll de costado", async ({ page }) => {
  await abrir(page, 1024);
  const nombre = page.getByTestId("ficha-candidato").getByRole("heading", { level: 2 }).first();
  await expect(nombre).toHaveText("Sofía Ramírez, 27");
  const h = (await nombre.boundingBox())!.height;
  expect(h).toBeLessThan(50);
  await sinScrollLateral(page);
});

test("de noche (1440): las tarjetas son la tarjeta noche sobre el lienzo noche", async ({ page }) => {
  await abrir(page, 1440, { tema: "dark" });
  await expect(page.getByRole("button", { name: "Elegir a Sofía", exact: true })).toBeVisible();
  const lienzo = await page.locator(".lienzo-compu").evaluate((el) => getComputedStyle(el).backgroundColor);
  const tarjeta = await page.locator(".tarjeta-compu-lista").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(lienzo).not.toBe(tarjeta);
  // ADR-0039: de noche el lienzo es el negro y la tarjeta, el gris #1f1f1f.
  expect(lienzo).toBe("rgb(10, 10, 10)");
  expect(tarjeta).toBe("rgb(31, 31, 31)");
});

test("en el celular (390): sigue el encabezado de arriba (negro liso), con la persona destacada y las pestañas con raya", async ({ page }) => {
  await abrir(page, 390);
  await expect(page.getByRole("heading", { level: 1, name: "Se postularon 3" })).toBeVisible();
  // ADR-0039: arriba ya no hay degradé de cielo; es el negro liso.
  expect(await page.locator(".cielo-compu").evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).backgroundImage])).toEqual(["rgb(10, 10, 10)", "none"]);
  await expect(page.getByTestId("candidatos-turno")).toHaveText("Mozo/a · Hoy, 21:00 – 02:00");
  await expect(page.locator("[data-destacado]")).toHaveCount(1);
  await expect(page.getByTestId("ficha-candidato")).toHaveCount(0);
  await expect(page.locator(".segmentado-compu")).toHaveCount(0);
  await expect(page.locator(".tarjeta-compu")).toHaveCount(0);
  await sinScrollLateral(page);
});
