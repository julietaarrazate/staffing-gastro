import { test, expect, type Page, type Route } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, isoEnDias, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Editar un turno mientras nadie esté asignado (2026-11-26): el horario, el
 * pago y la vestimenta. Si cambia el horario, la pantalla anticipa que se les
 * avisa a quienes se postularon o están invitados. Con alguien asignado no se
 * edita.
 *
 * El pago publicado sólo sube (2026-12-24): para bajarlo se rehace el turno.
 * «Rehacer» cancela éste y deja uno igual en el asistente, con el pago nuevo.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "user-1", email: "c@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const turno = (extra: Record<string, unknown> = {}) =>
  deContrato("turno_publicado_comercio", {
    id: "shift-1", position: "mozo", start_at: isoEnDias(3, "21:00"), end_at: isoEnDias(4, "02:00"),
    pay_amount: "70000.00", city: "Palermo, CABA", dress_code: null, is_editable: true, pending_applicants_count: 0, invitations_waiting_count: 0, ...extra,
  });

// «Inicio» también es un destino del menú: el campo se busca por su rótulo.
const campo = (page: Page, rotulo: string) =>
  page.locator("form label").filter({ has: page.getByText(rotulo, { exact: true }) }).locator("input");

const pago = (page: Page) => page.getByLabel("Pago por la jornada, en pesos");
const CAPTURAS = process.env.CAPTURAS;

async function editar(page: Page, extra: Record<string, unknown> = {}) {
  const guardados: Record<string, unknown>[] = [];
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/shift-1", (r) => {
    if (r.request().method() === "PUT") {
      guardados.push(r.request().postDataJSON());
      return r.fulfill(json(turno(extra)));
    }
    return r.fulfill(json(turno(extra)));
  });
  await page.goto("/shifts/shift-1/edit");
  return guardados;
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: el formulario llega con los datos del turno y no deja guardar sin cambios`, async ({ page }) => {
    await setTheme(page, theme);
    await editar(page);
    await expect(page.getByRole("heading", { level: 1, name: "Editar turno" })).toBeVisible();
    await expect(campo(page, "Inicio")).toHaveValue(/T21:00$/);
    await expect(campo(page, "Fin")).toHaveValue(/T02:00$/);
    await expect(pago(page)).toHaveValue("70.000");
    await expect(page.getByText("Una vez publicado, el pago sólo puede subir.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => window.innerWidth),
    );
  });
}

test("cambiar la vestimenta guarda el turno entero con ese cambio; lo que no se tocó vuelve como vino", async ({ page }) => {
  // Los segundos y los centavos no se ven en el formulario: perderlos se leería
  // como otro horario y como bajar el pago.
  const vino = { start_at: isoEnDias(3, "21:00").replace("21:00:00", "21:00:30"), pay_amount: "70000.50" };
  const guardados = await editar(page, vino);
  await page.getByLabel("Vestimenta").fill("Camisa negra");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(() => guardados.length).toBe(1);
  expect(guardados[0]).toMatchObject({ position: "mozo", dress_code: "Camisa negra", ...vino });
});

test("cambiar el horario anticipa que se les avisa; subir el pago no", async ({ page }) => {
  await editar(page, { pending_applicants_count: 2, invitations_waiting_count: 1 });
  const aviso = page.locator("[data-aviso-postulantes]");
  await pago(page).fill("90000");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
  await expect(aviso).toHaveCount(0);
  await campo(page, "Fin").fill(isoEnDias(4, "03:00").slice(0, 16));
  await expect(aviso).toHaveText(
    "Ya se postularon 2 personas e invitaste a 1 persona que todavía no contestó. Les vamos a avisar del cambio para que vean si les sigue sirviendo.",
  );
});

test("con una sola invitación sin contestar también se anticipa", async ({ page }) => {
  await editar(page, { invitations_waiting_count: 1 });
  await campo(page, "Fin").fill(isoEnDias(4, "03:00").slice(0, 16));
  await expect(page.locator("[data-aviso-postulantes]")).toHaveText(
    "Ya invitaste a 1 persona que todavía no contestó. Le vamos a avisar del cambio para que vea si le sigue sirviendo.",
  );
});

test("un borrador no lo leyó nadie: el pago se puede bajar", async ({ page }) => {
  const guardados = await editar(page, { status: "borrador" });
  await expect(page.getByText("Una vez publicado, el pago sólo puede subir.")).toHaveCount(0);
  await pago(page).fill("60000");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(() => guardados.length).toBe(1);
  expect(guardados[0]).toMatchObject({ pay_amount: "60000" });
});

test("guardar un borrador desde «Editar» suelta el que «Publicar turno» dejó en la pestaña", async ({ page }) => {
  // Ese borrador de la pestaña tiene los datos de antes: retomarlo y publicar
  // mostraría una cosa en el resumen y publicaría otra.
  const guardados = await editar(page, { status: "borrador" });
  const clave = "staffya:borrador:publicar-turno";
  await page.evaluate((k) => {
    sessionStorage.setItem(k, JSON.stringify({ owner: "user-1", servidor: { id: "shift-1", saved: "{}" } }));
  }, clave);
  await pago(page).fill("60000");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(() => guardados.length).toBe(1);
  await expect.poll(() => page.evaluate((k) => sessionStorage.getItem(k), clave)).toBeNull();
});

test("mientras se escribe un pago más alto no se marca un error que no es", async ({ page }) => {
  await editar(page);
  // «9», «90», «900»… son menos que $70.000 hasta el último dígito.
  await pago(page).fill("");
  await pago(page).pressSequentially("90000", { delay: 60 });
  await expect(page.locator("[data-rehacer]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
});

/** El asistente de publicar: qué se canceló y qué se publicó. */
async function conAsistente(page: Page, alCancelar?: (r: Route, vez: number) => Promise<void>) {
  const pedidos = { cancelados: 0, creados: [] as Record<string, unknown>[], publicados: 0 };
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ detail: "no" }, 404)));
  await page.route("**/api/v1/shifts/shift-1/cancel", (r) => {
    pedidos.cancelados += 1;
    return alCancelar ? alCancelar(r, pedidos.cancelados) : r.fulfill(json(turno({ status: "cancelado" })));
  });
  await page.route("**/api/v1/shifts", (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    pedidos.creados.push(r.request().postDataJSON());
    return r.fulfill(json(turno({ id: "shift-2", status: "borrador", pay_amount: "60000.00" }), 201));
  });
  await page.route("**/api/v1/shifts/shift-2/publish", (r) => {
    pedidos.publicados += 1;
    return r.fulfill(json(turno({ id: "shift-2", pay_amount: "60000.00" })));
  });
  return pedidos;
}

for (const theme of ["light", "dark"] as const) {
  for (const ancho of [390, 1280]) {
    test(`${theme} ${ancho}: bajar el pago no se guarda; «Rehacer» cancela éste y deja uno igual para publicar`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho < 768 ? 844 : 900 });
      await setTheme(page, theme);
      const guardados = await editar(page, { pending_applicants_count: 2, invitations_waiting_count: 1, tips: true, meal: true, dress_code: "Camisa negra" });
      const pedidos = await conAsistente(page);
      await pago(page).fill("60000");
      const rehacer = page.locator("[data-rehacer]");
      await expect(rehacer).toContainText("No puede bajar de $70.000: es lo que ya vio la gente.");
      await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
      if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/editar-bajar-${theme}-${ancho}.png` });
      await rehacer.getByRole("button", { name: "Rehacer con $60.000" }).click();

      const dialogo = page.getByRole("dialog", { name: "¿Rehacer el turno con $60.000?" });
      await expect(dialogo).toContainText("No te descuenta del plan ni de tu reputación.");
      await expect(dialogo).toContainText("A las 2 personas que se postularon les avisamos que este se canceló.");
      await expect(dialogo).toContainText("La invitación que mandaste no pasa al nuevo");
      if (CAPTURAS) {
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${CAPTURAS}/editar-rehacer-${theme}-${ancho}.png` });
      }
      await dialogo.getByRole("button", { name: "Cancelar este y rehacerlo" }).click();

      // Queda en el último paso, para revisar y publicar.
      await expect(page).toHaveURL(/\/shifts\/new\?paso=3$/);
      const publicar = page.getByRole("button", { name: "Publicar turno" }).filter({ visible: true });
      await expect(publicar).toBeEnabled();
      if (CAPTURAS) {
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${CAPTURAS}/editar-rehecho-${theme}-${ancho}.png` });
      }
      expect(pedidos).toEqual({ cancelados: 1, creados: [], publicados: 0 });
      await publicar.click();
      await expect(page.getByText("¡Turno publicado!")).toBeVisible();
      expect(pedidos).toMatchObject({ cancelados: 1, publicados: 1 });
      expect(pedidos.creados).toHaveLength(1);
      expect(pedidos.creados[0]).toMatchObject({
        position: "mozo", start_at: isoEnDias(3, "21:00"), end_at: isoEnDias(4, "02:00"),
        pay_amount: "60000", tips: true, meal: true, dress_code: "Camisa negra",
      });
      expect(guardados).toHaveLength(0);
    });
  }
}

test("«Rehacer»: si alguien lo tomó mientras tanto, no se cancela", async ({ page }) => {
  const extra: Record<string, unknown> = {};
  await editar(page, extra);
  const pedidos = await conAsistente(page);
  await pago(page).fill("60000");
  await page.getByRole("button", { name: "Rehacer con $60.000" }).click();
  Object.assign(extra, { status: "confirmado", is_editable: false });
  await page.getByRole("button", { name: "Cancelar este y rehacerlo" }).click();
  await expect(page.locator("[data-no-editable]")).toContainText("Ya hay una persona asignada");
  expect(pedidos.cancelados).toBe(0);
  await expect(page).toHaveURL(/\/shifts\/shift-1\/edit$/);
});

test("«Rehacer»: si la cancelación falla lo dice ahí mismo, no deja nada a medio hacer y se puede reintentar", async ({ page }) => {
  await editar(page);
  const pedidos = await conAsistente(page, (r, vez) =>
    r.fulfill(vez === 1 ? json({ detail: "No se pudo" }, 500) : json(turno({ status: "cancelado" }))),
  );
  await pago(page).fill("60000");
  await page.getByRole("button", { name: "Rehacer con $60.000" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByRole("button", { name: "Cancelar este y rehacerlo" }).click();
  await expect(dialogo.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/shifts\/shift-1\/edit$/);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.includes("publicar-turno")))).toEqual([]);

  await dialogo.getByRole("button", { name: "Cancelar este y rehacerlo" }).click();
  await expect(page).toHaveURL(/\/shifts\/new\?paso=3$/);
  expect(pedidos.cancelados).toBe(2);
});

test("«Rehacer»: si se cortó internet justo después de cancelar, el segundo intento sigue desde ahí", async ({ page }) => {
  const extra: Record<string, unknown> = {};
  await editar(page, extra);
  const pedidos = await conAsistente(page, (r) => {
    // El servidor lo canceló y la respuesta no llegó.
    Object.assign(extra, { status: "cancelado", is_editable: false });
    return r.abort("connectionreset");
  });
  await pago(page).fill("60000");
  await page.getByRole("button", { name: "Rehacer con $60.000" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByRole("button", { name: "Cancelar este y rehacerlo" }).click();
  await expect(dialogo.getByRole("alert")).toBeVisible();

  await dialogo.getByRole("button", { name: "Cancelar este y rehacerlo" }).click();
  await expect(page).toHaveURL(/\/shifts\/new\?paso=3$/);
  await expect(page.getByRole("button", { name: "Publicar turno" }).filter({ visible: true })).toBeEnabled();
  expect(pedidos.cancelados).toBe(1);
});

test("«Rehacer» no se ofrece si con ese horario el nuevo no se podría publicar", async ({ page }) => {
  await editar(page);
  const rehacer = page.locator("[data-rehacer]");
  await pago(page).fill("60000");
  await expect(rehacer.getByRole("button", { name: "Rehacer con $60.000" })).toBeVisible();
  // Un inicio que ya pasó: cancelaría éste y el otro no se podría publicar.
  await campo(page, "Inicio").fill(isoEnDias(-1, "21:00").slice(0, 16));
  await expect(rehacer).toContainText("Para rehacerlo, corregí antes el horario. Ese inicio ya pasó.");
  await expect(rehacer.getByRole("button")).toHaveCount(0);
});

test("un turno cancelado no dice que hay alguien asignado: ofrece duplicarlo", async ({ page }) => {
  // Se cortó internet al rehacer y se recargó la página.
  await editar(page, { status: "cancelado", is_editable: false });
  const aviso = page.locator("[data-no-editable]");
  await expect(aviso).toContainText("Este turno está cancelado");
  await expect(aviso).not.toContainText("persona asignada");
  await aviso.getByRole("button", { name: "Duplicar turno" }).click();
  await expect(page).toHaveURL(/\/shifts\/new\?/);
});

test("un puesto de un evento no se rehace suelto: dice cómo corregirlo", async ({ page }) => {
  await editar(page, { event_id: "evento-1" });
  await pago(page).fill("60000");
  await expect(page.locator("[data-rehacer]")).toContainText("Cancelá este puesto desde el panel y publicá uno nuevo con el pago correcto.");
  await expect(page.getByRole("button", { name: /Rehacer/ })).toHaveCount(0);
});

/**
 * Falla al guardar (el turno cambió mientras se editaba): la pantalla lo relee,
 * que es a propósito, pero lo que la persona escribió queda en los campos.
 * `releido` es lo que trae el turno desde la segunda lectura.
 */
async function editarConFalla(page: Page, releido: Record<string, unknown>) {
  const pedidos = { lecturas: 0, guardados: [] as Record<string, unknown>[] };
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/shift-1", (r) => {
    if (r.request().method() === "PUT") {
      pedidos.guardados.push(r.request().postDataJSON());
      return pedidos.guardados.length === 1
        ? r.fulfill(json({ detail: "El turno cambió mientras lo editabas. Revisalo y volvé a guardar." }, 409))
        : r.fulfill(json(turno(releido)));
    }
    pedidos.lecturas += 1;
    return r.fulfill(json(turno(pedidos.lecturas > 1 ? releido : {})));
  });
  await page.goto("/shifts/shift-1/edit");
  return pedidos;
}

test("si falla al guardar, lo escrito queda en los campos y lo que no se tocó se pone al día", async ({ page }) => {
  // Mientras tanto, desde otro lado, se corrió el fin a las 03:00.
  const finNuevo = isoEnDias(4, "03:00");
  const pedidos = await editarConFalla(page, { end_at: finNuevo });
  await page.getByLabel("Vestimenta").fill("Camisa negra");
  await pago(page).fill("90000");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("El turno cambió mientras lo editabas")).toBeVisible();
  await expect.poll(() => pedidos.lecturas).toBe(2);
  // Lo que no tocó llega con el turno de ahora; lo que escribió sigue ahí.
  await expect(campo(page, "Fin")).toHaveValue(/T03:00$/);
  await expect(page.getByLabel("Vestimenta")).toHaveValue("Camisa negra");
  await expect(pago(page)).toHaveValue("90.000");
  // Y el segundo intento manda lo escrito sobre el turno releído.
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(() => pedidos.guardados.length).toBe(2);
  expect(pedidos.guardados[1]).toMatchObject({ dress_code: "Camisa negra", pay_amount: "90000", end_at: finNuevo });
});

test("si el turno releído paga más que lo escrito, lo dice en vez de mandarlo", async ({ page }) => {
  // El pago publicado sólo sube: mientras se editaba, pasó de $70.000 a $90.000.
  const pedidos = await editarConFalla(page, { pay_amount: "90000.00" });
  await pago(page).fill("80000");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(() => pedidos.lecturas).toBe(2);
  await expect(pago(page)).toHaveValue("80.000");
  await expect(page.locator("[data-rehacer]")).toContainText("No puede bajar de");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  expect(pedidos.guardados).toHaveLength(1);
});

test("un fin anterior al inicio no se puede guardar", async ({ page }) => {
  await editar(page);
  const inicio = await campo(page, "Inicio").inputValue();
  await campo(page, "Fin").fill(inicio);
  await expect(page.locator("#error-horario")).toContainText("El fin tiene que ser después del inicio");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
});

test("con alguien asignado no hay formulario: se explica por qué", async ({ page }) => {
  await editar(page, { status: "confirmado", is_editable: false });
  await expect(page.locator("[data-no-editable]")).toContainText("Este turno ya no se puede editar");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
});
