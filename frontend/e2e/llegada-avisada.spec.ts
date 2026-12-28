import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { LLEGADAS_SIN_CONFIRMAR, prepararGuardian, type Rol } from "./guardian-mocks";
import { AHORA_JUEVES, isoDesdeJueves as isoEnDias } from "./mocks";

/**
 * Llegada avisada sin ubicación (ADR-0061): la llegada se marca con la
 * ubicación del teléfono; cuando el teléfono no logra ubicarse, quien ya está
 * en el local avisa que llegó y el comercio lo confirma («Sí, llegó») o dice
 * «Todavía no llegó». Si el comercio no contesta, lo resuelve la
 * administración. Acá va el recorrido en la pantalla de cada parte; las reglas
 * (cuándo se puede avisar, qué hora queda, cuándo pasa a revisión) son del
 * servidor (`backend/tests/test_llegada_avisada.py`).
 *
 * La base es la API simulada del guardián (respuestas reales del backend) con
 * las rutas de cada caso encima. Capturas sólo a pedido (CAPTURAS_DIR).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

// Jueves 19/11/2026 al mediodía: el turno empieza a las 12:10.
const POR_EMPEZAR = {
  id: "t1",
  company_name: "Bar Lavalle",
  position: "bartender",
  status: "confirmado",
  worker_profile_id: "wp-1",
  worker_name: "Ana Gómez",
  start_at: isoEnDias(0, "12:10"),
  end_at: isoEnDias(0, "20:00"),
  check_in_at: null,
  arrival_reported_at: null,
  arrival_in_review: false,
};
const AVISADA = { arrival_reported_at: isoEnDias(0, "11:58") };
const turno = (o: Record<string, unknown> = {}) => deContrato("turnos_asignados_trabajador", [{ ...POR_EMPEZAR, ...o }])[0];

// Con una hoja o un menú abierto va sólo lo que se ve.
const captura = async (page: Page, nombre: string, tema: string, ancho: number, fullPage = true) => {
  if (process.env.CAPTURAS_DIR) await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/${nombre}-${tema}-${ancho}.png`, fullPage });
};

type Pedido = { ruta: string; body: unknown };

/** La pantalla de una de las dos partes con un turno, y los pedidos que cambian su estado. */
async function conTurno(page: Page, rol: Rol, tema: "light" | "dark", estado: { actual: Record<string, unknown> }) {
  const pedidos: Pedido[] = [];
  await page.clock.setFixedTime(AHORA_JUEVES);
  await prepararGuardian(page, rol, tema);
  // Las rutas del caso van después: Playwright resuelve la última registrada.
  await page.route(/\/api\/v1\/shifts\/(mine|me)$/, (r) => r.fulfill(json([turno(estado.actual)])));
  const cambia = (ruta: string, despues: Record<string, unknown>) =>
    page.route(`**/api/v1/shifts/t1/${ruta}`, (r) => {
      pedidos.push({ ruta, body: r.request().postDataJSON() });
      estado.actual = despues;
      return r.fulfill(json(turno(estado.actual)));
    });
  await cambia("report-arrival", { arrival_reported_at: AHORA_JUEVES.toISOString() });
  await cambia("confirm-arrival", { ...AVISADA, status: "check_in", check_in_at: AVISADA.arrival_reported_at });
  await cambia("decline-arrival", {});
  // La llegada con ubicación no debería salir nunca en estos casos.
  await cambia("check-in", { status: "check_in", check_in_at: AHORA_JUEVES.toISOString() });
  return pedidos;
}

const COMBOS = (["light", "dark"] as const).flatMap((tema) => ([390, 1280] as const).map((ancho) => [tema, ancho] as const));

for (const [tema, ancho] of COMBOS) {
  test(`quien trabaja · ${tema} ${ancho}: sin ubicación, avisa que llegó y queda esperando al local`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const estado = { actual: {} as Record<string, unknown> };
    const pedidos = await conTurno(page, "trabajador", tema, estado);
    await page.goto("/my-shifts");

    // Sin permiso de ubicación (el navegador de la prueba no lo da): «Llegué»
    // no puede ubicar el teléfono. Antes de tocarlo no se ofrece el aviso.
    await expect(page.getByRole("button", { name: "Avisar que llegué" })).toHaveCount(0);
    await page.getByRole("button", { name: "Llegué" }).locator("visible=true").click();

    const hoja = page.getByRole("dialog", { name: "No encontramos tu ubicación" });
    await expect(hoja).toBeVisible();
    await expect(hoja).toContainText("Si ya estás en Bar Lavalle, avisá que llegaste. El local lo confirma desde su panel.");
    await expect(hoja).toContainText("activá el permiso de ubicación de tu teléfono");
    await expect(hoja.getByRole("button", { name: "Probar de nuevo" })).toBeVisible();
    // El botón se prende apenas termina el intento de ubicarse.
    await expect(hoja.getByRole("button", { name: "Avisar que llegué" })).toBeEnabled();
    expect(pedidos).toHaveLength(0);
    await captura(page, "llegada-persona-hoja", tema, ancho, false);

    await hoja.getByRole("button", { name: "Avisar que llegué" }).click();
    await expect(hoja).toBeHidden();
    const nota = page.getByTestId("llegada-avisada").locator("visible=true");
    await expect(nota).toHaveText("Avisaste que llegaste a las 12:00. Falta que Bar Lavalle lo confirme.");
    await expect(page.getByText("Llegada avisada", { exact: true }).locator("visible=true").first()).toBeVisible();
    // Ya avisó: lo que queda es probar con ubicación, sin apuro (no es «Llegué» otra vez).
    await expect(page.getByRole("button", { name: "Probar con ubicación" }).locator("visible=true")).toBeVisible();
    await expect(page.getByRole("button", { name: "Llegué", exact: true }).locator("visible=true")).toHaveCount(0);
    // Ya dijo que llegó: no se le ofrece avisar que va en camino.
    await expect(page.getByRole("button", { name: "Voy en camino" }).locator("visible=true")).toHaveCount(0);
    // El aviso va sin posición: no hay ninguna que mandar.
    expect(pedidos).toEqual([{ ruta: "report-arrival", body: null }]);
    await captura(page, "llegada-persona-avisada", tema, ancho);
  });

  test(`comercio · ${tema} ${ancho}: «Sí, llegó» confirma la llegada avisada con un toque`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const estado = { actual: { ...AVISADA } as Record<string, unknown> };
    const pedidos = await conTurno(page, "comercio", tema, estado);
    await page.goto("/shifts");

    await expect(
      page.getByText("Ana avisó que llegó a las 11:58. Su teléfono no pudo ubicarse.").locator("visible=true").first(),
    ).toBeVisible();
    await expect(page.getByText("Avisó que llegó", { exact: true }).locator("visible=true").first()).toBeVisible();
    const si = page.getByRole("button", { name: "Sí, llegó" }).locator("visible=true");
    await expect(si).toBeVisible();
    // No pregunta si fue a horario: la hora ya la dio el aviso.
    await expect(page.getByRole("button", { name: "Ya llegó" }).locator("visible=true")).toHaveCount(0);
    await captura(page, "llegada-comercio-aviso", tema, ancho);

    await si.click();
    await expect(page.getByRole("button", { name: "Sí, llegó" }).locator("visible=true")).toHaveCount(0);
    await expect(page.getByText(/avisó que llegó a las/).locator("visible=true")).toHaveCount(0);
    expect(pedidos).toEqual([{ ruta: "confirm-arrival", body: null }]);
    await captura(page, "llegada-comercio-confirmada", tema, ancho);
  });

  test(`administración · ${tema} ${ancho}: «Hoy» avisa de la llegada sin confirmar y se resuelve con confirmación`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const resueltas: unknown[] = [];
    await prepararGuardian(page, "admin", tema);
    await page.route("**/api/v1/admin/today", (r) =>
      r.fulfill(json({ urgent_uncovered: 0, no_shows_today: 0, open_problems: 0, arrival_reviews: resueltas.length ? 0 : 1 })),
    );
    await page.route("**/api/v1/admin/shift-problems", (r) => r.fulfill(json([])));
    await page.route("**/api/v1/admin/arrival-reviews", (r) =>
      r.fulfill(json(resueltas.length ? [] : LLEGADAS_SIN_CONFIRMAR())),
    );
    await page.route("**/api/v1/admin/arrival-reviews/c9/resolve", (r) => {
      resueltas.push(r.request().postDataJSON());
      return r.fulfill({ status: 204 });
    });

    await page.goto("/admin");
    const aviso = page.getByTestId("problemas-en-turnos");
    await expect(aviso).toContainText(
      ancho < 768
        ? "1 llegada sin confirmar Avisó que llegó y el comercio no lo confirmó"
        : "Hay 1 llegada sin confirmar: la persona avisó que llegó y el comercio no lo confirmó.",
    );
    await captura(page, "llegada-admin-hoy", tema, ancho);
    await aviso.getByRole("link", { name: "Resolver" }).click();
    await expect(page).toHaveURL("/admin/problemas");

    const fila = page.getByTestId("llegada-sin-confirmar");
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText("Ana Gómez en Bar Lavalle");
    await expect(fila).toContainText(/Avisó que llegó a las \d{2}:\d{2} y su teléfono no pudo ubicarse\. El comercio no contestó\./);
    await expect(fila).toContainText("Ya avisó sin ubicación 2 veces, contando ésta.");
    await expect(fila).toContainText("sin cambios para ninguna de las dos");
    // Las dos salidas, ninguna destacada.
    await expect(fila.getByRole("group", { name: "Qué pasó" }).getByRole("button")).toHaveText(["Sí, llegó", "No se presentó"]);
    // Con una pendiente, la pantalla no dice que no hay nada.
    await expect(page.getByText("No hay turnos en pausa")).toHaveCount(0);
    await captura(page, "llegada-admin-lista", tema, ancho);

    // Volver no resuelve nada.
    await fila.getByRole("button", { name: "No se presentó" }).click();
    const ausente = page.getByRole("dialog", { name: "¿Marcarla como ausente?" });
    await expect(ausente).toContainText("A Ana Gómez le cuenta una ausencia");
    await expect(ausente).toContainText("No se puede deshacer.");
    await expect(ausente).toHaveCSS("opacity", "1"); // terminó de entrar
    await captura(page, "llegada-admin-confirmar", tema, ancho, false);
    await ausente.getByRole("button", { name: "Volver" }).click();
    await expect(ausente).toBeHidden();
    expect(resueltas).toHaveLength(0);

    await fila.getByRole("button", { name: "Sí, llegó" }).click();
    const llego = page.getByRole("dialog", { name: "¿Confirmás que llegó?" });
    await expect(llego).toContainText("queda con la hora en que avisó");
    await llego.getByRole("button", { name: "Sí, llegó" }).click();
    await expect(page.getByTestId("llegadas-sin-confirmar")).toHaveCount(0);
    await expect(page.getByText("No hay turnos en pausa").locator("visible=true")).toBeVisible();
    expect(resueltas).toEqual([{ arrived: true }]);
  });
}

test("comercio: «Todavía no llegó» va en «Más» y deja el turno esperando la llegada, como antes", async ({ page }) => {
  const estado = { actual: { ...AVISADA } as Record<string, unknown> };
  const pedidos = await conTurno(page, "comercio", "light", estado);
  await page.goto("/shifts");

  await page.getByRole("button", { name: "Más acciones" }).locator("visible=true").first().click();
  await page.getByRole("button", { name: "Todavía no llegó" }).locator("visible=true").click();
  await expect(page.getByText("Listo: le avisamos que todavía no la viste llegar.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sí, llegó" }).locator("visible=true")).toHaveCount(0);
  await expect(page.getByText(/avisó que llegó a las/).locator("visible=true")).toHaveCount(0);
  expect(pedidos).toEqual([{ ruta: "decline-arrival", body: null }]);
});

test("comercio: con un aviso sin contestar no se ofrece «No se presentó»; primero contesta el aviso", async ({ page }) => {
  // El turno empezó hace rato: sin aviso, «No se presentó» ya estaría en «Más».
  const empezado = { start_at: isoEnDias(0, "11:00") };
  const estado = { actual: { ...empezado } as Record<string, unknown> };
  await conTurno(page, "comercio", "light", estado);
  await page.goto("/shifts");
  const mas = page.getByRole("button", { name: "Más acciones" }).locator("visible=true").first();
  await mas.click();
  await expect(page.getByRole("button", { name: "No se presentó" }).locator("visible=true")).toBeVisible();

  estado.actual = { ...empezado, ...AVISADA };
  await page.reload();
  await mas.click();
  await expect(page.getByRole("button", { name: "Todavía no llegó" }).locator("visible=true")).toBeVisible();
  await expect(page.getByRole("button", { name: "No se presentó" }).locator("visible=true")).toHaveCount(0);

  // Dice «Todavía no llegó»: el aviso se borra y a la persona se le dan 30
  // minutos. En ese rato «No se presentó» sigue sin ofrecerse (antes, dos
  // toques seguidos la dejaban ausente).
  await page.route("**/api/v1/shifts/t1/decline-arrival", (r) => {
    estado.actual = {
      ...empezado,
      arrival_declined_at: AHORA_JUEVES.toISOString(),
      no_show_blocked_until: new Date(AHORA_JUEVES.getTime() + 30 * 60_000).toISOString(),
    };
    return r.fulfill(json(turno(estado.actual)));
  });
  await page.getByRole("button", { name: "Todavía no llegó" }).locator("visible=true").click();
  await expect(page.getByText("Tiene 30 minutos para marcar la llegada.")).toBeVisible();
  await mas.click();
  await expect(page.getByRole("link", { name: "Duplicar turno" }).locator("visible=true")).toBeVisible();
  await expect(page.getByRole("button", { name: "No se presentó" }).locator("visible=true")).toHaveCount(0);

  // Pasado ese rato, vuelve.
  estado.actual = { ...estado.actual, no_show_blocked_until: new Date(AHORA_JUEVES.getTime() - 60_000).toISOString() };
  await page.reload();
  await mas.click();
  await expect(page.getByRole("button", { name: "No se presentó" }).locator("visible=true")).toBeVisible();
});

for (const tema of ["light", "dark"] as const) {
test(`comercio · ${tema}: «Todavía no llegó» sin tiempo por delante deja el aviso para el equipo de Oído`, async ({ page }) => {
  const tarde = { ...AVISADA, start_at: isoEnDias(0, "09:50") };
  const estado = { actual: { ...tarde } as Record<string, unknown> };
  const pedidos = await conTurno(page, "comercio", tema, estado);
  // El servidor no borra el aviso: lo deja en revisión con lo que dijo el comercio.
  await page.route("**/api/v1/shifts/t1/decline-arrival", (r) => {
    pedidos.push({ ruta: "decline-arrival", body: r.request().postDataJSON() });
    estado.actual = { ...tarde, arrival_in_review: true, arrival_declined_at: AHORA_JUEVES.toISOString() };
    return r.fulfill(json(turno(estado.actual)));
  });
  await page.goto("/shifts");

  const mas = page.getByRole("button", { name: "Más acciones" }).locator("visible=true").first();
  await mas.click();
  await page.getByRole("button", { name: "Todavía no llegó" }).locator("visible=true").click();
  await expect(page.getByText("Anotado. Lo revisa el equipo de Oído.")).toBeVisible();
  await expect(
    page
      .getByText("Dijiste que todavía no había llegado: lo está revisando el equipo de Oído. Si llegó, tocá «Sí, llegó».")
      .locator("visible=true")
      .first(),
  ).toBeVisible();
  // Puede decir que sí, pero no repetir el «no» ni marcar la ausencia.
  await expect(page.getByRole("button", { name: "Sí, llegó" }).locator("visible=true")).toBeVisible();
  await captura(page, "llegada-comercio-dijo-que-no", tema, 390);
  await mas.click();
  await expect(page.getByRole("button", { name: "Todavía no llegó" }).locator("visible=true")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "No se presentó" }).locator("visible=true")).toHaveCount(0);
  expect(pedidos).toEqual([{ ruta: "decline-arrival", body: null }]);
});

test(`administración · ${tema}: si el comercio dijo que todavía no había llegado, la lista lo dice`, async ({ page }) => {
  await prepararGuardian(page, "admin", tema);
  await page.route("**/api/v1/admin/shift-problems", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/arrival-reviews", (r) =>
    r.fulfill(json(LLEGADAS_SIN_CONFIRMAR().map((l) => ({ ...l, declined_at: l.review_since })))),
  );
  await page.goto("/admin/problemas");

  const fila = page.getByTestId("llegada-sin-confirmar");
  await expect(fila.getByTestId("comercio-dijo-que-no")).toHaveText(
    /A las \d{2}:\d{2} el comercio dijo que todavía no había llegado\./,
  );
  await expect(fila).not.toContainText("El comercio no contestó.");
  await captura(page, "llegada-admin-dijo-que-no", tema, 390);
});
}

test("quien trabaja: el teléfono no encuentra la posición (con el permiso dado) y «Probar de nuevo» vuelve a intentar", async ({ page }) => {
  const estado = { actual: {} as Record<string, unknown> };
  const pedidos = await conTurno(page, "trabajador", "light", estado);
  // Acá sí va un doble de `navigator.geolocation`: el navegador de la prueba
  // no tiene cómo simular «con permiso pero sin señal».
  await page.addInitScript(() => {
    let intentos = 0;
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, falla: PositionErrorCallback) => {
          intentos += 1;
          (window as unknown as { __intentos: number }).__intentos = intentos;
          falla({ code: 2, message: "sin señal", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
        },
      },
    });
  });
  await page.goto("/my-shifts");

  await page.getByRole("button", { name: "Llegué" }).locator("visible=true").click();
  const hoja = page.getByRole("dialog", { name: "No encontramos tu ubicación" });
  await expect(hoja).toBeVisible();
  // El permiso está: no se le pide que lo active.
  await expect(hoja).not.toContainText("activá el permiso");

  // Cada toque puede pedir la posición más de una vez (con y sin precisión alta).
  const intentos = () => page.evaluate(() => (window as unknown as { __intentos: number }).__intentos);
  const antes = await intentos();
  expect(antes).toBeGreaterThan(0);
  await hoja.getByRole("button", { name: "Probar de nuevo" }).click();
  await expect.poll(intentos).toBeGreaterThan(antes);
  // Sigue sin ubicarse: la hoja vuelve, y nada salió al servidor.
  await expect(hoja).toBeVisible();
  expect(pedidos).toHaveLength(0);
});

test("quien trabaja: en revisión, la tarjeta dice que lo mira Oído y que no es una ausencia", async ({ page }) => {
  const estado = { actual: { ...AVISADA, start_at: isoEnDias(0, "09:30"), arrival_in_review: true } as Record<string, unknown> };
  await conTurno(page, "trabajador", "light", estado);
  await page.goto("/my-shifts");

  await expect(page.getByTestId("llegada-avisada").locator("visible=true")).toHaveText(
    "Avisaste que llegaste a las 11:58. Bar Lavalle no lo confirmó: lo está revisando el equipo de Oído. No te cuenta como ausencia.",
  );

  // Si el local dijo que todavía no la vio, se lo dice, y sigue sin ser una ausencia.
  estado.actual = { ...estado.actual, arrival_declined_at: isoEnDias(0, "11:45") };
  await page.reload();
  await expect(page.getByTestId("llegada-avisada").locator("visible=true")).toHaveText(
    "Avisaste que llegaste a las 11:58. Bar Lavalle dijo que todavía no te vio: lo está revisando el equipo de Oído. No te cuenta como ausencia.",
  );
});
