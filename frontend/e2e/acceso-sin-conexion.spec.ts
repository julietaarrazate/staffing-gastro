import { test, expect } from "@playwright/test";
import { blockExternalHosts, setTheme, skipSplash } from "./mocks";

/**
 * Sin conexión, el ingreso dice que no hay conexión (ADM-09, recorrida
 * 2026-12-20): antes mostraba «No se pudo iniciar sesión», igual que con una
 * clave equivocada, y la persona cambiaba la clave en vano.
 */
test("sin conexión, el ingreso lo dice y no culpa a la clave", async ({ page }) => {
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"no"}' }));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"enabled":false}' }));
  await page.route("**/api/v1/auth/login", (r) => r.abort("internetdisconnected"));
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("a@oido.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("Clave-larga-123");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByText("no hay conexión con el servidor", { exact: false })).toBeVisible();
  // El mensaje solo (el de una clave mala) ya no es el único.
  await expect(page.getByText("No se pudo iniciar sesión", { exact: true })).toHaveCount(0);
});
