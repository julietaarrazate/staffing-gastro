import { expect, test } from "@playwright/test";

// «Sin conexión»: el service worker (`public/sw.js`) responde con
// `/offline.html` a las navegaciones que fallan por red, y a nada más.
test.describe("Sin conexión", () => {
  test("una navegación sin red muestra la página de Oído con «Reintentar»", async ({ page, context }) => {
    await page.goto("/terminos");
    // El service worker se registra al cargar la app; esperamos a que controle la página.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 10_000 })
      .toBe(true);

    await context.setOffline(true);
    await page.goto("/buscar").catch(() => {});
    await expect(page.getByRole("heading", { name: "Sin conexión" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("sin-conexion.png") });

    // «Reintentar» sin red vuelve a mostrar la misma página.
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("heading", { name: "Sin conexión" })).toBeVisible();

    // Al volver la red, la página recarga sola.
    await context.setOffline(false);
    await expect(page.getByRole("heading", { name: "Sin conexión" })).toBeHidden({ timeout: 15_000 });
  });

  test("el service worker no guarda páginas ni código de la app", async ({ page }) => {
    await page.goto("/terminos");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 10_000 })
      .toBe(true);
    await page.goto("/privacidad");
    const guardado = await page.evaluate(async () => {
      const out: string[] = [];
      for (const k of await caches.keys()) {
        for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
      }
      return out;
    });
    expect(guardado).toEqual(["/offline.html"]);
  });
});
