import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Publicar turno», paso «Puesto» (la opción A, Julieta, 2026-12-27): todos los
 * puestos de a tres con su ícono, se marca uno y «Seguir con…» queda siempre a
 * la vista arriba del menú.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, ancho = 390, alto = 844, tema: "light" | "dark" = "light") {
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill(json({ id: "user-1", email: "c@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true })),
  );
  await page.route("**/api/v1/companies/me/profile", (r) =>
    r.fulfill(json({ id: "c1", user_id: "user-1", name: "Bar La Esquina", address: "Honduras 5200", city: "Palermo", latitude: -34.58, longitude: -58.43 })),
  );
  await page.goto("/shifts/new");
  await expect(grilla(page)).toBeVisible();
}

const grilla = (page: Page) => page.getByRole("group", { name: "Puesto" });
const seguir = (page: Page) => page.getByRole("button", { name: /^Seguir/ });

/** ¿El botón se ve entero, arriba de la barra de abajo? */
const aLaVista = (page: Page) =>
  seguir(page).evaluate((boton) => {
    const c = boton.getBoundingClientRect();
    const encima = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
    const barra = document.querySelector(".barra-app")?.getBoundingClientRect();
    return c.height > 0 && c.top >= 0 && c.bottom <= (barra && barra.height > 0 ? barra.top : innerHeight) && boton.closest("[data-pie]")!.contains(encima);
  });

test("están todos los puestos, de a tres por fila", async ({ page }) => {
  await abrir(page);
  const botones = grilla(page).getByRole("button");
  await expect(botones).toHaveCount(20);
  const arribas = await botones.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(arribas.slice(0, 3).every((y) => y === arribas[0])).toBe(true);
  expect(arribas[3]).toBeGreaterThan(arribas[0]);
});

test("tocar un puesto lo marca sin avanzar, y «Seguir con…» avanza; volver lo conserva", async ({ page }) => {
  await abrir(page);
  await expect(seguir(page)).toBeDisabled();
  const mozo = grilla(page).getByRole("button", { name: "Mozo/a", exact: true });
  await mozo.click();
  await expect(mozo).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Qué necesitás?");
  await grilla(page).getByRole("button", { name: "Runner", exact: true }).click();
  await expect(mozo).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Seguir con Runner" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Cuándo?");
  await page.getByRole("button", { name: "Atrás" }).click();
  await expect(grilla(page).getByRole("button", { name: "Runner", exact: true })).toHaveAttribute("aria-pressed", "true");
});

for (const [ancho, alto] of [[390, 844], [320, 568], [1440, 900]]) {
  test(`a ${ancho} × ${alto} «Seguir» queda a la vista arriba de la barra`, async ({ page }) => {
    await abrir(page, ancho, alto);
    await grilla(page).getByRole("button", { name: "Mozo/a", exact: true }).click();
    for (const y of [0, 100, 100000]) {
      await page.evaluate((arriba) => window.scrollTo(0, arriba), y);
      await expect.poll(() => aLaVista(page), `con la página en ${y}`).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

for (const [tema, gris] of [["light", "rgb(244, 243, 242)"], ["dark", "rgb(43, 43, 43)"]] as const) {
  test(`${tema}: el ícono va en gris claro y en tomate el elegido`, async ({ page }) => {
    await abrir(page, 390, 844, tema);
    const cuadro = (puesto: string) => page.locator(`[data-oficio="${puesto}"]`).first();
    await grilla(page).getByRole("button", { name: "Mozo/a", exact: true }).click();
    await expect(cuadro("mozo")).toHaveCSS("background-color", "rgb(184, 50, 28)");
    await expect(cuadro("runner")).toHaveCSS("background-color", gris);
    await expect(cuadro("runner")).toHaveCSS("background-image", "none");
  });
}
