import { test, expect, type Page } from "@playwright/test";
import { AHORA_JUEVES, blockExternalHosts, injectSession, isoDesdeJueves, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * ADR-0033 (2026-12-01): el Panel del comercio en la compu, en tarjetas
 * (maqueta `docs/design-system/propuestas/compu-tarjetas/panel.html`). A 1440 y
 * 1920 px: el encabezado en una fila, la protagonista y «Para atender» de la
 * misma altura, los cuatro indicadores del mismo ancho, «Esta semana» y su
 * costado terminando juntos, la letra noche azul en claro y sin correr de
 * costado. En el celular sigue el cielo con la hoja.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
function shift(id: string, status: string, position: string, extra: Record<string, unknown> = {}) {
  return {
    id, company_id: "c1", position, quantity: 1, start_at: isoDesdeJueves(1, "21:00"), end_at: isoDesdeJueves(2, "02:00"),
    pay_amount: "20000", currency: "ARS", tips: true, meal: false, dress_code: null, urgent: false, address: null, city: "Palermo, CABA",
    latitude: null, longitude: null, title: null, description: null, status,
    worker_profile_id: status === "publicado" ? null : "wp1", created_at: "2026-07-01T12:00:00-03:00", company_name: "Bar Lavalle", company_logo_url: null, ...extra,
  };
}
const HOY = { start_at: isoDesdeJueves(0, "23:00"), end_at: isoDesdeJueves(1, "02:00") };
// La semana de la maqueta: hoy uno por elegir y uno confirmado, el sábado otro
// por elegir, ayer uno terminado sin pagar y el lunes uno pagado.
const SEMANA = [
  shift("s1", "publicado", "mozo", { pending_applicants_count: 4, urgent: true, ...HOY }),
  shift("s2", "confirmado", "bartender", { worker_name: "Camila Rojas", ...HOY }),
  shift("s3", "publicado", "cocinero", { pending_applicants_count: 2, start_at: isoDesdeJueves(2, "20:00"), end_at: isoDesdeJueves(3, "01:00") }),
  shift("s4", "finalizado", "barista", { worker_name: "Tomás Ruiz", start_at: isoDesdeJueves(-1, "18:00"), end_at: isoDesdeJueves(-1, "22:00") }),
  shift("s5", "pagado", "ayudante_cocina", { worker_name: "Lucía Paz", start_at: isoDesdeJueves(-3, "12:00"), end_at: isoDesdeJueves(-3, "18:00") }),
];

async function panel(page: Page, ancho: number, tema: "light" | "dark" = "light", turnos: unknown[] = SEMANA) {
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, tema);
  await page.clock.setFixedTime(AHORA_JUEVES);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos)));
  await page.goto("/shifts");
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: encabezado en una fila, filas de tarjetas parejas, letra noche azul y sin correr de costado`, async ({ page }) => {
    await panel(page, ancho);
    await expect(page.getByTestId("panel-protagonista")).toBeVisible();

    // El encabezado: el título (38 px, peso 500) y las acciones en la misma fila.
    const titulo = page.getByTestId("panel-titulo");
    await expect(titulo).toHaveText("Hola, Julieta");
    await expect(titulo).toHaveCSS("font-size", "38px");
    await expect(page.getByTestId("panel-bajada")).toHaveText("Hoy tenés 2 turnos · 1 sin cubrir · 6 personas esperan tu respuesta");
    const t = await box(page, '[data-testid="panel-titulo"]');
    const bajada = await box(page, '[data-testid="panel-bajada"]');
    const publicar = await box(page, '[data-testid="panel-compu"] a[href="/shifts/new"]');
    const evento = await box(page, '[data-testid="panel-compu"] a[href="/shifts/new-event"]');
    const centroPublicar = publicar.y + publicar.height / 2;
    expect(centroPublicar).toBeGreaterThan(t.y);
    expect(centroPublicar).toBeLessThan(bajada.y + bajada.height);
    expect(Math.abs(evento.y - publicar.y)).toBeLessThanOrEqual(1);
    expect(evento.x).toBeGreaterThan(bajada.x + bajada.width);
    // La barra no repite «Publicar turno».
    await expect(page.locator("header.barra-compu").getByRole("link", { name: "Publicar turno" })).toBeHidden();

    // Fila 1: la protagonista (8) y «Para atender» (4), de la misma altura.
    const prota = await box(page, '[data-testid="panel-protagonista"]');
    const atender = await box(page, '[data-testid="panel-para-atender"]');
    expect(Math.abs(prota.y - atender.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(prota.height - atender.height)).toBeLessThanOrEqual(2);
    expect(atender.x - (prota.x + prota.width)).toBeCloseTo(20, 0);
    await expect(page.getByTestId("panel-protagonista")).toContainText("Mozo/a para esta noche");

    // Fila 2: cuatro indicadores del mismo ancho, en una fila.
    const indicadores = await page.getByTestId("panel-indicador").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.x, r.y, r.width]));
    expect(indicadores).toHaveLength(4);
    const anchos = indicadores.map(([, , w]) => w);
    expect(Math.max(...anchos) - Math.min(...anchos)).toBeLessThanOrEqual(1);
    expect(new Set(indicadores.map(([, y]) => Math.round(y))).size).toBe(1);
    expect(indicadores[0][0]).toBeCloseTo(prota.x, 0);

    // Fila 3: «Esta semana» y su costado terminan a la misma altura.
    const semana = await box(page, '[data-testid="panel-semana-compu"]');
    const costado = await box(page, '[data-testid="panel-costado"]');
    const ultimaDelCostado = await page.getByTestId("panel-costado").locator(":scope > *").last().boundingBox();
    expect(Math.abs(semana.y - costado.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(semana.y + semana.height - (ultimaDelCostado!.y + ultimaDelCostado!.height))).toBeLessThanOrEqual(2);
    // La lista es la del día marcado (hoy): sus dos turnos.
    await expect(page.getByTestId("shift-card")).toHaveCount(2);

    // La letra de la compu, en claro, es la noche azul.
    await expect(titulo).toHaveCSS("color", "rgb(13, 19, 26)");
    await expect(page.locator(".protagonista-titulo")).toHaveCSS("color", "rgb(13, 19, 26)");
    // Sin cielo de franja ni hoja.
    await expect(page.getByTestId("panel-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await sinScrollLateral(page);
  });
}

test("a 1440 de noche la letra no cambia (la tinta clara de siempre)", async ({ page }) => {
  await panel(page, 1440, "dark");
  await expect(page.getByTestId("panel-titulo")).toHaveCSS("color", "rgb(238, 243, 246)");
});

test("a 1440 las filas compactas conservan las acciones: elegir, pagar, calificar, chat y «Más»", async ({ page }) => {
  await panel(page, 1440);
  // Hoy: «Elegir a alguien» del que busca y el chat del confirmado.
  await expect(page.locator('[data-shift-id="s1"]').getByRole("link", { name: /Elegir a alguien/ })).toHaveAttribute("href", "/shifts/s1/candidates");
  await expect(page.locator('[data-shift-id="s2"]').getByRole("link", { name: "Abrir chat con el trabajador" })).toHaveAttribute("href", "/chats/s2");
  // Ayer, desde la tira: «Marcar como pagado», «Calificar» (abre la calificación) y «Más».
  await page.getByRole("button", { name: /^miércoles 18/ }).click();
  const ayer = page.locator('[data-shift-id="s4"]');
  await expect(ayer.getByRole("button", { name: "Marcar como pagado" })).toBeVisible();
  await ayer.getByRole("button", { name: "Calificar" }).click();
  await expect(ayer.getByText("Calificar este turno")).toBeVisible();
  await ayer.getByRole("button", { name: "Más acciones" }).click();
  await expect(page.getByRole("dialog", { name: "Más acciones" }).getByRole("link", { name: /Duplicar turno/ })).toBeVisible();
});

test("a 1440 «Ver turno» de la protagonista lleva a su día y a su fila", async ({ page }) => {
  await panel(page, 1440, "light", [
    shift("s3", "publicado", "cocinero", { pending_applicants_count: 2, start_at: isoDesdeJueves(2, "20:00"), end_at: isoDesdeJueves(3, "01:00") }),
    shift("s2", "confirmado", "bartender", { worker_name: "Camila Rojas", ...HOY }),
  ]);
  // Hoy tiene un turno: la lista es la de hoy; la protagonista, el del sábado sin cubrir.
  await expect(page.getByTestId("shift-card")).toHaveCount(1);
  await page.getByTestId("panel-protagonista").getByRole("button", { name: "Ver turno" }).click();
  await expect(page.locator('[data-shift-id="s3"]')).toBeInViewport();
  await expect(page.getByRole("button", { name: /^sábado 21/ })).toHaveAttribute("aria-pressed", "true");
});

test("en el celular (390) sigue el cielo con la hoja, sin las tarjetas de la compu", async ({ page }) => {
  await panel(page, 390);
  await expect(page.getByTestId("panel-cielo")).toBeVisible();
  await expect(page.locator(".hoja").first()).toBeVisible();
  await expect(page.getByTestId("panel-compu")).toHaveCount(0);
  await expect(page.getByTestId("panel-titulo")).toContainText("Hola, Julieta.");
});
