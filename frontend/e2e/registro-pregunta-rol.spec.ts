import { test, expect } from "@playwright/test";
import { blockExternalHosts, skipSplash } from "./mocks";

/**
 * «Crear cuenta» sin rol pregunta primero (2026-12-12, crítica de la landing,
 * F8): antes quedaba «trabajador» elegido por defecto y el dueño de un bar
 * que llegaba desde el encabezado de la landing caía en el formulario
 * equivocado sin aviso.
 */
test("sin rol en la dirección, el registro pregunta y el formulario aparece al elegir", async ({ page }) => {
  await blockExternalHosts(page);
  await skipSplash(page);
  let enviado: Record<string, unknown> | null = null;
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
  await page.route("**/api/v1/auth/register", (route) => {
    enviado = route.request().postDataJSON();
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await page.goto("/register");

  await expect(page.getByText("¿Cómo vas a usar Oído?")).toBeVisible();
  // Todavía no abrió: la bajada no promete tiempos (antes «…en minutos»).
  await expect(page.getByText("Dejá tu perfil listo. Te vamos a avisar cuando arranque tu zona.")).toBeVisible();
  await expect(page.getByText(/en minutos/)).toHaveCount(0);
  const trabajador = page.getByRole("button", { name: "Quiero trabajar" });
  const comercio = page.getByRole("button", { name: "Necesito personal" });
  // Nada elegido de antemano, y sin formulario que llenar a ciegas.
  await expect(trabajador).toHaveAttribute("aria-pressed", "false");
  await expect(comercio).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Elegí una opción para seguir.")).toBeVisible();
  await expect(page.getByLabel("Nombre completo")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Crear cuenta" })).toHaveCount(0);
  // Quien ya tiene cuenta sigue teniendo la salida a la vista.
  await expect(page.getByRole("link", { name: "Ingresá" })).toBeVisible();

  // Las teclas no se mueven al elegir.
  const antes = (await comercio.boundingBox())!;
  await comercio.click();
  await expect(comercio).toHaveAttribute("aria-pressed", "true");
  await expect(trabajador).toHaveAttribute("aria-pressed", "false");
  const despues = (await comercio.boundingBox())!;
  expect(Math.round(despues.y)).toBe(Math.round(antes.y));
  await expect(page.getByText("Elegí una opción para seguir.")).toHaveCount(0);

  await page.getByLabel("Nombre completo").fill("Dueña de Bar");
  await page.getByLabel("Fecha de nacimiento").fill("1990-05-20");
  await page.getByLabel("Email", { exact: true }).fill("bar@staffya.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect.poll(() => enviado).not.toBeNull();
  expect(enviado!.role).toBe("employer");
});

for (const [rol, tecla] of [
  ["trabajador", "Quiero trabajar"],
  ["comercio", "Necesito personal"],
] as const) {
  test(`con ?rol=${rol} el formulario sale directo, con ese rol elegido y sin pregunta`, async ({ page }) => {
    await blockExternalHosts(page);
    await skipSplash(page);
    await page.goto(`/register?rol=${rol}`);
    await expect(page.getByRole("button", { name: tecla })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Nombre completo")).toBeVisible();
    await expect(page.getByText("¿Cómo vas a usar Oído?")).toHaveCount(0);
  });
}
