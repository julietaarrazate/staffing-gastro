import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Los botones y los efectos del Panel del comercio (Julieta, 2026-12-27,
 * docs/historial/2026-12-27-panel-botones-claros.md): el botón contesta lo que
 * hizo, el día marcado corre hasta el que se toca y la semana vacía ofrece
 * repetir el último turno. Reloj fijo: jueves 19/11/2026, 18:30 en Argentina.
 */
const SESSION = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const AHORA = new Date("2026-11-19T18:30:00-03:00");

function turno(id: string, status: string, dia: string, extra: Record<string, unknown> = {}) {
  return {
    id, company_id: "c1", position: "mozo", quantity: 1,
    start_at: `${dia}T12:00:00-03:00`, end_at: `${dia}T17:00:00-03:00`,
    pay_amount: "20000", currency: "ARS", tips: true, meal: false, dress_code: null, urgent: false,
    address: null, city: "Palermo, CABA", latitude: null, longitude: null, title: null, description: null,
    status, worker_profile_id: "wp1", worker_name: "Ana Pérez", created_at: "2026-11-01T12:00:00-03:00",
    company_name: "Bar Lavalle", company_logo_url: null, ...extra,
  };
}

async function abrir(page: Page, turnos: () => unknown[]) {
  await page.clock.install({ time: AHORA });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(SESSION)));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos())));
  await page.goto("/shifts");
}

test("el botón contesta: mientras cierra dice «Cerrando…», después «Turno cerrado», y recién ahí ofrece lo que sigue", async ({ page }) => {
  const enCurso = turno("t1", "check_out", "2026-11-19", { check_in_at: "2026-11-19T12:00:00-03:00", check_out_at: "2026-11-19T17:00:00-03:00" });
  let ahora: Record<string, unknown> = enCurso;
  let soltar = () => {};
  const espera = new Promise<void>((listo) => (soltar = listo));
  await abrir(page, () => [ahora]);
  await page.route("**/api/v1/shifts/t1/finish", async (r) => {
    await espera;
    ahora = { ...enCurso, status: "finalizado" };
    await r.fulfill(json(ahora));
  });
  const fila = page.locator('[data-shift-id="t1"]');
  await fila.getByRole("button", { name: "Cerrar turno" }).click();
  await expect(fila.getByText("Cerrando…")).toBeVisible();
  soltar();
  await expect(fila.getByRole("button", { name: "Turno cerrado" })).toBeVisible();
  await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toBeVisible();
  await expect(fila.getByRole("button", { name: "Turno cerrado" })).toHaveCount(0);
});

const correr = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).pseudoElement === "::before").length);

test("el círculo del día corre hasta el que se toca", async ({ page }) => {
  await abrir(page, () => [turno("t1", "confirmado", "2026-11-21")]);
  const sabado = page.getByTestId("panel-cielo").getByRole("button", { name: /sábado 21/ });
  await sabado.click();
  await expect(sabado).toHaveAttribute("aria-pressed", "true");
  expect(await correr(page)).toBe(1);
});

test("con «reducir movimiento» el día cambia sin correr", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(page, () => [turno("t1", "confirmado", "2026-11-21")]);
  const sabado = page.getByTestId("panel-cielo").getByRole("button", { name: /sábado 21/ });
  await sabado.click();
  await expect(sabado).toHaveAttribute("aria-pressed", "true");
  expect(await correr(page)).toBe(0);
});

test("semana sin turnos: «Repetir» abre publicar con los datos del último", async ({ page }) => {
  await abrir(page, () => [turno("viejo", "pagado", "2026-11-05")]);
  const repetir = page.getByTestId("panel-repetir");
  await expect(repetir).toContainText("Mozo/a, como el último");
  await expect(repetir.getByRole("link", { name: "Repetir el último turno: Mozo/a" })).toHaveAttribute("href", "/shifts/new?duplicate=viejo");
});

test("sin ningún turno anterior no se ofrece repetir", async ({ page }) => {
  await abrir(page, () => []);
  await expect(page.getByTestId("panel-cielo")).toBeVisible();
  await expect(page.getByTestId("panel-repetir")).toHaveCount(0);
});
