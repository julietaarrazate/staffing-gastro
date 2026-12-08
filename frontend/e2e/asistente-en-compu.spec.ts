import { test, expect } from "@playwright/test";
import { opcionesDeContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

// ADR-0032 (2026-11-30): en la compu el Asistente es una conversación de 640 px
// que arranca en el borde de la grilla (48 px a 1440), con el campo de escribir
// en esa misma columna. El celular no cambia.
test("/assistant a 1440 px: la conversación mide 640 px alineada a la grilla, con el campo en su columna", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) =>
    r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: "[]" }) : r.continue(),
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(opcionesDeContrato("auth_me_employer")));
  await page.goto("/assistant");
  const titulo = page.getByRole("heading", { level: 1, name: "Asistente" });
  await expect(titulo).toBeVisible();
  const campo = (await page.locator("textarea").boundingBox())!;
  // ADR-0033 (2026-12-08): la conversación ya no es una columna de 640 px sino la
  // tarjeta de 8 columnas (con «Qué podés pedirle» al lado); el campo de escribir
  // queda dentro de ella, no a 640 px. Las medidas finas las toma `compu-tarjetas-uso.spec.ts`.
  const tarjeta = (await page.locator(".asistente-tarjeta-compu").boundingBox())!;
  expect(campo.width).toBeGreaterThanOrEqual(640);
  expect(campo.x).toBeGreaterThanOrEqual(tarjeta.x);
  expect(campo.x + campo.width).toBeLessThanOrEqual(tarjeta.x + tarjeta.width);
  const cerrar = (await page.getByRole("button", { name: "Cerrar" }).boundingBox())!;
  expect(Math.abs(cerrar.x - 48)).toBeLessThanOrEqual(1);
  expect(Math.abs(tarjeta.x - 48)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
