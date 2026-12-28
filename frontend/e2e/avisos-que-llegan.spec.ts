import { test, expect, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { prepararGuardian } from "./guardian-mocks";
import { AHORA_JUEVES, blockExternalHosts, enDias, injectSession, isoDesdeJueves, mockEmptyNotifications, skipSplash, elegirPuesto } from "./mocks";
import { hastaElUltimoPaso } from "./evento-pasos";

/**
 * Los avisos llegan y dicen la verdad (ADR-0054): al publicar se dice a cuánta
 * gente se le avisó; si no había nadie cerca se dice, y se ofrece compartir el
 * turno. Y cada aviso abre el turno del que habla, en la pestaña que corresponde.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const a = isoDesdeJueves;
const SIN_GENTE = "Todavía no encontramos gente cerca para este turno";

async function base(page: Page, rol: "worker" | "employer", ancho = 390) {
  await page.setViewportSize({ width: ancho, height: ancho < 768 ? 844 : 900 });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.fulfill(json({ detail: "sin simular" }, 500))));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, `auth_me_${rol}`));
}

/** Lo que se copió o se compartió: sin menú de compartir, `shareShift` abre WhatsApp. */
async function mirarCompartir(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { compartido: unknown[] };
    w.compartido = [];
    Object.defineProperty(navigator, "share", { configurable: true, value: (datos: unknown) => { w.compartido.push(datos); return Promise.resolve(); } });
  });
  return () => page.evaluate(() => (window as unknown as { compartido: { url?: string; text?: string }[] }).compartido);
}

const delPanel = (id: string, o: Record<string, unknown> = {}) =>
  deContrato("turnos_del_comercio", [{ id, position: "mozo", start_at: a(2, "20:00"), end_at: a(3, "01:00"), notified_count: null, pending_applicants_count: 0, ...o }])[0];

// ---- Al publicar ----

async function publicarTurno(page: Page, avisados: number | null) {
  await base(page, "employer");
  await page.route("**/api/v1/shifts", (r) => (r.request().method() === "POST" ? r.fulfill(json({ id: "s-nuevo" }, 201)) : r.continue()));
  await page.route("**/api/v1/shifts/s-nuevo/publish", (r) => r.fulfill(json(deContrato("turno_publicar", { id: "s-nuevo", notified_count: avisados, notified_live_count: avisados ? 2 : avisados }))));
  await page.goto("/shifts/new");
  await elegirPuesto(page);
  await page.locator('input[type="datetime-local"]').first().fill(enDias(30, "20:00"));
  await page.locator('input[type="datetime-local"]').nth(1).fill(enDias(30, "23:00"));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByPlaceholder("48.000").fill("15000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.locator("select").nth(1).selectOption("Palermo");
  await page.getByRole("button", { name: "Publicar turno" }).click();
}

test("publicado: dice a cuánta gente se le avisó y qué sigue", async ({ page }) => {
  await publicarTurno(page, 12);
  const ventana = page.getByRole("dialog");
  await expect(ventana.getByText("¡Turno publicado!")).toBeVisible();
  // Dice cuántas estaban disponibles en ese momento y cuántas son de la zona (ADR-0059).
  await expect(ventana.getByTestId("publicado-alcance")).toHaveText("Le avisamos a 12 personas: 2 disponibles ahora y 10 de la zona.");
  await expect(ventana.getByText("Recibís candidatos")).toBeVisible();
  await expect(ventana.getByRole("button", { name: "Compartir el turno" })).toHaveCount(0);
});

test("publicado sin nadie cerca: no promete candidatos y ofrece compartir el turno", async ({ page }) => {
  const compartido = await mirarCompartir(page);
  await publicarTurno(page, 0);
  const ventana = page.getByRole("dialog");
  await expect(ventana.getByTestId("publicado-alcance")).toHaveText(`${SIN_GENTE}.`);
  await expect(ventana.getByText("Ya le avisamos al equipo de Oído.", { exact: false })).toBeVisible();
  await expect(ventana.getByText("Recibís candidatos")).toHaveCount(0);
  await ventana.getByRole("button", { name: "Compartir el turno" }).click();
  await expect.poll(async () => (await compartido())[0]?.url).toMatch(/\/turno\/s-nuevo$/);
});

test("publicado sin saber a cuántos se les avisó: no inventa un número", async ({ page }) => {
  await publicarTurno(page, null);
  await expect(page.getByTestId("publicado-alcance")).toHaveText("Ya estamos buscando personal para vos.");
});

test("un evento dice a cuánta gente se le avisó y para qué puestos no había nadie", async ({ page }) => {
  await base(page, "employer");
  await page.route("**/api/v1/companies/me/profile", (r) =>
    r.fulfill(json(deContrato("perfil_comercio", { address: "Honduras 5200, Palermo", city: "Palermo", latitude: -34.5875, longitude: -58.43 }))));
  await page.route("**/api/v1/shifts/events", (r) =>
    r.fulfill(json({
      event_id: "ev-1", requested: 3, notified_count: 12, notified_live_count: 3,
      shifts: [delPanel("e1", { notified_count: 12 }), delPanel("e2", { position: "bachero", notified_count: 0 }), delPanel("e3", { position: "bachero", notified_count: 0 })],
    }, 201)));
  await page.goto("/shifts/new-event");
  await hastaElUltimoPaso(page);
  await page.getByRole("button", { name: "Publicar evento" }).click();
  await expect(page.getByTestId("evento-alcance")).toHaveText("Le avisamos a 12 personas: 3 disponibles ahora y 9 de la zona.");
  await expect(page.getByTestId("evento-sin-gente")).toHaveText("Todavía no encontramos gente cerca para: Bachero/a (2). Ya le avisamos al equipo de Oído.");
});

// ---- El panel y Candidatos ----

for (const ancho of [390, 1280]) {
  test(`${ancho}: el panel dice a cuánta gente se le avisó mientras nadie se postula`, async ({ page }) => {
    await page.clock.setFixedTime(AHORA_JUEVES);
    await base(page, "employer", ancho);
    await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([delPanel("s1", { notified_count: 12, notified_live_count: 0, published_at: a(0, "11:50") })])));
    await page.goto("/shifts");
    const aviso = page.getByTestId(ancho < 1024 ? "panel-nadie" : "panel-protagonista");
    await expect(aviso).toContainText("Todavía nadie cantó «oído»");
    // Nadie estaba disponible en ese momento: no se dice que están «cerca» (ADR-0059).
    await expect(aviso).toContainText("Le avisamos a 12 personas de la zona.");
    await expect(page.locator('[data-shift-id="s1"]')).toContainText(
      ancho < 1024 ? "Le avisamos a 12 personas de la zona." : "Buscando · le avisamos a 12 personas y todavía nadie se postuló");
  });

  test(`${ancho}: sin nadie cerca, el panel lo dice y ofrece compartir en lugar de invitar`, async ({ page }) => {
    await page.clock.setFixedTime(AHORA_JUEVES);
    const compartido = await mirarCompartir(page);
    await base(page, "employer", ancho);
    let publicado = a(0, "11:50");
    await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([delPanel("s1", { notified_count: 0, published_at: publicado })])));
    await page.goto("/shifts");
    const aviso = page.getByTestId(ancho < 1024 ? "panel-nadie" : "panel-protagonista");
    await expect(aviso).toContainText(SIN_GENTE);
    await expect(aviso).toContainText("Ya le avisamos al equipo de Oído.");
    // Recién publicado, buscar de nuevo encuentra lo mismo: nadie.
    await expect(aviso.getByRole("link", { name: /Invitar gente cerca|Buscar de nuevo/ })).toHaveCount(0);
    // Un día después puede haberse sumado alguien.
    publicado = a(-1, "20:00");
    await page.reload();
    await expect(aviso.getByRole("link", { name: "Buscar de nuevo" })).toHaveAttribute("href", "/search?turno=s1&skill=mozo");
    await expect(aviso.getByRole("link", { name: "Invitar gente cerca" })).toHaveCount(0);
    await aviso.getByTestId(ancho < 1024 ? "panel-compartir" : "protagonista-compartir").click();
    await expect.poll(async () => (await compartido())[0]?.url).toMatch(/\/turno\/s1$/);
  });

  test(`${ancho}: Candidatos sin nadie cerca no manda a mirar recomendados`, async ({ page }) => {
    await base(page, "employer", ancho);
    await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(deContrato("turno_publicado_comercio", { id: "s1", notified_count: 0 }))));
    await page.goto("/shifts/s1/candidates");
    await expect(page.getByText(SIN_GENTE)).toBeVisible();
    await expect(page.getByRole("button", { name: "Compartir el turno" })).toBeVisible();
    await expect(page.getByText("Mientras tanto, mirá los recomendados.", { exact: false })).toHaveCount(0);
  });

  // El cero es de cuando se publicó; Recomendados se calcula en el momento.
  test(`${ancho}: si después se sumó alguien, Candidatos no dice que no hay nadie`, async ({ page }) => {
    await base(page, "employer", ancho);
    await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(deContrato("turno_publicado_comercio", { id: "s1", notified_count: 0 }))));
    let contestar = () => {};
    const llega = new Promise<void>((listo) => { contestar = listo; });
    await page.route("**/api/v1/shifts/s1/candidates", async (r) => {
      await llega;
      await r.fulfill(json(deContrato("candidatos_recomendados", [{ full_name: "Ana Paz" }])));
    });
    await page.goto("/shifts/s1/candidates");
    await expect(page.getByText(/Mozo/).first()).toBeVisible();
    // Mientras no se sabe, ninguna de las dos cosas.
    await expect(page.getByText(SIN_GENTE)).toHaveCount(0);
    await expect(page.getByText("Todavía nadie se postuló")).toHaveCount(0);
    contestar();
    await expect(page.getByText("Todavía nadie se postuló")).toBeVisible();
    await expect(page.getByText("Mientras tanto, mirá los recomendados.", { exact: false })).toBeVisible();
    await expect(page.getByText(/no encontramos gente cerca/i)).toHaveCount(0);
  });
}

test("si Recomendados no carga, Candidatos no afirma que no hay nadie cerca", async ({ page }) => {
  await base(page, "employer");
  await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(deContrato("turno_publicado_comercio", { id: "s1", notified_count: 0 }))));
  await page.route("**/api/v1/shifts/s1/candidates", (r) => r.fulfill(json({ detail: "no" }, 500)));
  await page.goto("/shifts/s1/candidates");
  await expect(page.getByText("Todavía nadie se postuló")).toBeVisible();
  await expect(page.getByText("No pudimos cargar los recomendados.", { exact: false })).toBeVisible();
  await expect(page.getByText(/no encontramos gente cerca/i)).toHaveCount(0);
});

test("Candidatos con gente avisada y sin postulantes dice a cuántas personas", async ({ page }) => {
  await base(page, "employer");
  await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(deContrato("turno_publicado_comercio", { id: "s1", notified_count: 1, notified_live_count: 1 }))));
  await page.goto("/shifts/s1/candidates");
  await expect(page.getByText("Todavía nadie se postuló")).toBeVisible();
  await expect(page.getByText("Le avisamos a 1 persona disponible ahora.", { exact: false })).toBeVisible();
});

test("un turno de antes, sin el dato de quién estaba disponible, sigue diciendo sólo el total", async ({ page }) => {
  await base(page, "employer");
  await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(deContrato("turno_publicado_comercio", { id: "s1", notified_count: 4, notified_live_count: null }))));
  await page.goto("/shifts/s1/candidates");
  await expect(page.getByText("Le avisamos a 4 personas cerca.", { exact: false })).toBeVisible();
});

// ---- Cada aviso abre su turno ----

for (const ancho of [390, 1280]) {
  test(`${ancho}: el aviso de un turno de otra semana abre el panel en su día, con la fila marcada`, async ({ page }) => {
    await page.clock.setFixedTime(AHORA_JUEVES);
    await base(page, "employer", ancho);
    await page.route("**/api/v1/shifts/me", (r) =>
      r.fulfill(json([
        delPanel("hoy", { start_at: a(0, "20:00"), end_at: a(1, "01:00") }),
        delPanel("otra", { position: "bartender", start_at: a(9, "20:00"), end_at: a(10, "01:00") }),
      ])));
    await page.goto("/shifts?turno=otra");
    const fila = page.locator('[data-shift-id="otra"]');
    await expect(fila).toBeInViewport();
    await expect(fila).toHaveClass(/outline-primary-text/);
    await expect(page.getByRole("button", { name: /^sábado 28/ })).toHaveAttribute("aria-pressed", "true");
    // Sin el parámetro: una recarga no vuelve a saltar, y el mismo aviso anda otra vez.
    await expect(page).toHaveURL(/\/shifts$/);
  });

  test(`${ancho}: «Cambió un turno al que te postulaste» abre «Postulaciones» con ese turno marcado`, async ({ page }) => {
    await page.clock.setFixedTime(AHORA_JUEVES);
    await base(page, "worker", ancho);
    const turno = (id: string, dias: number) => ({ id, position: "mozo", status: "publicado", company_name: "Bar Lavalle", start_at: a(dias, "20:00"), end_at: a(dias + 1, "01:00") });
    await page.route("**/api/v1/applications/mine**", (r) =>
      r.fulfill(json(deContrato("postulaciones_mias", [
        { id: "p1", shift_id: "cerca", status: "pendiente", shift: turno("cerca", 1) },
        { id: "p2", shift_id: "lejos", status: "pendiente", shift: turno("lejos", 9) },
      ]))));
    await page.goto("/my-shifts?turno=lejos");
    await expect(page.getByRole("button", { name: /^Postulaciones/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#turno-lejos")).toBeInViewport();
    await expect(page.locator("#turno-lejos")).toHaveClass(/ring-primary-text/);
    await expect(page).toHaveURL(/\/my-shifts$/);
  });
}

test("un aviso de un turno que ya no está no rompe nada", async ({ page }) => {
  await page.clock.setFixedTime(AHORA_JUEVES);
  await base(page, "employer");
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([delPanel("s1")])));
  await page.goto("/shifts?turno=no-esta");
  await expect(page.locator('[data-shift-id="s1"]')).toBeVisible();
  await expect(page).toHaveURL(/\/shifts$/);
  await expect(page.locator(".outline-primary-text")).toHaveCount(0);
});

// ---- La administración ----

for (const ancho of [390, 1280]) {
  test(`${ancho}: «Gente por zona» cuenta por puesto cuántos se enteran en el momento`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await prepararGuardian(page, "admin", "light");
    await page.goto("/admin/metricas");
    const seccion = page.getByTestId("gente-por-zona");
    const filas = seccion.locator("tbody tr");
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(0)).toHaveText(/Palermo, CABA\s*6\s*4/);
    await expect(filas.nth(2)).toHaveText(/Sin zona cargada\s*1\s*1/);
    await expect(seccion.locator("tfoot")).toHaveText(/Total\s*9\s*5/);
    await seccion.getByLabel("Puesto").selectOption({ label: "Bachero/a (3)" });
    await expect(filas).toHaveCount(1);
    await expect(filas.first()).toHaveText(/Palermo, CABA\s*3\s*1/);
    await seccion.getByLabel("Puesto").selectOption({ label: "Sommelier (0)" });
    await expect(seccion).toContainText("Nadie disponible para Sommelier.");
  });
}

test("si el servidor todavía no tiene «Gente por zona», Métricas se ve igual y sin error", async ({ page }) => {
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/admin/people-by-zone", (r) => r.fulfill(json({ detail: "Not Found" }, 404)));
  await page.goto("/admin/metricas");
  await expect(page.getByText("Semana por semana", { exact: true })).toBeVisible();
  await expect(page.getByTestId("gente-por-zona")).toHaveCount(0);
});
