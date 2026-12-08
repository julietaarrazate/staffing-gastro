import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * Mi comercio (`/profile` del comercio) en tarjetas (ADR-0033, 2026-12-06;
 * maqueta `docs/design-system/propuestas/compu-tarjetas/micomercio.html`), a
 * 1440 y 1920 px: el encabezado de una fila sin cielo y alineado al logo de la
 * barra, «Reputación» y la tarjeta de accesos arrancando a la misma y, los tres
 * recuadros a la misma y y la misma altura, ningún ámbar en el contenido, los
 * lápices con su `aria-label` y sin scroll de costado. A 390 sigue el cielo de
 * hoy con la línea «… turnos publicados · pago a tiempo …». Toda la API mockeada.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const claim = (status: string) => ({ claim_type: "negocio_verificado", status, confidence: null, decided_at: null, rejection_reason: null });
const CON_HISTORIA = { name: "Bar Lavalle", category: "Bar", city: "Palermo, CABA", rating: 4.7, events_published: 23, on_time_payment_rate: 0.96, payments_recorded: 18, late_cancellations: 1 };

async function abrir(page: Page, ancho: number, perfil: Record<string, unknown> | null = CON_HISTORIA, claims: unknown[] = [claim("verificada")], alto = 900) {
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill(json(deContrato("auth_me_employer", { full_name: "Julieta Demo", email: "julieta@barlavalle.test" })))
  );
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json({ enabled: true, enabled_at: null, recovery_codes_left: 8 })));
  await page.route("**/api/v1/companies/me/profile", (r) =>
    perfil === null
      ? r.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"Sin perfil"}' })
      : r.fulfill(json(deContrato("perfil_comercio", perfil)))
  );
  await page.route("**/api/v1/reviews/received", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/identity/me", (r) =>
    r.fulfill(json({ user_id: "u", assurance_level: "L0", identidad_verificada: false, claims }))
  );
  await page.goto("/profile");
  await expect(page.getByRole("heading", { level: 1, name: perfil ? "Bar Lavalle" : "Julieta Demo" })).toBeVisible();
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** Los botones ámbar visibles del contenido (la barra de arriba tiene el suyo). */
const ambarEnElContenido = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(246, 169, 42)");
    }).length
  );

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: encabezado sin cielo alineado al logo, «Reputación» y accesos a la misma y, tres recuadros parejos, sin ámbar`, async ({ page }) => {
    await abrir(page, ancho);

    // Encabezado: sin cielo ni nube, el logo del comercio a la x del logo de la barra.
    const logoBarra = await box(page, "header.barra-compu a");
    const logo = await box(page, ".perfil-foto");
    expect(Math.abs(logo.x - logoBarra.x)).toBeLessThanOrEqual(1);
    await expect(page.locator(".app-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await expect(page.getByText("Bar · Palermo, CABA")).toBeVisible();
    await expect(page.getByTestId("perfil-comercio-compu").getByText("Comercio verificado").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Editar perfil" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Editar nombre" })).toBeVisible();

    // «Reputación» (8) y los accesos (4) arrancan a la misma y.
    const rep = await box(page, '[data-testid="tarjeta-reputacion"]');
    const accesos = await box(page, ".tarjeta-compu-filas");
    expect(Math.abs(rep.y - accesos.y)).toBeLessThanOrEqual(1);
    expect(accesos.x).toBeGreaterThan(rep.x + rep.width);
    await expect(page.getByRole("heading", { level: 2, name: "Reputación" })).toBeVisible();
    await expect(page.getByTestId("tarjeta-reputacion").getByText("pago a tiempo 96%")).toHaveCount(0);

    // Los tres recuadros: misma y y misma altura, con los datos de hoy.
    const recuadros = page.getByTestId("reputacion-recuadros").locator(":scope > li");
    await expect(recuadros).toHaveCount(3);
    const cajas = await recuadros.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    for (const c of cajas) {
      expect(Math.abs(c.y - cajas[0].y)).toBeLessThanOrEqual(1);
      expect(Math.abs(c.height - cajas[0].height)).toBeLessThanOrEqual(1);
    }
    await expect(recuadros.nth(0)).toContainText("23");
    await expect(recuadros.nth(0)).toContainText("Turnos publicados");
    await expect(recuadros.nth(1)).toContainText("96%");
    await expect(recuadros.nth(2)).toContainText("Cancelación tardía");
    await expect(recuadros.nth(2)).toContainText("Turnos que cancelaste con el trabajador ya confirmado.");

    expect(await ambarEnElContenido(page)).toBe(0);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: comercio nuevo sin historia, sin recuadros ni ceros; sin cancelaciones el recuadro no va`, async ({ page }) => {
    await abrir(page, ancho, { name: "Bar Lavalle", category: "Bar", city: "Palermo, CABA", rating: 0, events_published: 0, on_time_payment_rate: 0, payments_recorded: 0, late_cancellations: 0 });
    await expect(page.getByText("Tu reputación arranca con tu primer turno.")).toBeVisible();
    await expect(page.getByTestId("reputacion-recuadros")).toHaveCount(0);
    await sinScrollLateral(page);

    await page.unroute("**/api/v1/companies/me/profile");
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(deContrato("perfil_comercio", { ...CON_HISTORIA, late_cancellations: 0 }))));
    await page.reload();
    await expect(page.getByTestId("reputacion-recuadros").locator(":scope > li")).toHaveCount(2);
    await expect(page.getByText("Cancelación tardía")).toHaveCount(0);
  });
}

test("a 1440: la verificación pendiente y la rechazada conservan su texto y sus acciones", async ({ page }) => {
  await abrir(page, 1440, CON_HISTORIA, [claim("pendiente")]);
  await expect(page.getByText("Estamos revisando tu constancia. Te avisamos apenas esté lista.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Subir constancia" })).toHaveCount(0);
  await abrir(page, 1440, CON_HISTORIA, [{ ...claim("rechazada"), rejection_reason: "la imagen no se lee" }]);
  await expect(page.getByText("Rechazada: la imagen no se lee. Podés reenviar.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Subir constancia" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reenviar a revisión" })).toBeVisible();
});

test("a 390 sigue el cielo de hoy con la línea «… turnos publicados · pago a tiempo …»", async ({ page }) => {
  await abrir(page, 390, CON_HISTORIA, [claim("verificada")], 844);
  await expect(page.locator(".app-cielo").first()).toBeVisible();
  await expect(page.locator(".hoja")).toHaveCount(1);
  await expect(page.getByText("23 turnos publicados · pago a tiempo 96%")).toBeVisible();
  await expect(page.getByTestId("perfil-comercio-compu")).toHaveCount(0);
  await sinScrollLateral(page);
});
