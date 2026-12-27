import { expect, test, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { AHORA_JUEVES, blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * «El botón contesta» (`docs/design-system/motion.md`): se hunde al tocarlo,
 * dice qué está haciendo mientras manda, y el secundario de un cartel se
 * reconoce como botón en los dos temas.
 */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

test("«Ingresar» dice «Entrando…» mientras espera y no se achica", async ({ page }) => {
  await skipSplash(page);
  await blockExternalHosts(page);
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/auth/login", async (r) => {
    await espera;
    await r.fulfill(json({ detail: "Email o contraseña incorrectos" }, 401));
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("prueba@oido.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("una-contraseña-larga");
  const boton = page.getByRole("button", { name: "Ingresar" });
  const antes = await boton.boundingBox();
  await boton.click();
  const mandando = page.getByRole("button", { name: "Entrando…" });
  await expect(mandando).toBeDisabled();
  expect((await mandando.boundingBox())!.width).toBeCloseTo(antes!.width, 0);
  soltar();
  await expect(boton).toBeEnabled();
});

/** Mis turnos con uno por empezar y el cartel «¿Rechazar este turno?» abierto. */
async function cartel(page: Page, tema: "light" | "dark") {
  const inicio = new Date(AHORA_JUEVES.getTime() + 600 * 60_000);
  const turno = deContrato("turnos_asignados_trabajador", [
    {
      start_at: inicio.toISOString(),
      end_at: new Date(inicio.getTime() + 5 * 3_600_000).toISOString(),
      status: "asignado",
      worker_profile_id: "profile-1",
    },
  ])[0];
  await page.clock.setFixedTime(AHORA_JUEVES);
  await page.addInitScript((t) => localStorage.setItem("oido-theme", t), tema);
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, "auth_me_worker"));
  await page.route("**/api/v1/shifts/mine", (r) => r.fulfill(json([turno])));
  await page.route("**/api/v1/applications/mine", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/saved-shifts", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/workers/me/profile", (r) => fulfillContrato(r, "perfil_trabajador_sin_crear"));
  await page.goto("/my-shifts");
  await page.getByRole("button", { name: "Rechazar" }).click();
  await expect(page.getByText("¿Rechazar este turno?")).toBeVisible();
}

for (const tema of ["light", "dark"] as const) {
  test(`el secundario de un cartel tiene su filete (${tema === "light" ? "claro" : "oscuro"})`, async ({ page }) => {
    await cartel(page, tema);
    const volver = page.getByRole("button", { name: "Volver" });
    const sombra = await volver.evaluate((b) => getComputedStyle(b).boxShadow);
    expect(sombra).toContain("inset");
    expect(sombra).toContain("0px 0px 0px 1px");
  });
}

test("al apretarlo se hunde; con «reducir movimiento», no", async ({ page }) => {
  await cartel(page, "light");
  const volver = page.getByRole("button", { name: "Volver" });
  const escala = () => volver.evaluate((b) => getComputedStyle(b).transform);
  const apretar = async () => {
    const caja = (await volver.boundingBox())!;
    await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
    await page.mouse.down();
  };
  const soltarAfuera = async () => {
    await page.mouse.move(2, 2);
    await page.mouse.up();
  };
  await apretar();
  await expect.poll(escala).toBe("matrix(0.97, 0, 0, 0.97, 0, 0)");
  await soltarAfuera();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(volver).toBeVisible();
  await apretar();
  expect(await escala()).toBe("none");
});
