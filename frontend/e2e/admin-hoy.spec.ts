import { test, expect, type Page } from "@playwright/test";
import {
  blockExternalHosts,
  injectSession,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";

/**
 * Panel de admin por secciones (2026-10-20): un menú con contadores de
 * pendientes y la portada "Hoy", que dice qué espera una acción.
 */

const ADMIN_SESSION = {
  id: "admin-1",
  email: "admin@oido.test",
  full_name: "Julieta Arrazate",
  role: "admin",
  status: "active",
  is_active: true,
  is_verified: true,
};

const STATS = {
  total_users: 12,
  workers: 7,
  employers: 4,
  admins: 1,
  active: 11,
  suspended: 1,
  verified: 9,
  coverage_sample_size: 5,
  avg_time_to_fill_minutes: 8,
  pct_filled_under_10_min: 80,
  shift_assignment_rate_sample_size: 0,
  shift_assignment_rate_pct: null,
  shift_completion_rate_sample_size: 0,
  shift_completion_rate_pct: null,
  application_acceptance_sample_size: 0,
  application_to_acceptance_rate_pct: null,
  no_show_sample_size: 0,
  no_show_rate_pct: null,
  worker_completion_repeat_sample_size: 0,
  worker_completion_repeat_rate_pct: null,
  employer_return_30d_sample_size: 0,
  employer_return_30d_rate_pct: null,
};

const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function mockAdmin(page: Page, { tickets = 2 }: { tickets?: number } = {}) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(ADMIN_SESSION)));
  await page.route("**/api/v1/admin/stats", (route) => route.fulfill(json(STATS)));
  await page.route("**/api/v1/admin/locations/pending/summary", (route) => route.fulfill(json({ total: 0 })));
  // El contador del menú y de «Hoy» sale del resumen de la cola, no del largo
  // de una página.
  await page.route("**/api/v1/identity/claims/pending/summary", (route) =>
    route.fulfill(json({ total: 3, waiting_application: 1, oldest_submitted_at: null }))
  );
  await page.route("**/api/v1/identity/claims/pending", (route) =>
    route.fulfill(
      json(
        // Forma completa de `PendingClaim`: la cola de Verificación la dibuja
        // (sin `evidences` la pantalla se rompía al llegar los datos).
        ["Ana", "Beto", "Caro"].map((name, i) => ({
          claim_id: `c${i}`,
          user_id: `u${i}`,
          claim_type: "documento_verificado",
          full_name: `${name} Prueba`,
          company_name: null,
          submitted_at: "2026-10-20T12:00:00Z",
          evidences: [],
        }))
      )
    )
  );
  await page.route("**/api/v1/support/tickets?**", (route) =>
    route.fulfill(json(Array.from({ length: tickets }, (_, i) => ({ id: `t${i}` }))))
  );
  await page.route("**/api/v1/admin/leads/summary**", (route) =>
    route.fulfill(
      json({
        counts: { nuevo: 14, contactado: 3, visitado: 0, interesado: 1, alta: 0, descartado: 2 },
        total: 20,
      })
    )
  );
}

test("Hoy (celular): cabecera de una línea, pendientes con número y todas las secciones a la vista", async ({ page }) => {
  await mockAdmin(page);
  await page.route("**/api/v1/admin/today", (r) => r.fulfill(json({ urgent_uncovered: 2, no_shows_today: 0 })));
  await page.goto("/admin");

  // Una sola línea corta: sin el saludo grande.
  await expect(page.getByRole("heading", { name: "Hoy", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hola, Julieta" })).toHaveCount(0);
  const cielo = (await page.locator(".app-cielo.cielo-franja").boundingBox())!;
  expect(cielo.height).toBeLessThan(110);
  // Sin carrusel de píldoras.
  await expect(page.getByRole("navigation", { name: "Secciones del panel" })).toBeHidden();

  // Pendientes: sólo lo que espera una acción, con el número y un toque que lleva a resolverlo.
  await expect(page.getByRole("link", { name: /Urgentes sin cubrir/ })).toContainText("2");
  await expect(page.getByRole("link", { name: /Identidades por verificar/ })).toContainText("3");
  await expect(page.getByRole("link", { name: /Consultas de soporte/ })).toContainText("2");
  await expect(page.getByRole("link", { name: /Comercios sin contactar/ })).toContainText("14");
  // Lo que está en cero, en una línea (no una tarjeta).
  await expect(page.getByRole("link", { name: /Ausencias de hoy/ })).toHaveCount(0);
  await expect(page.getByTestId("hoy-ceros")).toHaveText("Sin ausencias, sin locales por validar.");

  // Todas las secciones a la vista, sin arrastrar: dentro de los 390 px de ancho y de los 844 de alto.
  const grilla = page.getByRole("region", { name: "Secciones del panel" });
  const etiquetas = ["Turnos en vivo", "Personas", "Verificación", "Locales", "Soporte", "Crecimiento", "Métricas", "Herramientas", "Servicios", "Seguridad", "Registro"];
  for (const e of etiquetas) {
    const link = grilla.getByRole("link", { name: new RegExp(`^${e}`) });
    await expect(link).toBeVisible();
    await link.scrollIntoViewIfNeeded();
    const box = (await link.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  // Los contadores van junto a la sección.
  await expect(grilla.getByRole("link", { name: "Verificación 3" })).toBeVisible();
  await expect(grilla.getByRole("link", { name: "Soporte 2" })).toBeVisible();
  await expect(grilla.getByRole("link", { name: "Turnos en vivo 2" })).toBeVisible();
  // Dos columnas.
  const [a, b] = [await grilla.getByRole("link").nth(0).boundingBox(), await grilla.getByRole("link").nth(1).boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);

  await expect(page.getByText("8 min")).toBeVisible();
  await expect(page.getByText("80%")).toBeVisible();

  await page.getByRole("link", { name: /Identidades por verificar/ }).click();
  await expect(page).toHaveURL("/admin/verificacion");
  await expect(page.getByRole("heading", { name: "Verificación" })).toBeVisible();
  // Adentro: la vuelta clara al panel.
  await page.getByRole("link", { name: "Volver al panel" }).click();
  await expect(page).toHaveURL("/admin");
});

test("Hoy (compu) sigue con saludo, menú y tarjetas", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockAdmin(page);
  await page.goto("/admin");

  await expect(page.getByRole("heading", { name: "Hola, Julieta" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Secciones del panel" });
  await expect(nav.getByRole("link", { name: "Hoy" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Verificación 3" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Soporte 2" })).toBeVisible();
  await expect(page.getByText("Identidades por verificar")).toBeVisible();
  await expect(page.getByText("8 min")).toBeVisible();
});

test("sin pendientes, Hoy lo dice en una línea", async ({ page }) => {
  await mockAdmin(page, { tickets: 0 });
  await page.route("**/api/v1/identity/claims/pending/summary", (r) =>
    r.fulfill(json({ total: 0, waiting_application: 0, oldest_submitted_at: null }))
  );
  await page.route("**/api/v1/admin/leads/summary**", (r) => r.fulfill(json({ counts: { nuevo: 0 }, total: 0 })));
  await page.route("**/api/v1/admin/today", (r) => r.fulfill(json({ urgent_uncovered: 0, no_shows_today: 0 })));
  await page.goto("/admin");
  await expect(page.getByTestId("hoy-ceros")).toContainText("Todo al día. Sin urgentes, sin ausencias, identidades al día, sin locales por validar, soporte al día, sin comercios por contactar.");
  await expect(page.getByRole("link", { name: /Consultas de soporte abiertas/ })).toHaveCount(0);
  // Las secciones siguen a la vista, sin contadores.
  await expect(page.getByRole("region", { name: "Secciones del panel" }).getByRole("link", { name: "Soporte", exact: true })).toBeVisible();
});

test("un trabajador no ve el panel", async ({ page }) => {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill(json({ ...ADMIN_SESSION, id: "w1", role: "worker" }))
  );
  await page.goto("/admin/personas");
  await expect(page.getByText("Acceso restringido")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Secciones del panel" })).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  for (const viewport of [
    { name: "celular", width: 390, height: 844 },
    { name: "compu", width: 1280, height: 900 },
  ]) {
    test(`captura de Hoy en ${theme}, ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await setTheme(page, theme);
      await mockAdmin(page);
      await page.goto("/admin");
      await expect(page.getByText("80%")).toBeVisible();
      await page.screenshot({
        path: `test-results/admin-hoy-${theme}-${viewport.name}.png`,
        fullPage: true,
      });
    });
  }
}
