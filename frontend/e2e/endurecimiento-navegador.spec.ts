import { test, expect } from "@playwright/test";
import { blockExternalHosts, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Endurecimiento previo a la beta (navegador): el token de los enlaces del
 * mail sale de la barra de direcciones, y /admin lleva `noindex` desde el HTML
 * del servidor. API mockeada.
 */

test("restablecer: el token sale de la URL y recargar pide un enlace nuevo", async ({ page }) => {
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await skipSplash(page);
  let cuerpo = null as { token?: string } | null;
  await page.route("**/api/v1/auth/reset-password", (route) => {
    cuerpo = route.request().postDataJSON();
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.goto("/restablecer?token=un-token-secreto");
  await expect(page.getByLabel("Nueva contraseña", { exact: true })).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe("");

  await page.getByLabel("Nueva contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByLabel("Confirmá la nueva contraseña").fill("unaClaveLarga1");
  await page.getByRole("button", { name: "Restablecer contraseña" }).click();
  await expect.poll(() => cuerpo?.token).toBe("un-token-secreto");

  await page.goto("/restablecer");
  await expect(page.getByText("Pedí uno nuevo")).toBeVisible();
});

test("verificar email: usa el token y lo saca de la URL", async ({ page }) => {
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await skipSplash(page);
  let cuerpo = null as { token?: string } | null;
  await page.route("**/api/v1/auth/verify-email", (route) => {
    cuerpo = route.request().postDataJSON();
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.goto("/verificar-email?token=otro-token-secreto");
  await expect(page.getByText("Listo, tu email quedó confirmado.")).toBeVisible();
  expect(cuerpo?.token).toBe("otro-token-secreto");
  expect(new URL(page.url()).search).toBe("");
});

test("/admin no se indexa: noindex en el HTML del servidor", async ({ request }) => {
  const html = await (await request.get("/admin")).text();
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /admin");
});
