import { test, expect } from "@playwright/test";
import { blockExternalHosts, pasarApertura, skipSplash } from "./mocks";

/**
 * Accesibilidad y entrada (revisión previa a la beta, tanda 10): cada pantalla
 * tiene su título de pestaña, el menú del celular de la landing no deja
 * escapar el foco y la foto del acceso se pide desde el HTML.
 */

const TITULOS: Record<string, string> = {
  "/feed": "Inicio — Oído",
  "/buscar": "Buscar — Oído",
  "/my-shifts": "Mis turnos — Oído",
  "/profile": "Perfil — Oído",
  "/shifts": "Panel — Oído",
  "/shifts/new": "Publicar turno — Oído",
  "/chats": "Chats — Oído",
  "/admin": "Panel de admin — Oído",
  "/recuperar": "Recuperar contraseña — Oído",
  "/bienvenida": "Te damos la bienvenida — Oído",
};

test("cada pantalla trae su título de pestaña desde el servidor", async ({ request }) => {
  for (const [ruta, titulo] of Object.entries(TITULOS)) {
    const html = await (await request.get(ruta)).text();
    expect(html, ruta).toContain(`<title>${titulo}</title>`);
  }
});

for (const ruta of ["/login", "/register"]) {
  test(`${ruta} pide la foto de arriba desde el HTML, sólo en el celular`, async ({ request }) => {
    const html = await (await request.get(ruta)).text();
    const precarga = html.match(/<link[^>]+acceso-comandas\.webp[^>]*>/)?.[0] ?? "";
    expect(precarga).toContain('rel="preload"');
    expect(precarga).toContain('media="(max-width: 1023px)"');
    expect((await request.get("/landing/pase/acceso-comandas.webp")).ok()).toBe(true);
  });
}

test("el menú del celular de la landing no deja escapar el foco", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await blockExternalHosts(page);
  await skipSplash(page);
  await page.goto("/");
  await pasarApertura(page);
  await page.getByRole("button", { name: "Abrir menú" }).click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  await expect(menu).toBeVisible();
  // Una vuelta y media de Tab: el foco siempre queda en el menú o en su botón.
  for (let i = 0; i < 14; i += 1) {
    await page.keyboard.press("Tab");
    const adentro = await page.evaluate(() => {
      const el = document.activeElement;
      return !!el && (!!el.closest("#pase-menu") || el.getAttribute("aria-label") === "Cerrar menú");
    });
    expect(adentro, `Tab ${i + 1}`).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(
    await page.evaluate(() => {
      const el = document.activeElement;
      return !!el && (!!el.closest("#pase-menu") || el.getAttribute("aria-label") === "Cerrar menú");
    })
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Abrir menú" })).toBeFocused();
});

test("la letra de tiza del título de la landing se precarga", async ({ page }) => {
  await blockExternalHosts(page);
  await skipSplash(page);
  await page.goto("/");
  const { tiza, precargadas } = await page.evaluate(() => {
    const tiza: string[] = [];
    for (const hoja of Array.from(document.styleSheets)) {
      let reglas: CSSRule[] = [];
      try {
        reglas = Array.from(hoja.cssRules);
      } catch {
        continue;
      }
      for (const regla of reglas) {
        if (!(regla instanceof CSSFontFaceRule)) continue;
        if (!/Covered/i.test(regla.style.getPropertyValue("font-family"))) continue;
        const url = /url\(["']?([^"')]+)/.exec(regla.style.getPropertyValue("src"))?.[1];
        if (url) tiza.push(url.split("/").pop()!);
      }
    }
    const precargadas = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]')).map(
      (l) => l.href.split("/").pop()!
    );
    return { tiza, precargadas };
  });
  expect(tiza.length).toBeGreaterThan(0);
  expect(tiza.some((url) => precargadas.includes(url))).toBe(true);
});
