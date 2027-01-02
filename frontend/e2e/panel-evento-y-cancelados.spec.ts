import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, setTheme, skipSplash } from "./mocks";

/**
 * El Panel del comercio: el evento es una sola tarjeta que se abre, y los
 * cancelados van en un renglón al final
 * (docs/historial/2027-01-01-panel-evento-que-se-abre-y-cancelados.md).
 * Reloj fijo: domingo 27/12/2026 al mediodía (la semana del 21 al 27).
 */
const SESSION = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const AHORA = new Date("2026-12-27T12:00:00-03:00");

function turno(id: string, status: string, position: string, dia: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    company_id: "c1",
    position,
    quantity: 1,
    start_at: `${dia}T20:00:00-03:00`,
    end_at: `${dia}T23:30:00-03:00`,
    pay_amount: position === "bartender" ? "60000" : "50000",
    currency: "ARS",
    tips: false,
    meal: false,
    dress_code: null,
    urgent: false,
    address: null,
    city: "Palermo, CABA",
    latitude: null,
    longitude: null,
    title: null,
    description: null,
    status,
    worker_profile_id: null as string | null,
    event_id: null,
    event_name: null,
    created_at: "2026-12-01T12:00:00-03:00",
    company_name: "Bar Lavalle",
    company_logo_url: null,
    ...extra,
  };
}
const delEvento = (id: string, status: string, position: string, dia: string, nombre?: string, extra: Record<string, unknown> = {}) =>
  turno(id, status, position, dia, {
    event_id: "e1",
    event_name: "Aperol",
    ...(nombre ? { worker_profile_id: `w-${id}`, worker_name: nombre } : {}),
    ...extra,
  });

const SIN_NADIE = (dia: string) => [
  delEvento("m1", "buscando_personal", "mozo", dia),
  delEvento("m2", "buscando_personal", "mozo", dia),
  delEvento("m3", "buscando_personal", "mozo", dia),
  delEvento("b1", "buscando_personal", "bartender", dia),
  delEvento("b2", "buscando_personal", "bartender", dia, undefined, { pending_applicants_count: 2 }),
];
const CON_GENTE = (dia: string) => [
  delEvento("m1", "confirmado", "mozo", dia, "Ana Soto"),
  delEvento("m2", "confirmado", "mozo", dia, "Lucas Paz"),
  delEvento("m3", "buscando_personal", "mozo", dia),
  delEvento("b1", "confirmado", "bartender", dia, "Tomás Ruiz"),
  delEvento("b2", "confirmado", "bartender", dia, "Tina Urquiza"),
];
const CANCELADOS = [
  turno("c1", "no_cubierto", "bachero", "2026-12-22"),
  turno("c2", "cancelado", "mozo", "2026-12-23"),
  turno("c3", "cancelado", "cocinero", "2026-12-25"),
];

async function abrir(page: Page, turnos: () => unknown[], url = "/shifts") {
  await page.clock.setFixedTime(AHORA);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(SESSION)));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos())));
  await page.goto(url);
  await expect(page.getByTestId((page.viewportSize()?.width ?? 0) >= 1024 ? "panel-compu" : "panel-cielo")).toBeVisible();
}

const evento = (page: Page) => page.getByTestId("evento-panel");
const cabeza = (page: Page) => evento(page).getByRole("button", { name: /^DIC|Aperol/ }).first();
const puesto = (page: Page, cual: string) => evento(page).locator(`[data-puesto="${cual}"]`);
const bloque = (page: Page, id: string) => page.locator(`[data-testid="evento-turno"][data-shift-id="${id}"]`);
const tarjetas = (page: Page) => page.getByTestId("shift-card");
const cancelados = (page: Page) => page.getByTestId("panel-cancelados");

test("el evento es una tarjeta cerrada; abierta muestra un renglón por puesto, el total y sus acciones", async ({ page }) => {
  await abrir(page, () => SIN_NADIE("2026-12-27"));
  await expect(evento(page)).toHaveCount(1);
  await expect(cabeza(page)).toContainText("Aperol");
  await expect(cabeza(page)).toContainText("domingo 27 · 20:00 → 23:30");
  await expect(page.getByTestId("evento-estado")).toHaveText("Buscando · faltan 5 de 5");
  await expect(cabeza(page)).toHaveAttribute("aria-expanded", "false");
  // Los que buscan no se repiten como tarjetas, ni se ve lo de adentro.
  await expect(tarjetas(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancelar el evento Aperol" })).toHaveCount(0);
  await expect(page.getByTestId("dia-vacio")).toHaveCount(0);

  await cabeza(page).click();
  await expect(cabeza(page)).toHaveAttribute("aria-expanded", "true");
  await expect(puesto(page, "mozo")).toContainText("$50.000 c/u");
  await expect(puesto(page, "mozo")).toContainText("0 de 3");
  await expect(puesto(page, "mozo")).toContainText("faltan 3");
  await expect(puesto(page, "bartender")).toContainText("0 de 2");
  await expect(page.getByTestId("evento-total")).toHaveText("$270.000");
  await expect(evento(page)).toContainText("por 5 personas");
  await expect(evento(page)).toContainText("Palermo, CABA");
  await expect(evento(page).getByRole("link", { name: "Ver postulantes" })).toHaveAttribute("href", "/shifts/b2/candidates");
  await expect(evento(page).getByRole("button", { name: "Cancelar el evento Aperol" })).toBeVisible();

  // Cada puesto se abre con las acciones de siempre, sobre el primero que busca.
  await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
  await expect(bloque(page, "m1").getByRole("link", { name: /Elegir a alguien/ })).toHaveAttribute("href", "/shifts/m1/candidates");
  await bloque(page, "m1").getByRole("button", { name: "Más acciones" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /Cancelar/ })).toBeVisible();
});

test("en el evento de una semana que viene: bajo «Más adelante», sin repetir los puestos, y la semana vacía en una línea", async ({ page }) => {
  await abrir(page, () => SIN_NADIE("2026-12-31"));
  const mas = page.getByTestId("mas-adelante");
  await expect(mas.getByRole("heading", { name: /Más adelante/ })).toHaveText("Más adelante· 1 evento");
  await expect(mas.getByTestId("evento-panel")).toHaveCount(1);
  await expect(mas.locator(".mas-adelante-fila")).toHaveCount(0);
  await expect(page.getByTestId("dia-vacio")).toHaveText("Esta semana no hay turnos");
  // En su semana, la tarjeta es la primera y ya no está «Más adelante».
  await page.getByRole("button", { name: /^Semana siguiente/ }).click();
  await expect(evento(page)).toHaveCount(1);
  await expect(page.getByTestId("mas-adelante")).toHaveCount(0);
  await expect(page.getByTestId("dia-vacio")).toHaveCount(0);
  // Y no aparece suelta en otra semana.
  await page.getByRole("button", { name: /^Semana siguiente/ }).click();
  await expect(evento(page)).toHaveCount(0);
});

test("con gente: caras, «Completo» en su puesto y las tarjetas de siempre con el nombre del evento", async ({ page }) => {
  await abrir(page, () => CON_GENTE("2026-12-27"));
  await expect(page.getByTestId("evento-estado")).toHaveText("Falta 1 de 5");
  await expect(tarjetas(page)).toHaveCount(4);
  await expect(tarjetas(page).first()).toContainText("Aperol");
  await cabeza(page).click();
  await expect(puesto(page, "mozo")).toContainText("2 de 3");
  await expect(puesto(page, "mozo")).toContainText("Confirmaron: Ana Soto, Lucas Paz.");
  await expect(puesto(page, "bartender")).toContainText("Completo");
  // Un puesto completo no se abre.
  await expect(puesto(page, "bartender").getByRole("button")).toHaveCount(0);
});

test("en «Más adelante», con gente ya elegida, «Ver esa semana» lleva a sus tarjetas", async ({ page }) => {
  await abrir(page, () => CON_GENTE("2026-12-31"));
  await cabeza(page).click();
  await evento(page).getByRole("button", { name: "Ver esa semana" }).click();
  await expect(page.getByTestId("semana-tira")).toContainText("28 dic – 3 ene");
  await expect(tarjetas(page)).toHaveCount(4);
});

test("?tab=buscando abre el evento que tiene puestos buscando", async ({ page }) => {
  await abrir(page, () => SIN_NADIE("2026-12-31"), "/shifts?tab=buscando");
  await expect(page.getByTestId("semana-tira")).toContainText("28 dic – 3 ene");
  await expect(cabeza(page)).toHaveAttribute("aria-expanded", "true");
  await expect(puesto(page, "mozo")).toBeInViewport();
});

test("un aviso de un turno que está adentro del evento lo abre en su puesto, y actúa sobre ese turno", async ({ page }) => {
  await abrir(page, () => SIN_NADIE("2026-12-27"), "/shifts?turno=b2");
  await expect(cabeza(page)).toHaveAttribute("aria-expanded", "true");
  const renglon = page.locator('[data-shift-id="b2"]');
  await expect(renglon).toBeInViewport();
  await expect(renglon.getByRole("link", { name: /Elegir a alguien/ })).toHaveAttribute("href", "/shifts/b2/candidates");
});

test("los cancelados van en un renglón cerrado; se abre, y tocar uno muestra su tarjeta con «Más»", async ({ page }) => {
  await abrir(page, () => CANCELADOS);
  await expect(page.getByTestId("dia-vacio")).toHaveText("Esta semana no hay turnos");
  await expect(tarjetas(page)).toHaveCount(0);
  const renglon = cancelados(page).getByRole("button", { name: /^Cancelados/ });
  await expect(renglon).toHaveText("Cancelados3");
  await expect(renglon).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("cancelado-renglon")).toHaveCount(0);

  await renglon.click();
  const filas = page.getByTestId("cancelado-renglon");
  await expect(filas).toHaveCount(3);
  await expect(filas.nth(0)).toContainText("mar 22");
  await expect(filas.nth(0)).toContainText("No cubierto");
  await expect(filas.nth(1)).toContainText("Cancelado");
  await expect(filas.nth(1)).toContainText("$50.000");
  await expect(tarjetas(page)).toHaveCount(0);

  await filas.nth(1).getByRole("button").click();
  await expect(tarjetas(page)).toHaveCount(1);
  await expect(tarjetas(page).getByRole("button", { name: "Más acciones" })).toBeVisible();
});

test("después de cancelar un turno, el renglón queda cerrado", async ({ page }) => {
  let turnos = [turno("h1", "publicado", "mozo", "2026-12-27")];
  await abrir(page, () => turnos);
  await page.route("**/api/v1/shifts/h1", (r) => r.fulfill(json(turnos[0])));
  await page.route("**/api/v1/shifts/h1/cancel", (r) => {
    turnos = [{ ...turnos[0], status: "cancelado" }];
    return r.fulfill(json(turnos[0]));
  });
  await page.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Cancelar/ }).click();
  await page.getByRole("button", { name: "Sí, cancelar turno" }).click();
  await expect(cancelados(page).getByRole("button", { name: /^Cancelados/ })).toHaveAttribute("aria-expanded", "false");
  await expect(tarjetas(page)).toHaveCount(0);
});

test("?tab=cancelado abre el renglón, y ?turno= de un cancelado muestra su tarjeta", async ({ page }) => {
  await abrir(page, () => CANCELADOS, "/shifts?tab=cancelado");
  await expect(cancelados(page).getByRole("button", { name: /^Cancelados/ })).toHaveAttribute("aria-expanded", "true");
  await page.goto("/shifts?turno=c3");
  await expect(page.locator('[data-testid="shift-card"][data-shift-id="c3"]')).toBeInViewport();
});

test("el cancelado que falta pagar no baja al renglón", async ({ page }) => {
  const falta = turno("p1", "cancelado", "mozo", "2026-12-24", {
    worker_name: "Ana Soto",
    worker_profile_id: "w1",
    check_in_at: "2026-12-24T20:05:00-03:00",
  });
  await abrir(page, () => [falta, ...CANCELADOS]);
  await expect(tarjetas(page)).toHaveCount(1);
  await expect(tarjetas(page).getByRole("button", { name: "Marcar como pagado" })).toBeVisible();
  await expect(cancelados(page).getByRole("button", { name: /^Cancelados/ })).toHaveText("Cancelados3");
  const arriba = (await tarjetas(page).boundingBox())!;
  expect(arriba.y).toBeLessThan((await cancelados(page).boundingBox())!.y);
});

test("sin nada más en la pantalla queda el vacío grande con «Repetir»", async ({ page }) => {
  await abrir(page, () => [turno("v1", "pagado", "mozo", "2026-12-14", { worker_name: "Ana Soto" })]);
  await expect(page.getByTestId("dia-vacio")).toContainText("Nada en esta semana");
  await expect(page.getByTestId("panel-repetir")).toBeVisible();
});

test("la semana vacía en una línea no pierde «Repetir»", async ({ page }) => {
  await abrir(page, () => [turno("v1", "pagado", "mozo", "2026-12-14", { worker_name: "Ana Soto" }), ...CANCELADOS]);
  await expect(page.getByTestId("dia-vacio")).toHaveText("Esta semana no hay turnos");
  await expect(page.getByTestId("panel-repetir")).toBeVisible();
});

test("en la compu: la tarjeta del evento y los cancelados plegados al final de «Esta semana»", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await abrir(page, () => [...SIN_NADIE("2026-12-27"), ...CANCELADOS]);
  const semana = page.getByTestId("panel-semana-compu");
  await expect(semana.getByTestId("evento-panel")).toHaveCount(1);
  await expect(semana.getByTestId("shift-card")).toHaveCount(0);
  await expect(semana.getByRole("button", { name: /^Cancelados/ })).toHaveAttribute("aria-expanded", "false");
  await cabeza(page).click();
  await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
  await expect(bloque(page, "m1").getByRole("link", { name: /Elegir a alguien/ })).toBeVisible();
  await semana.getByRole("button", { name: /^Cancelados/ }).click();
  await semana.getByTestId("cancelado-renglon").first().getByRole("button").click();
  await expect(semana.getByTestId("shift-card")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme} a 320 px con la letra grande: abierto, nada se sale y todo mide 44 px o más`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await setTheme(page, theme);
    await abrir(page, () => [...CON_GENTE("2026-12-27"), ...CANCELADOS]);
    await page.evaluate(() => (document.documentElement.style.fontSize = "150%"));
    await cabeza(page).click();
    await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
    await cancelados(page).getByRole("button", { name: /^Cancelados/ }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const boton of [
      cabeza(page),
      puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }),
      page.getByRole("button", { name: "Cancelar el evento Aperol" }),
      page.getByTestId("cancelado-renglon").first().getByRole("button"),
    ]) {
      expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
}

const DOS_DIAS = [delEvento("j1", "buscando_personal", "mozo", "2026-12-26"), delEvento("v1", "buscando_personal", "mozo", "2026-12-27")];

for (const ancho of [390, 1280]) {
  test(`${ancho}: evento en dos días, la tarjeta está al mirar cualquiera de los dos`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await abrir(page, () => DOS_DIAS);
    await expect(cabeza(page)).toContainText("sáb 26 – dom 27");
    for (const dia of [/^sábado 26/, /^domingo 27/]) {
      await page.getByRole("button", { name: dia }).click();
      await expect(evento(page)).toHaveCount(1);
      await expect(page.getByText(/^Nada el/)).toHaveCount(0);
    }
    await cabeza(page).click();
    await expect(puesto(page, "mozo")).toContainText("sáb 26 · 20:00 → 23:30 y dom 27 · 20:00 → 23:30");
  });
}

test("domingo a la noche con alguien en camino: la semana que viene no queda vacía", async ({ page }) => {
  const lunes = { start_at: "2026-12-28T00:30:00-03:00", end_at: "2026-12-28T04:00:00-03:00" };
  await abrir(page, () => [
    delEvento("c1", "en_camino", "mozo", "2026-12-28", "Ana Soto", lunes),
    delEvento("b1", "buscando_personal", "bartender", "2026-12-28", undefined, lunes),
  ]);
  await page.clock.setFixedTime(new Date("2026-12-27T23:30:00-03:00"));
  await page.reload();
  await expect(evento(page)).toHaveCount(1);
  await page.getByRole("button", { name: /^Semana siguiente/ }).click();
  await expect(evento(page)).toHaveCount(1);
});

const TRES_MOZOS = () => [
  delEvento("m1", "publicado", "mozo", "2026-12-27", undefined, { is_editable: true }),
  delEvento("m2", "publicado", "mozo", "2026-12-27", undefined, { is_editable: true, pending_applicants_count: 2, can_report_problem: true }),
  delEvento("m3", "publicado", "mozo", "2026-12-27", undefined, { is_editable: true, pay_amount: "70000" }),
];

test("tres turnos del mismo puesto: un bloque por turno, cada uno con todas sus acciones", async ({ page }) => {
  await abrir(page, TRES_MOZOS);
  await cabeza(page).click();
  await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
  await expect(page.getByTestId("evento-turno")).toHaveCount(3);
  await expect(bloque(page, "m1")).toContainText("Lugar 1");
  await expect(bloque(page, "m1")).toContainText("dom 27 · 20:00 → 23:30 · $50.000");
  await expect(bloque(page, "m2")).toContainText("Se postularon 2");
  await expect(bloque(page, "m3")).toContainText("$70.000");
  await expect(bloque(page, "m2").getByRole("link", { name: "Elegir a alguien (2)" })).toHaveAttribute("href", "/shifts/m2/candidates");
  // Las de `ShiftActions` para un turno que busca gente, una por una y en cada
  // turno. Las demás (chat, perfil, llegada, cierre y pago) piden a alguien.
  for (const id of ["m1", "m2", "m3"]) {
    await expect(bloque(page, id).getByRole("link", { name: /Elegir a alguien/ })).toHaveAttribute("href", `/shifts/${id}/candidates`);
    await bloque(page, id).getByRole("button", { name: "Más acciones" }).click();
    const hoja = page.getByRole("dialog", { name: "Más acciones" });
    await expect(hoja.getByRole("button", { name: /Compartir/ })).toBeVisible();
    await expect(hoja.getByRole("link", { name: "Editar turno" })).toHaveAttribute("href", `/shifts/${id}/edit`);
    await expect(hoja.getByRole("link", { name: "Duplicar turno" })).toHaveAttribute("href", `/shifts/new?duplicate=${id}`);
    await expect(hoja.getByRole("button", { name: "Hubo un problema" })).toHaveCount(id === "m2" ? 1 : 0);
    await expect(hoja.getByRole("button", { name: "Cancelar turno" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hoja).toBeHidden();
  }
});

test("cancelar desde un bloque: el diálogo dice cuál es y el renglón se cierra", async ({ page }) => {
  let turnos = TRES_MOZOS();
  const cancelados: string[] = [];
  await abrir(page, () => turnos);
  await page.route("**/api/v1/shifts/m3", (r) => r.fulfill(json(turnos[2])));
  await page.route("**/api/v1/shifts/*/cancel", (r) => {
    cancelados.push(r.request().url().split("/").at(-2)!);
    turnos = turnos.map((t) => (t.id === "m3" ? { ...t, status: "cancelado" } : t));
    return r.fulfill(json(turnos[2]));
  });
  await cabeza(page).click();
  await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
  await bloque(page, "m3").getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar turno" }).click();
  await expect(page.getByTestId("cancel-cual")).toHaveText("Mozo/a · domingo 27 · 20:00 → 23:30 · $70.000Lugar 3 · Sin postulantes todavía");
  await page.getByRole("button", { name: "Sí, cancelar turno" }).click();
  await expect(puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ })).toHaveAttribute("aria-expanded", "false");
  expect(cancelados).toEqual(["m3"]);
});

test("la hoja abierta sobre un turno que deja de estar se cierra, y no pasa a otro", async ({ page }) => {
  const sockets: WebSocketRoute[] = [];
  let turnos = TRES_MOZOS().slice(0, 2);
  await abrir(page, () => turnos);
  await mockWsTicket(page);
  await page.routeWebSocket(/\/notifications\/ws/, (ws) => {
    sockets.push(ws);
  });
  await page.reload();
  await cabeza(page).click();
  await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
  await bloque(page, "m1").getByRole("button", { name: "Más acciones" }).click();
  const hoja = page.getByRole("dialog", { name: "Más acciones" });
  await expect(hoja).toBeVisible();
  // Alguien cubrió el primero: llega el aviso y el panel se pone al día.
  turnos = [{ ...turnos[0], status: "confirmado", worker_profile_id: "w1" }, turnos[1]];
  await expect.poll(() => sockets.length).toBeGreaterThan(0);
  const [real] = deContrato("avisos_trabajador", [{ id: "n1", type: "shift_confirmed", title: "Novedad", message: "Algo cambió.", link: null }]);
  sockets[0].send(JSON.stringify(real));
  await expect(page.getByTestId("shift-card")).toHaveCount(1);
  await expect(hoja).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("abierta, la fila no recorta el aro del teclado de lo que tiene adentro", async ({ page }) => {
  await abrir(page, () => [...SIN_NADIE("2026-12-27"), ...CANCELADOS]);
  const alto = async () => (await evento(page).boundingBox())!.height;
  const cerrada = await alto();
  await cabeza(page).click();
  await cabeza(page).click();
  // Cerrada de nuevo no le queda ni un píxel de más.
  await expect.poll(alto).toBe(cerrada);
  await cabeza(page).click();
  await cancelados(page).getByRole("button", { name: /^Cancelados/ }).click();
  await page.waitForTimeout(400);
  for (const boton of [
    evento(page).getByRole("link", { name: "Ver postulantes" }),
    page.getByTestId("cancelado-renglon").first().getByRole("button"),
  ]) {
    // Cuánto puede sobresalir del botón antes de que algo de arriba lo corte.
    const recortan = await boton.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const cortan: string[] = [];
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        if (getComputedStyle(n).overflow === "visible") continue;
        const r = n.getBoundingClientRect();
        const aire = Math.min(b.left - r.left, r.right - b.right, b.top - r.top, r.bottom - b.bottom);
        if (aire < 6) cortan.push(`${n.className}: ${aire}px`);
      }
      return cortan;
    });
    expect(recortan).toEqual([]);
  }
});

test("abierta, los bordes de su encabezado y del que sigue responden al toque", async ({ page }) => {
  await abrir(page, () => [...SIN_NADIE("2026-12-27"), ...CANCELADOS]);
  await cabeza(page).click();
  /** Un clic a 3 px de un borde del botón, donde el dedo lo puede tocar. */
  const tocar = async (boton: ReturnType<typeof puesto>, borde: "abajo" | "arriba") => {
    await boton.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const b = (await boton.boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, borde === "abajo" ? b.y + b.height - 3 : b.y + 3);
  };
  const filas = async (arriba: ReturnType<typeof puesto>, siguiente: ReturnType<typeof puesto>) => {
    await arriba.click();
    await page.waitForTimeout(400);
    await tocar(arriba, "abajo");
    await expect(arriba).toHaveAttribute("aria-expanded", "false");
    await arriba.click();
    await page.waitForTimeout(400);
    // Lo de adentro de la de arriba termina justo donde empieza la que sigue.
    await tocar(siguiente, "arriba");
    await expect(siguiente).toHaveAttribute("aria-expanded", "true");
  };
  await filas(
    puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }),
    puesto(page, "bartender").getByRole("button", { name: /Bartender/ }),
  );
  await cancelados(page).getByRole("button", { name: /^Cancelados/ }).click();
  const renglon = page.getByTestId("cancelado-renglon");
  await filas(renglon.nth(0).getByRole("button").first(), renglon.nth(1).getByRole("button").first());
});

test("con dos lugares iguales, el diálogo de cancelar dice cuál", async ({ page }) => {
  await abrir(page, () => TRES_MOZOS().slice(0, 2));
  await page.route(/\/api\/v1\/shifts\/m[0-9]$/, (r) => r.fulfill(json(TRES_MOZOS()[r.request().url().endsWith("m1") ? 0 : 1])));
  await cabeza(page).click();
  await puesto(page, "mozo").getByRole("button", { name: /Mozo\/a/ }).click();
  for (const [id, cual] of [["m1", "Lugar 1 · Sin postulantes todavía"], ["m2", "Lugar 2 · Se postularon 2"]]) {
    await bloque(page, id).getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancelar turno" }).click();
    await expect(page.getByTestId("cancel-cual")).toContainText(cual);
    await page.getByRole("dialog").getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

for (const ancho of [390, 1280]) {
  test(`${ancho}: domingo a la noche con el evento arriba, la flecha marca la semana que viene`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    const lunes = { start_at: "2026-12-28T00:30:00-03:00", end_at: "2026-12-28T04:00:00-03:00" };
    await abrir(page, () => [
      delEvento("c1", "en_camino", "mozo", "2026-12-28", "Ana Soto", lunes),
      delEvento("b1", "buscando_personal", "bartender", "2026-12-28", undefined, lunes),
    ]);
    await page.clock.setFixedTime(new Date("2026-12-27T23:30:00-03:00"));
    await page.reload();
    await expect(evento(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Semana siguiente, con turnos" })).toBeVisible();
  });
}
