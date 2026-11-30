import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * El header de escritorio entra en UNA línea desde 768px (tablet vertical),
 * también para un comercio con nombre largo (auditoría visual 2026-09-24).
 *
 * Antes el botón decía "Salir (<nombre completo>)": con "Parrilla y
 * Vermutería Don Julián" los links pasaban a dos líneas hasta los ~1000px y
 * el header crecía de 61 a 77px. Lo que se fija acá es que ningún link ni el
 * botón de salir se parta, medido en el header real.
 */
test("el header del comercio no se parte en tablet con un nombre largo", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve las rutas al revés (gana la última).
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "u-e",
        email: "e@oido.test",
        full_name: "Parrilla y Vermutería Don Julián",
        role: "employer",
        status: "activo",
        is_active: true,
        is_verified: true,
      }),
    })
  );

  await page.goto("/shifts");
  const salir = page.getByRole("button", { name: /^Salir/ });
  await expect(salir).toBeVisible();

  const partidos = await page.evaluate(() => {
    // Toda la barra: desde el 2026-11-30 (ADR-0032) la campanita, «Publicar
    // turno» y «Salir» van fuera de la nav, en la misma franja.
    const barra = document.querySelector("header")!;
    return [...barra.querySelectorAll("a, button")]
      .filter((el) => el.getBoundingClientRect().width > 0 && (el as HTMLElement).innerText.trim())
      .filter((el) => {
        const lh = parseFloat(getComputedStyle(el).lineHeight);
        return el.getBoundingClientRect().height > lh * 1.5 + 16;
      })
      .map((el) => (el as HTMLElement).innerText);
  });
  expect(partidos).toEqual([]);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // Y nada se sale de la barra por la derecha (los links no se achican).
  const fuera = await page.evaluate(() =>
    [...document.querySelectorAll("header a, header button")]
      .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > window.innerWidth - 24 + 1)
      .map((el) => (el as HTMLElement).innerText || el.getAttribute("aria-label"))
  );
  expect(fuera).toEqual([]);
  // Ni se montan: la nav no desborda sobre la campanita, «Publicar turno» y «Salir».
  const desborde = await page.evaluate(() => {
    const nav = document.querySelector('header nav[aria-label="Principal"]') as HTMLElement;
    return nav.scrollWidth - nav.clientWidth;
  });
  expect(desborde).toBeLessThanOrEqual(0);
  const cajas = await page.evaluate(() =>
    [...document.querySelectorAll("header nav a, header > div > a, header > div > button, header > div > div")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => [r.left, r.right] as const)
      .sort((a, b) => a[0] - b[0])
  );
  for (let i = 1; i < cajas.length; i++) expect(cajas[i][0]).toBeGreaterThanOrEqual(cajas[i - 1][1] - 0.5);
});
