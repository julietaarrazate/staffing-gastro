import { test, expect } from "@playwright/test";
import { blockExternalHosts, setTheme, skipSplash } from "./mocks";

/** Pulido del acceso (ADM-13, recorrida 2026-12-20, tanda 5). */
async function base(page: import("@playwright/test").Page) {
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"no"}' }));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"enabled":false}' }));
}

test("restablecer: la clave corta se avisa con texto propio, no con el del navegador", async ({ page }) => {
  await base(page);
  await page.goto("/restablecer?token=un-token");
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("corta");
  await page.getByLabel("Confirmá la nueva contraseña").fill("corta");
  await page.getByRole("button", { name: "Restablecer contraseña" }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("La contraseña tiene que tener al menos 8 caracteres.");
});

for (const tema of ["light", "dark"] as const) {
  test(`restablecer: con el enlace vencido lo dice y ofrece pedir otro, sin volver a escribir la clave (${tema})`, async ({ page }) => {
    await base(page);
    await setTheme(page, tema);
    await page.route("**/api/v1/auth/reset-password", (r) =>
      r.fulfill({ status: 400, contentType: "application/json", body: '{"detail":"Enlace inválido o vencido"}' })
    );
    await page.goto("/restablecer?token=vencido");
    await page.getByLabel("Nueva contraseña", { exact: true }).fill("unaClaveLarga1");
    await page.getByLabel("Confirmá la nueva contraseña").fill("unaClaveLarga1");
    await page.getByRole("button", { name: "Restablecer contraseña" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ese enlace ya no sirve");
    await expect(page.locator("p[role=alert]")).toHaveText(
      "Venció, ya se usó o llegó incompleto. Pedí otro y te mandamos uno nuevo. Si lo habías copiado a mano, probá antes tocándolo desde el mail.",
    );
    // El formulario se va: con este enlace, escribir la clave otra vez no sirve.
    await expect(page.getByLabel("Nueva contraseña", { exact: true })).toHaveCount(0);
    if (process.env.CAPTURAS_X3) await page.screenshot({ path: `${process.env.CAPTURAS_X3}/vencido-${tema}.png` });
    await page.getByRole("button", { name: "Pedir otro enlace" }).click();
    await expect(page).toHaveURL(/\/recuperar$/);
  });
}

test("restablecer: otro error del servidor no da el enlace por vencido", async ({ page }) => {
  await base(page);
  await page.route("**/api/v1/auth/reset-password", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: '{"detail":"boom"}' })
  );
  await page.goto("/restablecer?token=un-token");
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByLabel("Confirmá la nueva contraseña").fill("unaClaveLarga1");
  await page.getByRole("button", { name: "Restablecer contraseña" }).click();
  await expect(page.locator("p[role=alert]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pedir otro enlace" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restablecer contraseña" })).toBeEnabled();
});

for (const tema of ["light", "dark"] as const) {
  test(`restablecer: sin enlace (la página se recargó) manda a tocar de nuevo el del mail (${tema})`, async ({ page }) => {
    await base(page);
    await setTheme(page, tema);
    await page.goto("/restablecer");
    const aviso = page.getByTestId("restablecer-sin-enlace");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Falta el enlace");
    await expect(aviso).toContainText("Volvé a tocar el que te mandamos por mail: sirve durante una hora.");
    await expect(page.getByLabel("Nueva contraseña", { exact: true })).toHaveCount(0);
    if (process.env.CAPTURAS_X3) await page.screenshot({ path: `${process.env.CAPTURAS_X3}/sin-enlace-${tema}.png` });
    await aviso.getByRole("link", { name: "pedí otro" }).click();
    await expect(page).toHaveURL(/\/recuperar$/);
  });
}

test("login: un 500 no muestra el detalle crudo del servidor", async ({ page }) => {
  await base(page);
  await page.route("**/api/v1/auth/login", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: '{"detail":"boom"}' })
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("a@oido.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("Clave-larga-123");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByText("No pudimos ingresarte por un problema nuestro", { exact: false })).toBeVisible();
  await expect(page.getByText("boom")).toHaveCount(0);
});

test("en la compu, el título del acceso va en tiza como a 390", async ({ page }) => {
  await base(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/login");
  const tiza = await page.locator(".acceso-pase-titulo").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(tiza).toMatch(/tiza|cursive|Covered/i);
  expect(await page.locator(".acceso-pase-titulo").evaluate((el) => getComputedStyle(el).textTransform)).toBe("uppercase");
});
