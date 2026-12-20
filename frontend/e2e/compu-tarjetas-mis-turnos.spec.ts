import { test, expect, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Mis turnos de quien trabaja en tarjetas (ADR-0033, 2026-12-08; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/mis-turnos.html`) a 1440 y 1920 px:
 * sin cielo; el turno de hoy y «Próximos» a la misma y; los siete días del mismo
 * ancho y alto; un solo botón ámbar relleno; el texto completo de «Avisá que vas
 * en camino»; pestañas con `aria-selected`/`aria-pressed` y sin scroll de costado.
 * A 390 siguen con el cielo de hoy. Reloj fijo: jueves 19/11/2026, 18:30.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const AHORA = new Date("2026-11-19T18:30:00-03:00");
const a = (dia: string, hora = "21:00") => `${dia}T${hora}:00-03:00`;
const turno = (o: Record<string, unknown>) => deContrato("turnos_asignados_trabajador", [{ company_name: "Bar Lavalle", ...o }])[0];
const TURNOS = () => [
  turno({ id: "hoy", position: "bartender", status: "confirmado", start_at: a("2026-11-19", "19:30"), end_at: a("2026-11-20", "01:30") }),
  turno({ id: "s1", position: "mozo", status: "confirmado", start_at: a("2026-11-20"), end_at: a("2026-11-21", "02:00") }),
  turno({ id: "t1", position: "mozo", status: "pagado", start_at: a("2026-11-16"), end_at: a("2026-11-17", "02:00") }),
];

async function abrir(page: Page, ancho: number, turnos: unknown[] = TURNOS()) {
  await page.setViewportSize({ width: ancho, height: ancho < 1024 ? 844 : 900 });
  await page.clock.setFixedTime(AHORA);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, "auth_me_worker"));
  await page.route("**/api/v1/shifts/mine**", (r) => r.fulfill(json(turnos)));
  await page.goto("/my-shifts");
  await expect(page.getByRole("heading", { level: 1, name: "Mis turnos" })).toBeVisible();
  await expect(page.locator('[data-shift-id="hoy"]')).toBeVisible();
}
const caja = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: sin cielo, hoy y «Próximos» a la misma y, la semana pareja, un solo tomate y el aviso completo`, async ({ page }) => {
    await abrir(page, ancho);
    // Sin cielo ni hoja; el encabezado alineado al logo.
    await expect(page.locator(".app-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const logo = await caja(page, "header.barra-compu a");
    const titulo = await caja(page, "main h1");
    expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
    await expect(page.getByText("Esta semana ·")).toContainText("16 – 22 nov");

    // Pestañas: pastilla con la activa marcada.
    const pestanas = page.locator("[data-pestanas]");
    await expect(pestanas.getByRole("button", { name: /^Asignados/ })).toHaveAttribute("aria-pressed", "true");
    await expect(pestanas.getByRole("button", { name: /^Postulaciones/ })).toHaveAttribute("aria-pressed", "false");
    await expect(pestanas.getByRole("button", { name: /^Guardados/ })).toHaveAttribute("aria-pressed", "false");

    // Los siete días: mismo ancho y alto; el de hoy, con borde (no relleno) ámbar.
    const dias = page.getByRole("list", { name: "Días de la semana" }).getByRole("button");
    await expect(dias).toHaveCount(7);
    const cajas = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(async (i) => (await dias.nth(i).boundingBox())!));
    for (const c of cajas) {
      expect(Math.abs(c.width - cajas[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(c.height - cajas[0].height)).toBeLessThanOrEqual(1);
    }
    await expect(dias.nth(3)).toContainText("1 turno");
    await expect(dias.nth(1)).toContainText("Sin turnos");
    expect(await dias.nth(3).evaluate((el) => getComputedStyle(el).boxShadow)).toContain("inset");

    // Hoy (izquierda) y «Próximos» (derecha) arrancan a la misma y.
    const hoy = await caja(page, '[data-testid="shift-card"][data-turno="destacado"]');
    const proximos = await caja(page, '[data-testid="turnos-proximos"]');
    expect(Math.abs(hoy.y - proximos.y)).toBeLessThanOrEqual(1);
    expect(proximos.x).toBeGreaterThan(hoy.x + hoy.width);
    await expect(page.getByTestId("turnos-proximos").getByRole("heading", { level: 2, name: "Próximos" })).toBeVisible();

    // El texto completo de «Avisá que vas en camino» y su botón ámbar.
    const protagonista = page.locator('[data-shift-id="hoy"]');
    await expect(protagonista).toContainText("Avisá que vas en camino");
    await expect(protagonista).toContainText(
      "El comercio ve dónde estás mientras viajás, hasta que marcás tu llegada. Podés cortarlo cuando quieras: deja de verte en el momento.",
    );
    await expect(protagonista.getByText("«Llegué» se habilita 30 min antes del turno.")).toBeVisible();
    // Cancelar a la izquierda del pie, Reportar a la derecha.
    const cancelar = await protagonista.getByRole("button", { name: /Cancelar mi asignación/ }).boundingBox();
    const reportar = await protagonista.getByRole("link", { name: "Reportar un problema" }).boundingBox();
    expect(cancelar!.x).toBeLessThan(reportar!.x);
    expect(Math.abs(cancelar!.y - reportar!.y)).toBeLessThan(30);

    // Un solo botón ámbar relleno en el contenido.
    const ambar = await page.evaluate(
      () =>
        [...document.querySelectorAll("main button, main a")].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
        }).length,
    );
    expect(ambar).toBe(1);
    await expect(page.locator("button.boton-relieve:not(:disabled)")).toHaveText("Voy en camino");

    // Terminados con su cuenta, y sin scroll de costado.
    await expect(page.getByRole("heading", { level: 2, name: "Terminados" })).toBeVisible();
    await expect(page.locator('[data-shift-id="t1"]').getByTestId("shift-status")).toHaveText("Pagado");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test("a 1440: la semana cambia con las flechas y elegir un día filtra; Postulaciones y Guardados quedan marcadas", async ({ page }) => {
  await abrir(page, 1440);
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await expect(page.getByText("Semana ·")).toContainText("23 – 29 nov");
  await page.getByRole("button", { name: "Volver a esta semana" }).click();
  await expect(page.getByText("Esta semana ·")).toBeVisible();
  const pestanas = page.locator("[data-pestanas]");
  await pestanas.getByRole("button", { name: /^Postulaciones/ }).click();
  await expect(pestanas.getByRole("button", { name: /^Postulaciones/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No tenés postulaciones activas")).toBeVisible();
  await pestanas.getByRole("button", { name: /^Guardados/ }).click();
  await expect(page.getByText("No tenés turnos guardados")).toBeVisible();
});

test("a 390 sigue con el cielo de hoy, la hoja y las pestañas con raya", async ({ page }) => {
  await abrir(page, 390);
  await expect(page.locator(".estilo-suave > .app-cielo")).toContainText("Mis turnos");
  await expect(page.locator(".hoja")).toHaveCount(1);
  await expect(page.locator('[data-shift-id="hoy"] .app-cielo')).toContainText("Hoy");
  await expect(page.locator(".segmentado-compu")).toHaveCount(0);
});
