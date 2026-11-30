import { test, expect, type Page } from "@playwright/test";
import { fulfillContrato, deContrato } from "./contrato";
import { AHORA_JUEVES, blockExternalHosts, injectSession, isoDesdeJueves, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * ADR-0032 (2026-11-30): Panel, Candidatos y Mis turnos de quien trabaja a
 * todo el ancho, medidos a 1440 px. Cielo de borde a borde (x=0, ancho 1440),
 * hoja alineada al logo de la barra (x=48, margen de la grilla a 1440) y las
 * columnas de cada patrón; la página no corre de costado.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

function shift(id: string, status: string, position: string, extra: Record<string, unknown> = {}) {
  return {
    id, company_id: "c1", position, quantity: 1, start_at: isoDesdeJueves(1, "21:00"), end_at: isoDesdeJueves(2, "02:00"),
    pay_amount: "20000", currency: "ARS", tips: true, meal: false, dress_code: null, urgent: false, address: null, city: "Palermo, CABA",
    latitude: null, longitude: null, title: null, description: null, status,
    worker_profile_id: status === "publicado" ? null : "wp1", created_at: "2026-07-01T12:00:00-03:00", company_name: "Bar Lavalle", company_logo_url: null, ...extra,
  };
}
const HOY = { start_at: isoDesdeJueves(0, "23:00"), end_at: isoDesdeJueves(1, "02:00") };

async function panel(page: Page, turnos: unknown[], ancho = 1440, tema?: "light" | "dark") {
  await page.setViewportSize({ width: ancho, height: 900 });
  if (tema) await setTheme(page, tema);
  await page.clock.setFixedTime(AHORA_JUEVES);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos)));
}

test("Panel a 1440: cielo de borde a borde, 8 + 4 columnas y la tarjeta «Esta semana» en el costado", async ({ page }) => {
  await panel(page, [
    shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY }),
    shift("s2", "confirmado", "bartender", { worker_name: "Camila Rojas", ...HOY }),
    shift("s3", "publicado", "cocinero", { pending_applicants_count: 2, start_at: isoDesdeJueves(2, "20:00"), end_at: isoDesdeJueves(3, "01:00") }),
  ]);
  await page.goto("/shifts");
  await expect(page.getByTestId("shifts-panel-list")).toBeVisible();
  const cielo = await box(page, '[data-testid="panel-cielo"]');
  expect([cielo.x, cielo.width]).toEqual([0, 1440]);
  const logo = await box(page, ".barra-compu .app-ancho a");
  const hoja = await box(page, ".hoja");
  expect(hoja.x).toBe(48);
  expect(hoja.x).toBe(logo.x);
  expect(hoja.width).toBe(1440 - 96);
  // Los turnos en una columna de 8 y la derecha de 4 (con la separación de 32 px).
  const lista = await box(page, '[data-testid="shifts-panel-list"]');
  const asist = await box(page, ".panel-asistente");
  expect(lista.x + lista.width).toBeLessThanOrEqual(asist.x);
  expect(Math.abs(asist.width - (hoja.width - 2 * 32 - 32) / 3)).toBeLessThan(40);
  // Una sola columna de filas.
  const xs = await page.locator('[data-testid="shift-card"]').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().x))).size);
  expect(xs).toBe(1);
  // La tarjeta «Esta semana»: 3 turnos, 1 cubierto, 2 por cubrir.
  const semana = page.getByTestId("panel-semana");
  await expect(semana.getByTestId("panel-semana-turnos")).toHaveText("3");
  await expect(semana.getByTestId("panel-semana-cubiertos")).toHaveText("1");
  await expect(semana.getByTestId("panel-semana-por-cubrir")).toHaveText("2");
  // ADR-0032, revisión del 2026-11-30: la tira va a lo ancho de las 12
  // columnas del cielo (los bordes de la hoja) y la tarjeta «Esta semana» sale
  // del cielo: es la primera del costado de la hoja, arriba del asistente.
  const tira = await box(page, '[data-testid="semana-tira"]');
  const sem = await box(page, '[data-testid="panel-semana"]');
  expect(Math.abs(tira.x - hoja.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tira.x + tira.width - (hoja.x + hoja.width))).toBeLessThanOrEqual(1);
  expect(sem.y).toBeGreaterThan(hoja.y);
  expect(sem.x).toBeGreaterThanOrEqual(lista.x + lista.width);
  expect(Math.abs(sem.x - asist.x)).toBeLessThanOrEqual(1);
  expect(sem.y + sem.height).toBeLessThanOrEqual(asist.y);
  // «Publicar turno» sólo en la barra; «Para atender» lleva a Candidatos.
  await expect(page.getByTestId("panel-cielo").getByRole("link", { name: "Publicar turno" })).toHaveCount(0);
  const atender = page.getByTestId("panel-para-atender");
  await expect(atender.getByRole("link")).toHaveCount(2);
  await expect(atender.getByRole("link").first()).toHaveAttribute("href", "/shifts/s1/candidates");
  await expect(atender.getByRole("link").first()).toContainText("Elegí para Mozo/a");
  await expect(atender.getByRole("link").first()).toContainText("4 postulantes");
  await sinScrollLateral(page);
});

test("Panel a 1440, semana vacía: el vacío compuesto con el próximo turno (y sin «Para atender»)", async ({ page }) => {
  await panel(page, [shift("s9", "publicado", "mozo", { start_at: isoDesdeJueves(12, "20:00"), end_at: isoDesdeJueves(13, "01:00") })]);
  await page.goto("/shifts");
  await expect(page.getByTestId("dia-vacio")).toContainText("Nada en esta semana");
  // ADR-0032, revisión del 2026-11-30: la frase habla de vos («Tu próximo turno es …»).
  await expect(page.getByTestId("dia-vacio-proximo")).toContainText("Tu próximo turno es");
  await expect(page.getByTestId("panel-semana-vacia")).toContainText("Próximo turno:");
  await expect(page.getByTestId("panel-para-atender")).toHaveCount(0);
  await sinScrollLateral(page);
});

test("Panel a 1440, primer día: «Todavía no publicaste turnos» y los tres pasos en fila", async ({ page }) => {
  await panel(page, []);
  await page.goto("/shifts");
  await expect(page.getByTestId("panel-semana-vacia")).toHaveText("Todavía no publicaste turnos");
  const pasos = await page.getByTestId("panel-primer-dia").getByRole("listitem").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y)));
  expect(new Set(pasos).size).toBe(1);
  await sinScrollLateral(page);
});

test("Candidatos a 1440: la lista de 420 px a la izquierda y la ficha en el resto", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const persona = (id: string, nombre: string) => ({
    application_id: `app-${id}`, worker_profile_id: `wp-${id}`, full_name: nombre, photo_url: null, rating: 4.6, is_available: true,
    status: "pendiente", created_at: "2026-11-10T12:00:00-03:00", events_completed: 8, punctuality_rate: 0.92, years_experience: 2,
    badges: [], level: "bronce", identidad_verificada: false, es_favorito: false, trabajo_aca: false, turnos_en_el_puesto: 0, nuevo_verificado: false,
  });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/shift-1", (r) => r.fulfill(json(shift("shift-1", "publicado", "mozo"))));
  await page.route("**/api/v1/applications/shifts/shift-1", (r) => r.fulfill(json([persona("1", "Sofía Ramírez"), persona("2", "Lucas Medina")])));
  await page.route("**/api/v1/shifts/shift-1/candidates", (r) => r.fulfill(json([])));
  await page.goto("/shifts/shift-1/candidates");
  await expect(page.getByRole("button", { name: "Elegir a Sofía", exact: true })).toBeVisible();
  const cielo = await box(page, ".app-cielo");
  expect([cielo.x, cielo.width]).toEqual([0, 1440]);
  const hoja = await box(page, ".hoja");
  expect(hoja.x).toBe(48);
  const lista = await box(page, "[data-fila-candidato]");
  const ficha = await box(page, ".lg\\:sticky");
  expect(ficha.x).toBeGreaterThan(48 + 420);
  expect(ficha.x + ficha.width).toBeLessThanOrEqual(48 + hoja.width);
  expect(lista.width).toBeLessThanOrEqual(420);
  await sinScrollLateral(page);
});

test("Mis turnos (trabajador) a 1440: cielo de franja, tira a todo el ancho y tarjetas de 360 px o más", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const a = (dia: string, hora = "21:00") => `${dia}T${hora}:00-03:00`;
  const asig = (id: string, dia: string, o: Record<string, unknown> = {}) =>
    deContrato("turnos_asignados_trabajador", [{ company_name: "Bar Lavalle", id, position: "mozo", status: "confirmado", start_at: a(dia), end_at: a(dia, "23:30"), ...o }])[0];
  await page.clock.setFixedTime(new Date("2026-11-19T18:30:00-03:00"));
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, "auth_me_worker"));
  await page.route("**/api/v1/shifts/mine**", (r) =>
    r.fulfill(json([asig("hoy", "2026-11-19", { start_at: a("2026-11-19", "19:30") }), asig("sab", "2026-11-21"), asig("dom", "2026-11-22"), asig("mar", "2026-11-17")])),
  );
  await page.goto("/my-shifts");
  await expect(page.getByTestId("semana-tira")).toBeVisible();
  const cielo = await box(page, ".app-cielo");
  expect([cielo.x, cielo.width]).toEqual([0, 1440]);
  const hoja = await box(page, ".hoja");
  expect(hoja.x).toBe(48);
  const tira = await box(page, '[data-testid="semana-tira"]');
  expect(tira.x).toBe(48);
  expect(tira.width).toBe(hoja.width);
  const anchos = await page.locator("[data-shift-id]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(anchos.length).toBeGreaterThanOrEqual(3);
  for (const w of anchos) expect(w).toBeGreaterThanOrEqual(360);
  const filas = await page.locator("[data-shift-id]").evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().y))).size);
  expect(filas).toBeLessThan(anchos.length);
  await sinScrollLateral(page);
});

// El margen de la grilla y su ancho máximo por corte (ADR-0032 §2).
const MARGEN: Record<number, number> = { 1024: 32, 1440: 48, 1920: 64 };

for (const ancho of [1024, 1920]) {
  test(`Panel a ${ancho}: cielo de borde a borde, hoja en la grilla, 8 + 4 columnas y sin correr de costado`, async ({ page }) => {
    await panel(
      page,
      [
        shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY }),
        shift("s2", "confirmado", "bartender", { worker_name: "Camila Rojas", ...HOY }),
      ],
      ancho
    );
    await page.goto("/shifts");
    await expect(page.getByTestId("shifts-panel-list")).toBeVisible();
    const cielo = await box(page, '[data-testid="panel-cielo"]');
    expect([cielo.x, cielo.width]).toEqual([0, ancho]);
    const hoja = await box(page, ".hoja");
    expect(hoja.x).toBe(MARGEN[ancho]);
    expect(hoja.width).toBe(ancho - 2 * MARGEN[ancho]);
    const lista = await box(page, '[data-testid="shifts-panel-list"]');
    const asist = await box(page, ".panel-asistente");
    expect(lista.x + lista.width).toBeLessThanOrEqual(asist.x);
    // ADR-0032, revisión del 2026-11-30: la tira a todo el ancho del cielo y
    // la tarjeta «Esta semana» en el costado de la hoja.
    const sem = await box(page, '[data-testid="panel-semana"]');
    const tira = await box(page, '[data-testid="semana-tira"]');
    expect(Math.abs(tira.width - hoja.width)).toBeLessThanOrEqual(1);
    expect(sem.x).toBeGreaterThanOrEqual(lista.x + lista.width);
    expect(sem.y).toBeGreaterThan(hoja.y);
    await sinScrollLateral(page);
  });
}

// Contraste WCAG de un elemento contra lo que tiene detrás: el fondo se lee de
// una captura (los degradés y el vidrio no se resuelven con `getComputedStyle`).
async function contraste(page: Page, selector: string): Promise<number> {
  const el = page.locator(selector).first();
  const caja = (await el.boundingBox())!;
  const color = await el.evaluate((e) => getComputedStyle(e).color);
  const [r, g, b] = color.match(/[\d.]+/g)!.map(Number);
  // Se esconde la letra para que la captura sea sólo el fondo.
  await el.evaluate((e) => ((e as HTMLElement).style.color = "transparent"));
  const png = (await page.screenshot({ clip: { x: caja.x, y: caja.y, width: caja.width, height: caja.height } })).toString("base64");
  await el.evaluate((e) => ((e as HTMLElement).style.color = ""));
  const fondo = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let R = 0, G = 0, B = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
    return [R / n, G / n, B / n];
  }, png);
  const lum = ([x, y, z]: number[]) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(x) + 0.7152 * f(y) + 0.0722 * f(z);
  };
  const [a, c] = [lum([r, g, b]), lum(fondo)];
  return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
}

for (const tema of ["light", "dark"] as const) {
  test(`Panel a 1440 (${tema}): la tarjeta «Esta semana» y la cuenta de la tira se leen (contraste ≥ 4,5)`, async ({ page }) => {
    await panel(page, [shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY }), shift("s2", "confirmado", "bartender", { worker_name: "Camila", ...HOY })], 1440, tema);
    await page.goto("/shifts");
    await expect(page.getByTestId("panel-semana")).toBeVisible();
    for (const sel of ['[data-testid="panel-semana"] h2', '[data-testid="panel-semana-turnos"]', '[data-testid="panel-semana"] dt', '[data-dia="2026-11-20"] .dia-cuenta', '[data-dia="2026-11-19"] .dia-cuenta']) {
      expect(await contraste(page, sel), sel).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("Panel a 1440: «Para atender» muestra todos los turnos con postulantes (7 de 7)", async ({ page }) => {
  const siete = Array.from({ length: 7 }, (_, i) => shift(`p${i}`, "publicado", "mozo", { pending_applicants_count: i + 1, start_at: isoDesdeJueves(1, `${10 + i}:00`), end_at: isoDesdeJueves(2, "02:00") }));
  await panel(page, siete);
  await page.goto("/shifts");
  const atender = page.getByTestId("panel-para-atender");
  await expect(atender.getByRole("heading", { name: /Para atender/ })).toContainText("7");
  await expect(atender.getByRole("link")).toHaveCount(7);
});

test("Panel a 1440: los números cierran y los asignados sin confirmar tienen su línea", async ({ page }) => {
  await panel(page, [
    shift("a", "asignado", "mozo", HOY),
    shift("b", "asignado", "barista", HOY),
    shift("c", "confirmado", "bartender", { worker_name: "Camila", ...HOY }),
    shift("d", "publicado", "cocinero", HOY),
  ]);
  await page.goto("/shifts");
  const n = async (id: string) => Number(await page.getByTestId(`panel-semana-${id}`).textContent());
  const turnos = await n("turnos");
  expect(turnos).toBe(4);
  expect((await n("cubiertos")) + (await n("por-cubrir"))).toBe(2);
  await expect(page.getByTestId("panel-semana-sin-confirmar")).toHaveText("2 esperan que la persona confirme");
});

test("Panel a 1440, primer día: el bloque vacío lleva «Publicar turno» (el ámbar) y el cielo no", async ({ page }) => {
  await panel(page, []);
  await page.goto("/shifts");
  const boton = page.getByTestId("panel-vacio-compu").getByRole("link", { name: "Publicar turno" });
  await expect(boton).toHaveAttribute("href", "/shifts/new");
  await expect(page.getByTestId("panel-cielo").getByRole("link", { name: "Publicar turno" })).toBeHidden();
  await expect(page.locator("main a.boton-relieve:visible, main button.boton-relieve:visible")).toHaveCount(1);
});

test("Panel a 900 (tablet): «Para atender» va antes que la lista de turnos", async ({ page }) => {
  await panel(page, [shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY })], 900);
  await page.goto("/shifts");
  const atender = await box(page, '[data-testid="panel-para-atender"]');
  const lista = await box(page, '[data-testid="shifts-panel-list"]');
  expect(atender.y + atender.height).toBeLessThanOrEqual(lista.y);
});
