import { test, expect, type Page } from "@playwright/test";
import {
  blockExternalHosts,
  injectSession,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";

/**
 * Cuentas de prueba (ADR-0049, pedido de Julieta 2026-12-20): la admin marca
 * o desmarca una cuenta desde la ficha, con un filtro «De prueba» en
 * Personas, y sólo en una cuenta de prueba puede dar por verificada la
 * identidad sin documentos.
 */

const ADMIN_SESSION = {
  id: "admin-1",
  email: "julietaarrazate@gmail.com",
  full_name: "Julieta Arrazate",
  role: "admin",
  status: "active",
  is_active: true,
  is_verified: true,
};

const PRUEBA = {
  id: "u-prueba",
  email: "julieta.prueba@mail.com",
  full_name: "Julieta Prueba",
  role: "worker",
  status: "active",
  is_verified: true,
  is_test_account: true,
  created_at: "2026-11-01T12:00:00Z",
  photo_url: null,
};

const REAL = {
  ...PRUEBA,
  id: "u-real",
  email: "ana.mozo@mail.com",
  full_name: "Ana Mozo",
  is_test_account: false,
};

const WORKER = {
  city: "Palermo",
  skills: ["mozo"],
  years_experience: 3,
  is_available: true,
  rating: null,
  events_completed: 0,
  punctuality_rate: null,
  punctuality_samples: 0,
  cancellations: 0,
  no_shows: 0,
  level: "bronce",
};

const detalle = (user: typeof PRUEBA) => ({
  user,
  worker: WORKER,
  company: null,
  recent_shifts: [],
  tickets: [],
  identity_status: "no_presentada",
});

const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(body),
});

type Pedido = { method: string; path: string; body: string | null };

async function setup(page: Page, queries: string[] = [], pedidos: Pedido[] = []) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(ADMIN_SESSION)));
  await page.route("**/api/v1/identity/claims/pending", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/support/tickets?**", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/admin/leads/summary**", (route) =>
    route.fulfill(json({ counts: { nuevo: 0 }, total: 0 }))
  );
  await page.route(/\/api\/v1\/admin\/users\?/, (route) => {
    const url = new URL(route.request().url());
    queries.push(url.search);
    const soloPrueba = url.searchParams.get("test_account") === "true";
    return route.fulfill(json(soloPrueba ? [PRUEBA] : [REAL, PRUEBA]));
  });
  for (const user of [PRUEBA, REAL]) {
    await page.route(`**/api/v1/admin/users/${user.id}`, (route) =>
      route.fulfill(json(detalle(user)))
    );
    await page.route(`**/api/v1/admin/users/${user.id}/*`, (route) => {
      const req = route.request();
      // Leer sus reseñas no es una acción: no cambia nada.
      const path = new URL(req.url()).pathname;
      if (req.method() === "GET" && path.endsWith("/reviews")) return route.fulfill(json([]));
      pedidos.push({ method: req.method(), path, body: req.postData() });
      if (req.url().endsWith("/verify-test-identity")) return route.fulfill({ status: 204 });
      return route.fulfill(json({ ...user, is_test_account: !user.is_test_account }));
    });
  }
}

test.describe("Admin: cuentas de prueba (ADR-0049)", () => {
  test("el filtro «De prueba» pide sólo las cuentas de prueba y las marca en la lista", async ({
    page,
  }) => {
    const queries: string[] = [];
    await setup(page, queries);
    await page.goto("/admin/personas");
    await expect(page.getByText("Ana Mozo")).toBeVisible();

    await page.getByRole("button", { name: "De prueba", exact: true }).click();
    await expect(page.getByText("Ana Mozo")).toHaveCount(0);
    await expect(page.getByText("Julieta Prueba")).toBeVisible();
    expect(queries.some((q) => q.includes("test_account=true"))).toBe(true);
    // La fila lleva la marca.
    await expect(page.locator("li", { hasText: "Julieta Prueba" }).getByText("De prueba")).toBeVisible();
  });

  test("en una cuenta real: marcarla pide confirmación y no ofrece verificar sin documentos", async ({
    page,
  }) => {
    const pedidos: Pedido[] = [];
    await setup(page, [], pedidos);
    await page.goto("/admin/personas/u-real");
    const bloque = page.getByTestId("cuenta-de-prueba");
    await expect(bloque).toBeVisible();
    await expect(
      bloque.getByRole("button", { name: "Marcar identidad verificada" })
    ).toHaveCount(0);

    await bloque.getByRole("button", { name: "Marcar como cuenta de prueba" }).click();
    const dialogo = page.getByRole("dialog");
    await expect(dialogo).toContainText("¿Marcar a Ana Mozo como cuenta de prueba?");
    await dialogo.getByRole("button", { name: "Sí, es de prueba" }).click();
    await expect.poll(() => pedidos.length).toBe(1);
    expect(pedidos[0]).toEqual({
      method: "PUT",
      path: "/api/v1/admin/users/u-real/test-account",
      body: JSON.stringify({ is_test_account: true }),
    });
  });

  test("en una cuenta de prueba: la marca, sacarla y la identidad verificada sin documentos", async ({
    page,
  }) => {
    const pedidos: Pedido[] = [];
    await setup(page, [], pedidos);
    await page.goto("/admin/personas/u-prueba");
    await expect(page.getByText("Cuenta de prueba", { exact: true }).first()).toBeVisible();
    const bloque = page.getByTestId("cuenta-de-prueba");

    await bloque.getByRole("button", { name: "Marcar identidad verificada" }).click();
    await expect.poll(() => pedidos.length).toBe(1);
    expect(pedidos[0]).toMatchObject({
      method: "POST",
      path: "/api/v1/admin/users/u-prueba/verify-test-identity",
    });

    await bloque.getByRole("button", { name: "Sacar la marca de prueba" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, sacar la marca" }).click();
    await expect.poll(() => pedidos.length).toBe(2);
    expect(pedidos[1]).toEqual({
      method: "PUT",
      path: "/api/v1/admin/users/u-prueba/test-account",
      body: JSON.stringify({ is_test_account: false }),
    });
  });

  for (const theme of ["light", "dark"] as const) {
    for (const ancho of [390, 1280]) {
      test(`captura de la ficha de prueba · ${theme} · ${ancho}`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: 900 });
        await setTheme(page, theme);
        await setup(page);
        await page.goto("/admin/personas/u-prueba");
        const bloque = page.getByTestId("cuenta-de-prueba");
        await expect(bloque).toBeVisible();
        await bloque.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: test.info().outputPath(`ficha-prueba-${theme}-${ancho}.png`),
          fullPage: true,
        });
        await page.goto("/admin/personas");
        await page.getByRole("button", { name: "De prueba", exact: true }).click();
        await expect(page.getByText("Julieta Prueba")).toBeVisible();
        await page.screenshot({
          path: test.info().outputPath(`personas-de-prueba-${theme}-${ancho}.png`),
          fullPage: true,
        });
      });
    }
  }
});
