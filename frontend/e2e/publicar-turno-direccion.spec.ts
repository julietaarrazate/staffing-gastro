import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, enDias, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { LOCAL, hastaPublicarTurno, hoja, mockLocales } from "./turno-pasos";

/**
 * Decisión de Julieta (2026-11-27): el turno publicado en el local guarda la
 * dirección exacta del local (`address`), para que quien trabaja la vea en el
 * detalle con «Cómo llegar». Desde el ADR-0063 el lugar de un turno es siempre
 * un local del comercio: ya no se elige «otra zona a mano».
 */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

async function prepararSesion(page: Page) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill(json({ id: "user-1", email: "comercio@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true })),
  );
}

async function publicar(page: Page, otroLocal: boolean) {
  await prepararSesion(page);
  let cuerpo: Record<string, unknown> | null = null;
  await page.route("**/api/v1/shifts", (r) => {
    if (r.request().method() !== "POST") return r.continue();
    cuerpo = r.request().postDataJSON();
    return r.fulfill(json({ id: "s-1" }, 201));
  });
  await page.route("**/api/v1/shifts/s-1/publish", (r) => r.fulfill(json({})));
  await mockLocales(page, {
    locales: [LOCAL, { ...LOCAL, id: "local-2", name: "Chacarita", address: "Av. Corrientes 6271", latitude: -34.59, is_main: false }],
  });
  await page.goto("/shifts/new");
  if (otroLocal) {
    await page.locator("#turno-lugar button").click();
    const caja = hoja(page, "¿En cuál local?");
    await caja.getByRole("radio", { name: /Chacarita/ }).check();
    await caja.getByRole("button", { name: "Listo" }).click();
  }
  await hastaPublicarTurno(page, { inicio: enDias(3, "20:00"), fin: enDias(3, "23:00") });
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  return cuerpo as unknown as Record<string, unknown>;
}

test("publicado en el local: el pedido lleva el local y su dirección exacta", async ({ page }) => {
  const cuerpo = await publicar(page, false);
  expect(cuerpo.location_id).toBe("local-1");
  expect(cuerpo.address).toBe("Thames 1810");
  expect(cuerpo.latitude).toBe(LOCAL.latitude);
});

test("publicado en otro de sus locales: lleva la dirección de ése, no la del principal", async ({ page }) => {
  const cuerpo = await publicar(page, true);
  expect(cuerpo.location_id).toBe("local-2");
  expect(cuerpo.address).toBe("Av. Corrientes 6271");
  expect(cuerpo.latitude).toBe(-34.59);
});
