import { test, expect } from "@playwright/test";
import { blockExternalHosts, setTheme, skipSplash } from "./mocks";

/** Pulido del acceso (ADM-13, recorrida 2026-12-20, tanda 5). */
async function base(page: import("@playwright/test").Page) {
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"no"}' }));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"enabled":false}' }));
}

test("restablecer: la clave corta se avisa con texto propio, no con el del navegador", async ({ page }) => {
  await base(page);
  await page.goto("/restablecer?token=un-token");
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("corta");
  await page.getByLabel("Confirmá la nueva contraseña").fill("corta");
  await page.getByRole("button", { name: "Restablecer contraseña" }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("La contraseña tiene que tener al menos 8 caracteres.");
});

test("login: un 500 no muestra el detalle crudo del servidor", async ({ page }) => {
  await base(page);
  await page.route("**/api/v1/auth/login", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: '{"detail":"boom"}' })
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("a@oido.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("Clave-larga-123");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByText("No pudimos ingresarte por un problema nuestro", { exact: false })).toBeVisible();
  await expect(page.getByText("boom")).toHaveCount(0);
});

test("en la compu, el título del acceso va en tiza como a 390", async ({ page }) => {
  await base(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/login");
  const tiza = await page.locator(".acceso-pase-titulo").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(tiza).toMatch(/tiza|cursive|Covered/i);
  expect(await page.locator(".acceso-pase-titulo").evaluate((el) => getComputedStyle(el).textTransform)).toBe("uppercase");
});
