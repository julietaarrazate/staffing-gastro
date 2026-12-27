import { expect, test, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { AHORA_JUEVES, blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * «El botón contesta» (`docs/design-system/motion.md`): se hunde al tocarlo y
 * no cambia de ancho mientras manda.
 */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Mis turnos con uno por empezar y el cartel «¿Rechazar este turno?» abierto. */
async function cartel(page: Page) {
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
  await page.addInitScript((t) => localStorage.setItem("oido-theme", t), "light");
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

test("al apretarlo se hunde; con «reducir movimiento», no", async ({ page }) => {
  await cartel(page);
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

test("«Elegir» en la fila de candidatos no cambia de ancho mientras manda", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, "auth_me_employer"));
  await page.route("**/api/v1/shifts/shift-1", (r) => r.fulfill(json(deContrato("turno_publicado_comercio", { status: "publicado" }))));
  const [persona] = deContrato("postulantes", [{ application_id: "application-1", worker_profile_id: "wp-1", full_name: "Lucía Postulada" }]);
  const otra = { ...persona, application_id: "application-2", worker_profile_id: "wp-2", full_name: "Maximiliano Fernández" };
  await page.route("**/api/v1/applications/shifts/shift-1", (r) => r.fulfill(json([persona, otra])));
  await page.route("**/api/v1/shifts/shift-1/candidates", (r) => r.fulfill(json([])));
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route("**/api/v1/shifts/shift-1/assign**", async (r) => {
    await espera;
    await r.fulfill(json({ detail: "No se pudo" }, 409));
  });
  await page.goto("/shifts/shift-1/candidates");
  const elegir = page.getByRole("button", { name: /^Elegir a Maximiliano/ });
  const antes = (await elegir.boundingBox())!.width;
  await page.waitForTimeout(700); // la pausa contra el doble toque, al entrar
  await elegir.click();
  const seguro = page.getByRole("dialog").getByRole("button", { name: /^(Sí|Elegir)/ });
  if (await seguro.count()) await seguro.first().click();
  await expect(elegir).toBeDisabled();
  await expect(elegir).toHaveAttribute("aria-busy", "true");
  expect((await elegir.boundingBox())!.width).toBeCloseTo(antes, 0);
  soltar();
});
