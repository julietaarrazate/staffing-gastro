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

async function panel(page: Page, ancho: number, tema: "light" | "dark" = "light", turnos: unknown[] = SEMANA, extra?: (page: Page) => Promise<void>) {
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
  if (extra) await extra(page);
  await page.goto("/shifts");
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: encabezado en una fila, filas de tarjetas parejas, letra en tinta y sin correr de costado`, async ({ page }) => {
    await panel(page, ancho);
    await expect(page.getByTestId("panel-protagonista")).toBeVisible();

    // El encabezado: el título (38 px, peso 500) y las acciones en la misma fila.
    const titulo = page.getByTestId("panel-titulo");
    await expect(titulo).toHaveText("Hola, Julieta");
    await expect(titulo).toHaveCSS("font-size", "38px");
    await expect(page.getByTestId("panel-bajada")).toHaveText("Hoy tenés 2 turnos · 1 sin cubrir · 6 postulaciones sin responder");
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

    // Fila 3: «Esta semana» y su costado arrancan juntos; el costado va a su
    // altura (ninguna tarjeta estirada sin contenido) y, con la lista más larga,
    // no pasa del final de la semana.
    const semana = await box(page, '[data-testid="panel-semana-compu"]');
    const costado = await box(page, '[data-testid="panel-costado"]');
    expect(Math.abs(semana.y - costado.y)).toBeLessThanOrEqual(1);
    expect(costado.y + costado.height).toBeLessThanOrEqual(semana.y + semana.height + 1);
    const estiradas = await page.getByTestId("panel-costado").evaluate((c) =>
      [...c.children].filter((card) => {
        const cs = getComputedStyle(card);
        const hijos = [...card.children].map((h) => h.getBoundingClientRect());
        const contenido = Math.max(...hijos.map((h) => h.bottom)) - Math.min(...hijos.map((h) => h.top));
        const relleno = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
        return card.getBoundingClientRect().height > contenido + relleno + 2;
      }).length
    );
    expect(estiradas).toBe(0);
    await expect(page.getByTestId("panel-costado")).toHaveCSS("position", "sticky");
    // Sin día elegido, la semana entera: los cinco turnos.
    await expect(page.getByTestId("shift-card")).toHaveCount(5);

    // La letra de la compu, en claro, es la tinta negra (ADR-0039); el título de
    // la tarjeta protagonista, que es negra, va en blanco.
    await expect(titulo).toHaveCSS("color", "rgb(10, 10, 10)");
    await expect(page.getByTestId("panel-protagonista")).toHaveCSS("background-color", "rgb(10, 10, 10)");
    await expect(page.locator(".protagonista-titulo")).toHaveCSS("color", "rgb(255, 255, 255)");
    // Sin cielo de franja ni hoja.
    await expect(page.getByTestId("panel-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await sinScrollLateral(page);
  });
}

test("a 1440 de noche la letra es la tinta blanca", async ({ page }) => {
  await panel(page, 1440, "dark");
  await expect(page.getByTestId("panel-titulo")).toHaveCSS("color", "rgb(255, 255, 255)");
});

test("a 1440 las filas compactas conservan las acciones: elegir, pagar, calificar, chat y «Más»", async ({ page }) => {
  await panel(page, 1440);
  // El pago, con sus extras, en cada fila.
  await expect(page.locator('[data-shift-id="s1"] .fila-compu-pago')).toContainText("+ propinas");
  // Hoy: «Elegir a alguien» del que busca y el chat del confirmado.
  await expect(page.locator('[data-shift-id="s1"]').getByRole("link", { name: /Elegir a alguien/ })).toHaveAttribute("href", "/shifts/s1/candidates");
  await expect(page.locator('[data-shift-id="s2"]').getByRole("link", { name: "Abrir chat con el trabajador" })).toHaveAttribute("href", "/chats/s2");
  // Ayer, desde la tira: «Marcar como pagado», «Calificar» (abre la calificación) y «Más».
  await page.getByRole("button", { name: /^miércoles 18/ }).click();
  const ayer = page.locator('[data-shift-id="s4"]');
  await expect(ayer.getByRole("button", { name: "Marcar como pagado" })).toBeVisible();
  const calificar = ayer.getByRole("button", { name: "Calificar" });
  await expect(calificar).toHaveAttribute("aria-controls", "calificar-s4");
  await calificar.click();
  await expect(ayer.getByText("Calificar este turno")).toBeVisible();
  // Cerrar no desmonta la calificación: lo escrito sigue al volver a abrir.
  await ayer.getByPlaceholder(/Comentario/).fill("Muy bien");
  await calificar.click();
  await expect(ayer.getByText("Calificar este turno")).toBeHidden();
  await calificar.click();
  await expect(ayer.getByPlaceholder(/Comentario/)).toHaveValue("Muy bien");
  await ayer.getByRole("button", { name: "Más acciones" }).click();
  await expect(page.getByRole("dialog", { name: "Más acciones" }).getByRole("link", { name: /Duplicar turno/ })).toBeVisible();
});

test("a 1440 «Ver turno» de la protagonista lleva a su día y a su fila", async ({ page }) => {
  await panel(page, 1440, "light", [
    shift("s3", "publicado", "cocinero", { pending_applicants_count: 2, start_at: isoDesdeJueves(2, "20:00"), end_at: isoDesdeJueves(3, "01:00") }),
    shift("s2", "confirmado", "bartender", { worker_name: "Camila Rojas", ...HOY }),
  ]);
  // La semana entera; la protagonista, el del sábado sin cubrir.
  await expect(page.getByTestId("shift-card")).toHaveCount(2);
  await page.getByTestId("panel-protagonista").getByRole("button", { name: "Ver turno" }).click();
  await expect(page.locator('[data-shift-id="s3"]')).toBeInViewport();
  await expect(page.getByRole("button", { name: /^sábado 21/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("shift-card")).toHaveCount(1);
});

test("en el celular (390) sigue el cielo con la hoja, sin las tarjetas de la compu", async ({ page }) => {
  await panel(page, 390);
  await expect(page.getByTestId("panel-cielo")).toBeVisible();
  await expect(page.locator(".hoja").first()).toBeVisible();
  await expect(page.getByTestId("panel-compu")).toHaveCount(0);
  await expect(page.getByTestId("panel-titulo")).toContainText("Hola, Julieta.");
});

test("a 1440 sin día elegido la semana va entera, agrupada por día: hoy, lo que viene y «Antes en la semana»; tocar un día filtra y volver a tocarlo suelta", async ({ page }) => {
  await panel(page, 1440);
  await expect(page.getByTestId("dia-grupo")).toHaveText(["Hoy, jueves 19", "Sábado 21", "Lunes 16", "Miércoles 18"]);
  // El rótulo va justo antes del primer día que ya pasó.
  const antes = await box(page, '[data-testid="antes-en-la-semana"]');
  const lunes = await box(page, '[data-shift-id="s5"]');
  const sabado = await box(page, '[data-shift-id="s3"]');
  expect(antes.y).toBeGreaterThan(sabado.y + sabado.height);
  expect(antes.y).toBeLessThan(lunes.y);
  const tecla = page.getByRole("button", { name: /^sábado 21/ });
  await tecla.click();
  await expect(page.getByTestId("shift-card")).toHaveCount(1);
  await expect(page.locator('[data-shift-id="s3"]')).toBeVisible();
  await expect(page.getByTestId("dia-grupo")).toHaveCount(0);
  await expect(page.getByTestId("antes-en-la-semana")).toHaveCount(0);
  await tecla.click();
  await expect(page.getByTestId("shift-card")).toHaveCount(5);
});

test("a 1440 una fila calificada dice «Tu calificación» con las estrellas", async ({ page }) => {
  await panel(page, 1440, "light", SEMANA, async (p) => {
    await p.route("**/api/v1/reviews/shifts/s5", (r) =>
      r.fulfill(json([{ id: "r1", shift_id: "s5", reviewer_user_id: "u-e", reviewee_user_id: "u-w", rating: 4, comment: null, created_at: "2026-11-17T10:00:00-03:00" }]))
    );
  });
  await expect(page.locator('[data-shift-id="s5"]').getByRole("button", { name: /Tu calificación.*4 de 5/ })).toBeVisible();
  await expect(page.locator('[data-shift-id="s4"]').getByRole("button", { name: "Calificar" })).toBeVisible();
});

test("a 1440 un turno confirmado que ya terminó espera que marques si vino («Para atender»)", async ({ page }) => {
  await panel(page, 1440, "light", [
    shift("v1", "confirmado", "mozo", { worker_name: "Ana Soto", start_at: isoDesdeJueves(0, "06:00"), end_at: isoDesdeJueves(0, "10:00") }),
  ]);
  await expect(page.getByTestId("panel-para-atender")).toContainText("Marcá si vino Ana");
});

test("a 1440 el enlace «?tab=buscando» baja hasta el primer turno que busca", async ({ page }) => {
  const muchos = Array.from({ length: 6 }, (_, i) =>
    shift(`c${i}`, "confirmado", "bartender", { worker_name: "Camila Rojas", start_at: isoDesdeJueves(-3 + (i % 3), "10:00"), end_at: isoDesdeJueves(-3 + (i % 3), "14:00") })
  );
  await page.setViewportSize({ width: 1440, height: 700 });
  await panel(page, 1440, "light", [...muchos, shift("b1", "publicado", "mozo", { pending_applicants_count: 1, start_at: isoDesdeJueves(3, "20:00"), end_at: isoDesdeJueves(3, "23:00") })]);
  await page.goto("/shifts?tab=buscando");
  await expect(page.locator('[data-family="buscando"]')).toHaveAttribute("data-shift-id", "b1");
  await expect(page.locator('[data-shift-id="b1"]')).toBeInViewport();
  await expect(page).toHaveURL(/\/shifts$/);
});

test("a 1440 sin perfil de comercio, la protagonista lleva a completarlo", async ({ page }) => {
  await panel(page, 1440, "light", [], async (p) => {
    await p.route("**/api/v1/shifts/me", (r) => r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ detail: "Primero creá tu perfil de comercio" }) }));
    await p.route("**/api/v1/companies/me/profile", (r) => r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Todavía no creaste tu perfil de comercio" }) }));
  });
  const prota = page.getByTestId("panel-protagonista");
  await expect(prota).toContainText("Te falta completar tu comercio");
  await expect(prota.getByRole("link", { name: "Completar mi comercio" })).toHaveAttribute("href", /bienvenida/);
  await expect(page.getByTestId("panel-compu").getByRole("link", { name: "Publicar turno" })).toHaveCount(0);
});

test("a 1440 si falla la carga, el aviso con «Reintentar» va en lugar de la protagonista y vuelve a pedir", async ({ page }) => {
  let pedidos = 0;
  await panel(page, 1440, "light", [], async (p) => {
    await p.route("**/api/v1/shifts/me", (r) => {
      pedidos += 1;
      return pedidos === 1
        ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "falló" }) })
        : r.fulfill(json(SEMANA));
    });
  });
  const prota = page.getByTestId("panel-protagonista");
  await expect(prota.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await prota.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByTestId("panel-protagonista")).toContainText("Mozo/a para esta noche");
});

test("a 1023 px (tablet) sigue el Panel con el cielo y la hoja", async ({ page }) => {
  await panel(page, 1023);
  await expect(page.getByTestId("panel-cielo")).toBeVisible();
  await expect(page.locator(".hoja").first()).toBeVisible();
  await expect(page.getByTestId("panel-compu")).toHaveCount(0);
  // Y la barra conserva su «Publicar turno».
  await expect(page.locator("header.barra-compu").getByRole("link", { name: "Publicar turno" })).toBeVisible();
});

test("a 1024 la fila más cargada (pastilla, «Calificar», «Marcar como pagado», chat y «Más») no se sale de la tarjeta", async ({ page }) => {
  await panel(page, 1024);
  const fila = page.locator('[data-shift-id="s4"]');
  await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toBeVisible();
  const fuera = await fila.evaluate((f) => {
    const caja = f.getBoundingClientRect();
    return [...f.querySelectorAll(".fila-compu-der *")].filter((e) => e.getBoundingClientRect().right > caja.right + 0.5).length;
  });
  expect(fuera).toBe(0);
  await expect(page.locator(".fila-compu-der").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

// ADR-0039: el día marcado ya no lleva el número en ámbar: va en tinta, con un
// aro de tinta de 2 px (el tomate queda para la acción principal).
for (const [tema, tinta] of [["light", "rgb(10, 10, 10)"], ["dark", "rgb(255, 255, 255)"]] as const) {
  test(`a 1440 (${tema}) el día marcado lleva el número en tinta y un aro de tinta`, async ({ page }) => {
    await panel(page, 1440, tema);
    const dia = page.locator('[data-dia="2026-11-19"]');
    await expect(dia.locator(".dia-compu-numero")).toHaveCSS("color", tinta);
    await expect(dia.locator(".dia-compu[data-marcado]")).toHaveCSS("box-shadow", `${tinta} 0px 0px 0px 2px inset`);
  });
}
