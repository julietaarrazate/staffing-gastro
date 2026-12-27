import { test, expect, type Locator, type Page } from "@playwright/test";
import { prepararGuardian } from "./guardian-mocks";

/**
 * Soporte, Registro, Herramientas, Seguridad y Problemas en el celular, con el
 * bloque y las tarjetas de papel (Julieta, 2026-12-27): un solo bloque negro,
 * sin desborde, y lo principal de cada pantalla a la vista y al alcance del dedo.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const PANTALLAS: { ruta: string; principal: (p: Page) => Locator }[] = [
  { ruta: "/admin/support", principal: (p) => p.getByRole("link", { name: /No puedo subir mi CV/ }) },
  { ruta: "/admin/registro", principal: (p) => p.getByText("Todavía no hay acciones") },
  { ruta: "/admin/herramientas", principal: (p) => p.getByRole("link", { name: "Ir a Personas" }) },
  { ruta: "/admin/seguridad", principal: (p) => p.getByRole("button", { name: "Generar códigos nuevos" }) },
  { ruta: "/admin/problemas", principal: (p) => p.getByRole("button", { name: "Se trabajó", exact: true }) },
];

async function sinDesborde(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

for (const tema of ["light", "dark"] as const) {
  for (const ancho of [390, 320]) {
    for (const { ruta, principal } of PANTALLAS) {
      test(`${ruta} · ${tema} ${ancho}: un solo bloque, sin desborde y lo principal se toca`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: 844 });
        await prepararGuardian(page, "admin", tema);
        await page.goto(ruta);
        const que = principal(page);
        await expect(que).toBeVisible();
        await expect(page.getByTestId("bloque-admin")).toHaveCount(1);
        await sinDesborde(page);
        if (ruta !== "/admin/registro") {
          await que.click({ trial: true });
          expect((await que.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        if (process.env.CAPTURAS) {
          const nombre = ruta.split("/").pop();
          await page.screenshot({ path: `${process.env.CAPTURAS}/papel-${nombre}_${ancho}_${tema}.png`, fullPage: true });
        }
      });
    }
  }
}

test("soporte: las cifras que no cargaron son «—», nunca cero", async ({ page }) => {
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/support/tickets**", (r) => r.fulfill(json({ detail: "boom" }, 500)));
  await page.goto("/admin/support");
  const bloque = page.getByTestId("bloque-admin");
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(bloque.getByText("—")).toHaveCount(2);
  await expect(bloque.getByText("0", { exact: true })).toHaveCount(0);
});

test("registro con acciones: cuenta las traídas y avisa que hay más", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await prepararGuardian(page, "admin", "light");
  const acciones = Array.from({ length: 50 }, (_, i) => ({
    id: `a${i}`,
    created_at: "2026-12-26T15:00:00Z",
    admin_user_id: "u9",
    admin_name: "Julieta",
    action: "suspender",
    target_type: "usuario",
    target_id: `u${i}`,
    target_name: "María de los Ángeles Fernández de la Vega",
    reason: null,
  }));
  await page.route("**/api/v1/admin/actions**", (r) => r.fulfill(json(acciones)));
  await page.goto("/admin/registro");
  await expect(page.getByTestId("bloque-admin")).toContainText("50+");
  await expect(page.getByRole("button", { name: "Ver más" })).toBeVisible();
  await sinDesborde(page);
});

test("seguridad: el código se pide pegado a la acción elegida", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await prepararGuardian(page, "admin", "dark");
  await page.goto("/admin/seguridad");
  await page.getByRole("button", { name: "Cambiar de celular" }).click();
  await expect(page.getByTestId("bloque-admin").getByLabel("Código actual")).toBeVisible();
  await sinDesborde(page);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/papel-seguridad-codigo.png`, fullPage: true });
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByLabel("Código actual")).toHaveCount(0);
});

test("seguridad sin activar: el alta va debajo del bloque, paso a paso", async ({ page }) => {
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json({ enabled: false, enabled_at: null, recovery_codes_left: 0 })));
  await page.route("**/api/v1/auth/2fa/setup", (r) =>
    r.fulfill(json({ secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", otpauth_uri: "otpauth://totp/Oido:a@b.com?secret=JBSWY3DP" })),
  );
  await page.goto("/admin/seguridad");
  await expect(page.getByTestId("bloque-admin")).toHaveCount(1);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/papel-seguridad-alta.png`, fullPage: true });
  await page.getByRole("button", { name: "Activar la verificación" }).click();
  await expect(page.getByLabel("Código de la app")).toBeVisible();
  await expect(page.getByTestId("bloque-admin")).toHaveCount(1);
  await sinDesborde(page);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/papel-seguridad-qr.png`, fullPage: true });
});

test("problemas: las salidas se tocan desde los renglones y se confirman", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const resueltos: unknown[] = [];
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/admin/shift-problems", (r) => (resueltos.length ? r.fulfill(json([])) : r.fallback()));
  await page.route("**/api/v1/admin/shift-problems/c7/resolve", (r) => {
    resueltos.push(r.request().postDataJSON());
    return r.fulfill({ status: 204 });
  });
  await page.goto("/admin/problemas");
  const salida = page.getByRole("button", { name: "Se trabajó una parte" });
  await salida.click();
  const confirmar = page.getByRole("dialog", { name: "¿Cerrarlo como «Se trabajó una parte»?" });
  await confirmar.getByRole("button", { name: "Volver" }).click();
  await expect(confirmar).toBeHidden();
  await expect(salida).toBeFocused();
  expect(resueltos).toHaveLength(0);
  await salida.click();
  await confirmar.getByRole("button", { name: "Sí, cerrarlo así" }).click();
  await expect(page.getByText("No hay turnos en pausa")).toBeVisible();
  await expect(page.getByTestId("bloque-admin")).toContainText("0");
  expect(resueltos).toEqual([{ resolution: "parcial" }]);
});
