import { test, expect, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Un turno de la semana pasada que ya terminó y todavía pide algo (cerrarlo,
 * pagarlo) se ve en la semana que se abre, en el día de hoy
 * (docs/historial/2026-12-14-pendientes-de-la-revision.md). Antes había que ir
 * a «Semana anterior»: el caso típico era el turno del domingo a la noche
 * visto el lunes. Reloj fijo: lunes 23/11/2026, 10:00 en Argentina (la semana
 * del 23 al 29); el turno fue el domingo 22 de 21:00 a 23:30.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const LUNES = new Date("2026-11-23T10:00:00-03:00");
const a = (dia: string, hora = "21:00") => `${dia}T${hora}:00-03:00`;
const ids = async (page: Page) =>
  (await page.locator("[data-shift-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-shift-id")))).sort();

async function preparar(page: Page) {
  await page.clock.setFixedTime(LUNES);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
}

test("Mis turnos: el del domingo que falta cobrar está el lunes, sin ir a la semana anterior", async ({ page }) => {
  const turno = (o: Record<string, unknown>) =>
    deContrato("turnos_asignados_trabajador", [{ company_name: "Bar Lavalle", position: "mozo", ...o }])[0];
  const domingo = { start_at: a("2026-11-22"), end_at: a("2026-11-22", "23:30") };
  await preparar(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, "auth_me_worker"));
  await page.route("**/api/v1/shifts/mine**", (r) =>
    r.fulfill(
      json([
        turno({ id: "falta-cobrar", status: "finalizado", paid_at: null, ...domingo }),
        // Ya resuelto: sigue en su semana.
        turno({ id: "cobrado", status: "pagado", paid_at: a("2026-11-22", "23:45"), ...domingo }),
        turno({ id: "cancelado", status: "cancelado", paid_at: null, ...domingo }),
        turno({ id: "jueves", status: "confirmado", paid_at: null, start_at: a("2026-11-26"), end_at: a("2026-11-26", "23:30") }),
      ])
    )
  );
  await page.goto("/my-shifts");
  await expect(page.getByTestId("semana-tira")).toBeVisible();
  await expect(page.getByText("Esta semana · 23 – 29 nov")).toBeVisible();
  await expect.poll(() => ids(page)).toEqual(["falta-cobrar", "jueves"]);
  // Hoy lleva su puntito, y al elegirlo queda sólo el pendiente.
  await page.getByRole("button", { name: /^lunes 23, hoy, 1 turno/ }).click();
  await expect.poll(() => ids(page)).toEqual(["falta-cobrar"]);
  // Los resueltos siguen en la semana anterior.
  await page.getByRole("button", { name: /^Semana anterior/ }).click();
  await expect.poll(() => ids(page)).toEqual(["cancelado", "cobrado"]);
});

test("Panel del comercio: el turno del domingo que falta pagar está el lunes", async ({ page }) => {
  const SESSION = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
  const turno = (id: string, status: string, dia: string, extra: Record<string, unknown> = {}) => ({
    id,
    company_id: "c1",
    position: "mozo",
    quantity: 1,
    start_at: a(dia),
    end_at: a(dia, "23:30"),
    pay_amount: "20000",
    currency: "ARS",
    tips: true,
    meal: false,
    dress_code: null,
    urgent: false,
    address: null,
    city: "Palermo, CABA",
    latitude: null,
    longitude: null,
    title: null,
    description: null,
    status,
    worker_profile_id: status === "cancelado" ? null : "wp1",
    worker_name: "Camila Rojas",
    paid_at: null,
    created_at: "2026-11-01T12:00:00-03:00",
    company_name: "Bar Lavalle",
    company_logo_url: null,
    ...extra,
  });
  await preparar(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(SESSION)));
  await page.route("**/api/v1/shifts/me", (r) =>
    r.fulfill(
      json([
        turno("falta-pagar", "finalizado", "2026-11-22"),
        turno("falta-cerrar", "check_out", "2026-11-21"),
        turno("pagado-antes", "pagado", "2026-11-20", { paid_at: a("2026-11-21", "10:00") }),
        turno("pagado-hoy", "pagado", "2026-11-19", { paid_at: a("2026-11-23", "09:00") }),
        turno("viernes", "confirmado", "2026-11-27"),
      ])
    )
  );
  await page.goto("/shifts");
  await expect(page.getByTestId("panel-cielo")).toBeVisible();
  await expect(page.getByTestId("semana-tira")).toBeVisible();
  // Lo pendiente y lo pagado hoy, a la vista; lo pagado antes, en su semana.
  await expect.poll(() => ids(page)).toEqual(["falta-cerrar", "falta-pagar", "pagado-hoy", "viernes"]);
  await page.getByRole("button", { name: /^Semana anterior/ }).click();
  await expect.poll(() => ids(page)).toEqual(["pagado-antes"]);
});
