import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Registro» del panel (revisión previa a la beta, tanda 9): qué hizo cada
 * admin, sobre quién y cuándo, con el motivo donde se pide.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const ADMIN = { id: "admin-1", email: "admin@oido.test", full_name: "Ana Admin", role: "admin", status: "active", is_active: true, is_verified: true };
const haceMin = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const fila = (id: string, action: string, extra: Record<string, unknown> = {}) => ({
  id,
  created_at: haceMin(5),
  admin_user_id: "admin-1",
  admin_name: "Ana Admin",
  action,
  target_type: "usuario",
  target_id: "u-1",
  target_name: "Pedro Persona",
  reason: null,
  ...extra,
});
const ACCIONES = [
  fila("a1", "corregir_nombre", { reason: "Lo pidió con el documento a la vista" }),
  fila("a2", "suspender"),
  fila("a3", "ver_como", { target_name: null }),
  fila("a4", "cerrar_turno", { target_type: "turno", target_id: "s-1", target_name: null }),
];

async function panel(page: Page, acciones: unknown[]) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(ADMIN)));
  await page.route("**/api/v1/identity/claims/pending/summary**", (r) => r.fulfill(json({ total: 0, oldest_submitted_at: null, waiting_application: 0 })));
  await page.route("**/api/v1/admin/today**", (r) => r.fulfill(json({})));
  await page.route("**/api/v1/support/tickets**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/actions**", (r) => r.fulfill(json(acciones)));
}

for (const tema of ["light", "dark"] as const) {
  test(`el registro dice quién hizo qué y sobre quién (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await panel(page, ACCIONES);
    await page.goto("/admin/registro");
    await expect(page.getByRole("heading", { name: "Registro" })).toBeVisible();

    const filas = page.getByRole("listitem").filter({ hasText: "Ana Admin" });
    await expect(filas).toHaveCount(4);
    await expect(filas.nth(0)).toContainText("Ana Admin corrigió el nombre de Pedro Persona");
    await expect(filas.nth(0)).toContainText("Motivo: Lo pidió con el documento a la vista");
    await expect(filas.nth(1)).toContainText("Ana Admin suspendió a Pedro Persona");
    await expect(filas.nth(1).getByRole("link", { name: "Pedro Persona" })).toHaveAttribute("href", "/admin/personas/u-1");
    // La cuenta se dio de baja: la fila queda, sin el nombre.
    await expect(filas.nth(2)).toContainText("entró a ver la app como una cuenta que ya no existe");
    await expect(filas.nth(3)).toContainText("Ana Admin cerró un turno");
    await expect(page.getByRole("button", { name: "Ver más" })).toHaveCount(0);

    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(ancho).toBeLessThanOrEqual(0);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/admin-registro_390_${tema}.png` });
  });
}

test("sin acciones todavía, lo dice", async ({ page }) => {
  await panel(page, []);
  await page.goto("/admin/registro");
  await expect(page.getByText("Todavía no hay acciones")).toBeVisible();
});

test("en la compu el registro va en una tarjeta y figura en el menú", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await panel(page, ACCIONES);
  await page.goto("/admin/registro");
  await expect(page.getByRole("navigation", { name: "Secciones del panel" }).getByRole("link", { name: "Registro" })).toBeVisible();
  await expect(page.getByText("Ana Admin suspendió a Pedro Persona")).toBeVisible();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/admin-registro_1280_light.png` });
});
