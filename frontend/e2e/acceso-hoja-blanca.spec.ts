import { test, expect, type Locator, type Page } from "@playwright/test";
import { prepararGuardian } from "./guardian-mocks";

/**
 * La hoja de las pantallas de acceso, blanca, y las piezas grises con relieve
 * (pedido de Abril, 2026-12-29, ADR-0038): donde se escribe, hundido y con un
 * borde de 3:1; lo que se aprieta contesta al cursor. De noche, la misma lógica.
 */
const BLANCO = "rgb(255, 255, 255)";

type Rgba = [number, number, number, number];
const rgba = (css: string): Rgba => {
  const n = css.match(/[\d.]+/g)!.map(Number);
  return [n[0], n[1], n[2], n[3] ?? 1];
};
/** `arriba`, con su transparencia, sobre un color lleno. */
const sobre = (arriba: Rgba, abajo: Rgba): Rgba => [
  ...([0, 1, 2].map((i) => arriba[i] * arriba[3] + abajo[i] * (1 - arriba[3])) as [number, number, number]),
  1,
];
const luz = (c: Rgba) => {
  const [r, g, b] = c.slice(0, 3).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: Rgba, b: Rgba) => {
  const [mayor, menor] = [luz(a), luz(b)].sort((x, y) => y - x);
  return (mayor + 0.05) / (menor + 0.05);
};

const estilo = (el: Locator) =>
  el.evaluate((e) => {
    const s = getComputedStyle(e);
    return { fondo: s.backgroundColor, sombra: s.boxShadow };
  });
const hojaDe = (page: Page) => page.locator(".acceso-pase .acceso-hoja");

/** El borde de 1 px del campo (la primera sombra hacia adentro) contra la hoja y contra su relleno. */
async function bordeDelCampo(page: Page, campo: Locator) {
  const hoja = rgba((await estilo(hojaDe(page))).fondo);
  const { fondo, sombra } = await estilo(campo);
  const borde = sombra.match(/(rgba?\([^)]*\)) 0px 0px 0px 1px inset/);
  expect(borde, `el campo no tiene borde de 1 px: ${sombra}`).not.toBeNull();
  // La sombra hacia adentro se pinta sobre el relleno del campo: ese es el color
  // del borde, y tiene que verse contra lo de afuera y contra lo de adentro.
  const relleno = rgba(fondo);
  const pintado = sobre(rgba(borde![1]), relleno);
  expect(contraste(pintado, hoja), "borde contra la hoja").toBeGreaterThanOrEqual(3);
  expect(contraste(pintado, relleno), "borde contra su relleno").toBeGreaterThanOrEqual(3);
  await pintadoYDistinto(page, campo);
}

/** Un relleno de verdad (opaco) y de otro color que la hoja. */
async function pintadoYDistinto(page: Page, pieza: Locator) {
  const { fondo } = await estilo(pieza);
  expect(rgba(fondo)[3], `relleno transparente: ${fondo}`).toBe(1);
  expect(fondo).not.toBe((await estilo(hojaDe(page))).fondo);
}

async function abrir(page: Page, theme: "light" | "dark", ruta: string) {
  await prepararGuardian(page, "publico", theme);
  await page.goto(ruta);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(hojaDe(page)).toBeVisible();
}

for (const ancho of [390, 1440]) {
  test.describe(`a ${ancho}`, () => {
    test.use({ viewport: { width: ancho, height: 844 } });

    test("claro: /register va en hoja blanca, con las teclas y los campos grises", async ({ page }) => {
      await abrir(page, "light", "/register");
      await expect(hojaDe(page)).toHaveCSS("background-color", BLANCO);
      if (ancho >= 1024) await expect(page.locator("main")).toHaveCSS("background-color", BLANCO);
      const tecla = page.getByRole("button", { name: "Necesito personal" });
      await pintadoYDistinto(page, tecla);
      if (ancho >= 1024) {
        const antes = await estilo(tecla);
        await tecla.hover();
        await expect.poll(() => estilo(tecla)).not.toEqual(antes);
        await page.mouse.move(0, 0);
        await expect.poll(() => estilo(tecla)).toEqual(antes);
      }
      await tecla.click();
      // La elegida sigue negra, con o sin el cursor encima.
      await expect(tecla).toHaveCSS("background-image", /rgb\(10, 10, 10\)/);
      await page.mouse.move(0, 0);
      await bordeDelCampo(page, page.getByLabel("Nombre completo"));
      // El botón apagado no lleva borde: no se confunde con un campo.
      await expect(page.getByRole("button", { name: "Crear cuenta" })).toHaveCSS("box-shadow", "none");
    });

    test("claro: /login va en hoja blanca y los campos tienen borde", async ({ page }) => {
      await abrir(page, "light", "/login");
      await expect(hojaDe(page)).toHaveCSS("background-color", BLANCO);
      await bordeDelCampo(page, page.getByLabel("Email", { exact: true }));
      await bordeDelCampo(page, page.getByLabel("Contraseña", { exact: true }));
    });

    test("oscuro: la tecla y el campo se distinguen de la hoja", async ({ page }) => {
      await abrir(page, "dark", "/register");
      const tecla = page.getByRole("button", { name: "Necesito personal" });
      await pintadoYDistinto(page, tecla);
      if (ancho >= 1024) {
        const antes = await estilo(tecla);
        await tecla.hover();
        await expect.poll(() => estilo(tecla)).not.toEqual(antes);
      }
      await page.getByRole("button", { name: "Quiero trabajar" }).click();
      await bordeDelCampo(page, page.getByLabel("Nombre completo"));
    });

    for (const theme of ["light", "dark"] as const) {
      test(`${theme}: «Explorar sin cuenta» va en una caja con línea y sus botones, grises con relieve`, async ({ page }) => {
        await prepararGuardian(page, "publico", theme);
        await page.route("**/api/v1/auth/guest", (r) =>
          r.fulfill({ contentType: "application/json", body: JSON.stringify({ enabled: true }) }),
        );
        await page.goto("/login");
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const boton = page.getByRole("button", { name: "Soy comercio" });
        await expect(boton).toBeVisible();

        const caja = page.locator(".acceso-pase .caja-suave");
        await expect(caja).toHaveCSS("background-color", (await estilo(hojaDe(page))).fondo);
        const linea = theme === "light" ? "rgb(228, 225, 223)" : "rgba(255, 255, 255, 0.14)";
        await expect(caja).toHaveCSS("box-shadow", `${linea} 0px 0px 0px 1px inset`);

        await pintadoYDistinto(page, boton);
        const antes = await estilo(boton);
        expect(antes.sombra, "el botón no tiene relieve").toMatch(/inset/);
        if (ancho >= 1024) {
          await boton.hover();
          await expect.poll(() => estilo(boton)).not.toEqual(antes);
        }
      });
    }
  });
}
