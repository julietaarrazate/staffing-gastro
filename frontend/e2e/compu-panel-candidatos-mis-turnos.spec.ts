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

// ADR-0033 (2026-12-01): desde `lg` el Panel deja el cielo de franja y la hoja
// (ADR-0032) y va en tarjetas sobre el lienzo. Lo que medía el cielo y la hoja
// pasa a medir la grilla de tarjetas, alineada a la barra.
test("Panel a 1440: sin cielo ni hoja, las tarjetas en la grilla de la barra, «Para atender» lleva a Candidatos", async ({ page }) => {
  await panel(page, [
    shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY }),
    shift("s2", "confirmado", "bartender", { worker_name: "Camila Rojas", ...HOY }),
    shift("s3", "publicado", "cocinero", { pending_applicants_count: 2, start_at: isoDesdeJueves(2, "20:00"), end_at: isoDesdeJueves(3, "01:00") }),
  ]);
  await page.goto("/shifts");
  await expect(page.getByTestId("shifts-panel-list")).toBeVisible();
  await expect(page.getByTestId("panel-cielo")).toHaveCount(0);
  await expect(page.locator(".hoja")).toHaveCount(0);
  const logo = await box(page, ".barra-compu .app-ancho a");
  const prota = await box(page, '[data-testid="panel-protagonista"]');
  const atender = await box(page, '[data-testid="panel-para-atender"]');
  expect(prota.x).toBe(48);
  expect(prota.x).toBe(logo.x);
  expect(Math.round(atender.x + atender.width)).toBe(1440 - 48);
  // Los turnos de la semana entera, en una columna.
  const xs = await page.locator('[data-testid="shift-card"]').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().x))).size);
  expect(xs).toBe(1);
  await expect(page.getByTestId("shift-card")).toHaveCount(3);
  // Los indicadores de la semana: 3 turnos, 1 cubierto, 2 por cubrir; 6 postulantes esperan.
  await expect(page.getByTestId("panel-semana-turnos")).toHaveText("3");
  await expect(page.getByTestId("panel-semana-cubiertos")).toHaveText("1");
  await expect(page.getByTestId("panel-semana-por-cubrir")).toHaveText("2");
  await expect(page.getByTestId("panel-postulantes-esperando")).toHaveText("6");
  // «Publicar turno» va en el encabezado del Panel y la barra no lo repite.
  await expect(page.locator("header.barra-compu").getByRole("link", { name: "Publicar turno" })).toBeHidden();
  await expect(page.getByTestId("panel-compu").getByRole("link", { name: "Publicar turno" })).toHaveAttribute("href", "/shifts/new");
  const lista = page.getByTestId("panel-para-atender");
  await expect(lista.getByRole("link")).toHaveCount(2);
  await expect(lista.getByRole("link").first()).toHaveAttribute("href", "/shifts/s1/candidates");
  await expect(lista.getByRole("link").first()).toContainText("Elegí para Mozo/a");
  await expect(lista.getByRole("link").first()).toContainText("4 postulantes");
  await sinScrollLateral(page);
});

// ADR-0033: con un turno más adelante, ése es la protagonista; la lista de la
// semana está vacía: desde el 2027-01-01 se dice en una línea y el que viene
// está abajo, en «Más adelante».
test("Panel a 1440, semana vacía: el próximo turno es la protagonista y está en «Más adelante» (sin «Para atender»)", async ({ page }) => {
  await panel(page, [shift("s9", "publicado", "mozo", { start_at: isoDesdeJueves(12, "20:00"), end_at: isoDesdeJueves(13, "01:00") })]);
  await page.goto("/shifts");
  await expect(page.getByTestId("dia-vacio")).toContainText("Esta semana no hay turnos");
  await expect(page.getByTestId("mas-adelante")).toContainText("Mozo/a");
  await expect(page.getByTestId("panel-protagonista")).toContainText("Mozo/a para");
  await expect(page.getByTestId("protagonista-estado")).toHaveText("Sin cubrir");
  await expect(page.getByTestId("panel-para-atender")).toHaveCount(0);
  // Sin nada que atender, los atajos ocupan ese lugar.
  await expect(page.getByRole("navigation", { name: "Atajos" })).toHaveCount(1);
  await sinScrollLateral(page);
});

// ADR-0033: el primer día la protagonista es el vacío y los tres pasos van al
// costado, de la misma altura.
test("Panel a 1440, primer día: «Todavía no publicaste turnos» y los tres pasos al costado", async ({ page }) => {
  await panel(page, []);
  await page.goto("/shifts");
  await expect(page.getByTestId("panel-vacio-compu")).toContainText("Todavía no publicaste turnos");
  await expect(page.getByTestId("panel-primer-dia").getByRole("listitem")).toHaveCount(3);
  const prota = await box(page, '[data-testid="panel-protagonista"]');
  const pasos = await box(page, '[data-testid="panel-primer-dia"]');
  expect(Math.abs(prota.height - pasos.height)).toBeLessThanOrEqual(2);
  expect(pasos.x).toBeGreaterThan(prota.x + prota.width);
  await sinScrollLateral(page);
});

// ADR-0033 (2026-12-01): Candidatos pasó a tarjetas (lista de 5 columnas y ficha de 7 sobre el lienzo, sin cielo
// de franja ni hoja). Antes medía «cielo a todo el ancho, hoja en x=48 y lista de 420 px»; ahora esos números
// ya no existen. El detalle de la pantalla está en `compu-tarjetas-candidatos.spec.ts`.
test("Candidatos a 1440: la lista a la izquierda y la ficha a la derecha, en tarjetas sobre el lienzo", async ({ page }) => {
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
  const lista = await box(page, ".tarjeta-compu-lista");
  const ficha = await box(page, '[data-testid="ficha-candidato"]');
  expect(lista.x).toBe(48);
  expect(ficha.x).toBeGreaterThan(lista.x + lista.width);
  expect(ficha.x + ficha.width).toBeLessThanOrEqual(1440 - 48);
  await sinScrollLateral(page);
});

// ADR-0033 (2026-12-08): se cambió lo que medía lo viejo (cielo de franja, `.hoja` y
// tarjetas `auto-fill` de 360 px): ahora no hay cielo ni hoja, la semana es una
// tarjeta a todo el ancho de la grilla y los turnos van en la grilla de 12.
test("Mis turnos (trabajador) a 1440: sin cielo, semana en una tarjeta a todo el ancho y tarjetas en la grilla", async ({ page }) => {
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
  await expect(page.locator(".app-cielo")).toHaveCount(0);
  await expect(page.locator(".hoja")).toHaveCount(0);
  const tira = await box(page, ".tarjeta-compu-semana");
  expect(tira.x).toBe(48);
  expect(tira.width).toBe(1344);
  const hoy = await box(page, '[data-shift-id="hoy"]');
  const proximos = await box(page, '[data-testid="turnos-proximos"]');
  expect(hoy.x).toBe(48);
  expect(Math.round(proximos.x + proximos.width)).toBe(1392);
  expect(Math.abs(hoy.y - proximos.y)).toBeLessThanOrEqual(1);
  await sinScrollLateral(page);
});

// El margen de la grilla y su ancho máximo por corte (ADR-0032 §2).
const MARGEN: Record<number, number> = { 1024: 32, 1440: 48, 1920: 64 };

// ADR-0033: la grilla de tarjetas sigue a la barra en cada corte (margen y 12
// columnas con 20 px entre tarjetas); antes medía el cielo y la hoja.
for (const ancho of [1024, 1920]) {
  test(`Panel a ${ancho}: las tarjetas en la grilla de la barra, 8 + 4 columnas y sin correr de costado`, async ({ page }) => {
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
    const prota = await box(page, '[data-testid="panel-protagonista"]');
    const atender = await box(page, '[data-testid="panel-para-atender"]');
    const grilla = ancho - 2 * MARGEN[ancho];
    const col = (grilla - 11 * 20) / 12;
    expect(prota.x).toBe(MARGEN[ancho]);
    expect(Math.abs(prota.width - (8 * col + 7 * 20))).toBeLessThanOrEqual(1);
    expect(Math.abs(atender.width - (4 * col + 3 * 20))).toBeLessThanOrEqual(1);
    expect(Math.abs(atender.x + atender.width - (MARGEN[ancho] + grilla))).toBeLessThanOrEqual(1);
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

// ADR-0033: lo que se lee en las tarjetas nuevas (contraste ≥ 4,5), sobre el
// blanco, el campo, el cielo difuminado y el día marcado.
for (const tema of ["light", "dark"] as const) {
  test(`Panel a 1440 (${tema}): las tarjetas, los indicadores y la tira se leen (contraste ≥ 4,5)`, async ({ page }) => {
    await panel(page, [shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY }), shift("s2", "confirmado", "bartender", { worker_name: "Camila", ...HOY })], 1440, tema);
    await page.goto("/shifts");
    await expect(page.getByTestId("panel-protagonista")).toBeVisible();
    for (const sel of [
      '[data-testid="panel-bajada"]',
      ".protagonista-titulo",
      ".protagonista-meta",
      '[data-testid="protagonista-estado"]',
      ".tarjeta-compu-titulo",
      '[data-testid="panel-semana-turnos"]',
      ".indicador-compu-etiqueta",
      '[data-testid="panel-semana-cubiertos-chip"]',
      '[data-dia="2026-11-20"] .dia-compu-cuenta',
      '[data-dia="2026-11-19"] .dia-compu-numero',
      ".fila-compu-linea",
      '[data-testid="para-atender-cuenta"]',
    ]) {
      expect(await contraste(page, sel), sel).toBeGreaterThanOrEqual(4.5);
    }
  });
}

// ADR-0033: «Para atender» muestra tres y «Ver todo» abre el resto, para que la
// tarjeta no estire la fila de la protagonista.
test("Panel a 1440: «Para atender» cuenta los 7 turnos con postulantes y «Ver todo» los muestra", async ({ page }) => {
  const siete = Array.from({ length: 7 }, (_, i) => shift(`p${i}`, "publicado", "mozo", { pending_applicants_count: i + 1, start_at: isoDesdeJueves(1, `${10 + i}:00`), end_at: isoDesdeJueves(2, "02:00") }));
  await panel(page, siete);
  await page.goto("/shifts");
  const atender = page.getByTestId("panel-para-atender");
  await expect(atender.getByTestId("para-atender-cuenta")).toHaveText("7");
  await expect(atender.getByRole("link")).toHaveCount(3);
  await atender.getByRole("button", { name: /Ver todo \(7\)/ }).click();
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
  // ADR-0033: la línea de los que esperan confirmar es la pastilla de «Cubiertos».
  await expect(page.getByTestId("panel-semana-cubiertos-chip")).toHaveText("2 sin confirmar");
});

// ADR-0033: el único ámbar fuerte es «Publicar turno» del encabezado (la barra
// no lo repite en el Panel), también el primer día.
test("Panel a 1440, primer día: «Publicar turno» es el tomate del encabezado y no hay otro", async ({ page }) => {
  await panel(page, []);
  await page.goto("/shifts");
  const boton = page.getByTestId("panel-compu").getByRole("link", { name: "Publicar turno" });
  await expect(boton).toHaveAttribute("href", "/shifts/new");
  await expect(boton).toHaveClass(/boton-compu-ambar/);
  await expect(page.locator("header.barra-compu").getByRole("link", { name: "Publicar turno" })).toBeHidden();
  await expect(page.locator("main .boton-compu-ambar:visible, main .boton-relieve:visible")).toHaveCount(1);
});

test("Panel a 900 (tablet): «Para atender» va antes que la lista de turnos", async ({ page }) => {
  await panel(page, [shift("s1", "publicado", "mozo", { pending_applicants_count: 4, ...HOY })], 900);
  await page.goto("/shifts");
  const atender = await box(page, '[data-testid="panel-para-atender"]');
  const lista = await box(page, '[data-testid="shifts-panel-list"]');
  expect(atender.y + atender.height).toBeLessThanOrEqual(lista.y);
});
