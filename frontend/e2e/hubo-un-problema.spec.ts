import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { prepararGuardian, type Rol } from "./guardian-mocks";
import { AHORA_JUEVES, isoDesdeJueves as isoEnDias } from "./mocks";

/**
 * «Hubo un problema» (ADR-0057): cualquiera de las dos partes avisa que un
 * turno salió mal antes de que se cierre solo; el turno queda en pausa y lo
 * resuelve la administración. Acá va el recorrido en la pantalla de cada
 * parte; las reglas (quién puede, cuándo, qué cambia cada resultado) son del
 * servidor (`backend/tests/test_hubo_un_problema.py`).
 *
 * La base es la API simulada del guardián (respuestas reales del backend) con
 * las rutas de cada caso encima. Capturas sólo a pedido (CAPTURAS_DIR).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

// Jueves 19/11/2026 al mediodía: el turno empezó a las 8 y termina a las 16.
const EN_MARCHA = {
  id: "t1",
  company_name: "Bar Lavalle",
  position: "mozo",
  status: "check_in",
  worker_profile_id: "wp-1",
  worker_name: "Ana Gómez",
  start_at: isoEnDias(0, "08:00"),
  end_at: isoEnDias(0, "16:00"),
  check_in_at: isoEnDias(0, "07:55"),
  can_report_problem: true,
  problem_open: false,
};
const EN_PAUSA = (avisa: "persona" | "comercio") => ({
  can_report_problem: false,
  problem_open: true,
  problem_reported_by: avisa,
  problem_reported_at: AHORA_JUEVES.toISOString(),
});
const turno = (o: Record<string, unknown> = {}) => deContrato("turnos_asignados_trabajador", [{ ...EN_MARCHA, ...o }])[0];

// Con un menú o un diálogo abierto va sólo lo que se ve: con la captura de
// página entera, en la compu se cerraban y el paso siguiente no los encontraba.
const captura = async (page: Page, nombre: string, tema: string, ancho: number, fullPage = true) => {
  if (process.env.CAPTURAS_DIR) await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/${nombre}-${tema}-${ancho}.png`, fullPage });
};

type Aviso = { body: unknown; key: string | undefined };

/** La pantalla de una de las dos partes con un turno, y el aviso que cambia su estado. */
async function conTurno(page: Page, rol: Rol, tema: "light" | "dark", estado: { actual: Record<string, unknown> }) {
  const avisos: Aviso[] = [];
  await page.clock.setFixedTime(AHORA_JUEVES);
  await prepararGuardian(page, rol, tema);
  // Las rutas del caso van después: Playwright resuelve la última registrada.
  await page.route(/\/api\/v1\/shifts\/(mine|me)$/, (r) => r.fulfill(json([turno(estado.actual)])));
  await page.route("**/api/v1/shifts/t1/problem", (r) => {
    avisos.push({ body: r.request().postDataJSON(), key: r.request().headers()["idempotency-key"] });
    estado.actual = EN_PAUSA(rol === "comercio" ? "comercio" : "persona");
    return r.fulfill(json(turno(estado.actual)));
  });
  return avisos;
}

const COMBOS = (["light", "dark"] as const).flatMap((tema) => ([390, 1280] as const).map((ancho) => [tema, ancho] as const));

for (const [tema, ancho] of COMBOS) {
  test(`quien trabaja · ${tema} ${ancho}: avisa desde Mis turnos y el turno queda en pausa`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const estado = { actual: {} as Record<string, unknown> };
    const avisos = await conTurno(page, "trabajador", tema, estado);
    await page.goto("/my-shifts");

    // Con el botón a la vista, el enlace viejo a Soporte no se repite.
    const boton = page.getByRole("button", { name: "Hubo un problema" }).locator("visible=true");
    await expect(boton).toBeVisible();
    await expect(page.getByRole("link", { name: "Reportar un problema" }).locator("visible=true")).toHaveCount(0);
    // Sólo lo que se ve, con el botón en pantalla: en la página entera la
    // barra de abajo lo tapa.
    await boton.scrollIntoViewIfNeeded();
    await captura(page, "problema-persona-boton", tema, ancho, false);

    await boton.click();
    const dialogo = page.getByRole("dialog", { name: "¿Qué pasó en este turno?" });
    await expect(dialogo).toBeVisible();
    // Dice qué pasa con el turno y qué le llega al comercio.
    await expect(dialogo).toContainText("queda en pausa hasta que Oído lo revise");
    await expect(dialogo).toContainText("Al comercio le avisamos que hay un aviso, sin lo que escribas acá");
    // Los motivos son los de la persona: no se le ofrece «Se fue antes de terminar».
    await expect(dialogo.getByRole("radio")).toHaveCount(4);
    await expect(dialogo.getByRole("radio", { name: "Se fue antes de terminar" })).toHaveCount(0);

    // Sin motivo no sale ningún pedido.
    await dialogo.getByRole("button", { name: "Avisar a Oído" }).click();
    await expect(dialogo.getByRole("alert")).toHaveText("Elegí qué pasó.");
    expect(avisos).toHaveLength(0);

    await dialogo.getByRole("radio", { name: "Me mandaron a casa antes de terminar" }).check();
    await dialogo.getByRole("textbox").fill("A las dos horas me dijeron que no había gente.");
    await captura(page, "problema-persona-dialogo", tema, ancho, false);
    await dialogo.getByRole("button", { name: "Avisar a Oído" }).click();

    const pausa = page.getByTestId("problema-en-pausa").locator("visible=true");
    await expect(pausa).toBeVisible();
    await expect(pausa).toContainText("Avisaste que hubo un problema");
    await expect(pausa).toContainText("no se cierra ni cambia la reputación de nadie hasta que Oído lo revise");
    await expect(pausa.getByRole("link", { name: "Ver mi consulta en Soporte" })).toHaveAttribute("href", "/support");
    await expect(dialogo).toBeHidden();
    await expect(page.getByRole("button", { name: "Hubo un problema" }).locator("visible=true")).toHaveCount(0);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].body).toEqual({ reason: "me_mandaron_antes", detail: "A las dos horas me dijeron que no había gente." });
    expect(avisos[0].key).toBeTruthy();
    await captura(page, "problema-persona-pausa", tema, ancho);
  });

  test(`comercio · ${tema} ${ancho}: avisa desde «Más» y el turno queda en pausa, sin «Cerrar turno»`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const estado = { actual: { status: "check_out", check_out_at: isoEnDias(0, "11:30") } as Record<string, unknown> };
    const avisos = await conTurno(page, "comercio", tema, estado);
    await page.route("**/api/v1/shifts/t1/problem", (r) => {
      avisos.push({ body: r.request().postDataJSON(), key: r.request().headers()["idempotency-key"] });
      estado.actual = { status: "check_out", check_out_at: isoEnDias(0, "11:30"), ...EN_PAUSA("comercio") };
      return r.fulfill(json(turno(estado.actual)));
    });
    await page.goto("/shifts");

    await expect(page.getByRole("button", { name: "Cerrar turno" }).locator("visible=true")).toBeVisible();
    await page.getByRole("button", { name: "Más acciones" }).locator("visible=true").first().click();
    await captura(page, "problema-comercio-menu", tema, ancho, false);
    await page.getByRole("button", { name: "Hubo un problema" }).locator("visible=true").click();

    const dialogo = page.getByRole("dialog", { name: "¿Qué pasó en este turno?" });
    await expect(dialogo).toContainText("A la persona le avisamos que hay un aviso, sin lo que escribas acá");
    await expect(dialogo.getByRole("radio", { name: "Me mandaron a casa antes de terminar" })).toHaveCount(0);
    await dialogo.getByRole("radio", { name: "Se fue antes de terminar" }).check();
    await captura(page, "problema-comercio-dialogo", tema, ancho, false);
    await dialogo.getByRole("button", { name: "Avisar a Oído" }).click();

    // En el celular lo dice la caja; en la compu, la línea de la fila.
    await expect(page.getByText(/avisaste que hubo un problema/i).locator("visible=true").first()).toBeVisible();
    await expect(dialogo).toBeHidden();
    // En pausa no se cierra ni se cancela a mano: el servidor lo rechazaría.
    await expect(page.getByRole("button", { name: "Cerrar turno" }).locator("visible=true")).toHaveCount(0);
    await expect(page.getByText(/se cierra solo/).locator("visible=true")).toHaveCount(0);
    await page.getByRole("button", { name: "Más acciones" }).locator("visible=true").first().click();
    await expect(page.getByRole("button", { name: "Cancelar turno" }).locator("visible=true")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Hubo un problema" }).locator("visible=true")).toHaveCount(0);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].body).toEqual({ reason: "se_fue_antes", detail: "" });
    await page.keyboard.press("Escape");
    // «Para atender» (la compu) ya no pide cerrarlo.
    await expect(page.getByText(/Cerrá el turno/)).toHaveCount(0);
    await captura(page, "problema-comercio-pausa", tema, ancho);
  });

  test(`administración · ${tema} ${ancho}: «Hoy» avisa del turno en pausa y se resuelve con confirmación`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const resueltos: unknown[] = [];
    await prepararGuardian(page, "admin", tema);
    await page.route("**/api/v1/admin/today", (r) =>
      r.fulfill(json({ urgent_uncovered: 0, no_shows_today: 0, open_problems: resueltos.length ? 0 : 1 })),
    );
    // Sin resolver contesta el guardián (un aviso); resuelto, la lista queda vacía.
    await page.route("**/api/v1/admin/shift-problems", (r) => (resueltos.length ? r.fulfill(json([])) : r.fallback()));
    // Acá no hay llegadas avisadas sin confirmar (ADR-0061): con alguna, la pantalla no dice «no hay nada».
    await page.route("**/api/v1/admin/arrival-reviews", (r) => r.fulfill(json([])));
    await page.route("**/api/v1/admin/shift-problems/c7/resolve", (r) => {
      resueltos.push(r.request().postDataJSON());
      return r.fulfill({ status: 204 });
    });

    await page.goto("/admin");
    const aviso = page.getByTestId("problemas-en-turnos");
    // En el celular es un renglón con su motivo abajo; en la compu, una frase.
    await expect(aviso).toContainText(
      ancho < 768 ? "1 turno en pausa Avisaron un problema" : "Hay 1 turno en pausa porque avisaron un problema.",
    );
    await captura(page, "problema-admin-hoy", tema, ancho);
    await aviso.getByRole("link", { name: "Resolver" }).click();
    await expect(page).toHaveURL("/admin/problemas");

    const fila = page.getByTestId("problema-en-turno");
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText("Ana Gómez en Bar Lavalle");
    await expect(fila).toContainText("Avisó quien lo trabajó");
    await expect(fila).toContainText("Me mandaron a casa antes de terminar.");
    await expect(fila).toContainText("(la marcó el comercio)");
    await expect(fila.getByRole("link", { name: "Leer la consulta de quien avisó" })).toHaveAttribute("href", "/support/t1");
    // Las cuatro salidas, ninguna destacada.
    await expect(fila.getByRole("group", { name: "Cómo cerrarlo" }).getByRole("button")).toHaveText([
      "Se trabajó",
      "Se trabajó una parte",
      "La persona se fue o no trabajó",
      "El comercio no la dejó trabajar",
    ]);
    await captura(page, "problema-admin-lista", tema, ancho);

    // Volver no resuelve nada.
    await fila.getByRole("button", { name: "El comercio no la dejó trabajar" }).click();
    const confirmar = page.getByRole("dialog", { name: "¿Cerrarlo como «El comercio no la dejó trabajar»?" });
    await expect(confirmar).toContainText("No se puede deshacer.");
    await expect(confirmar).toHaveCSS("opacity", "1"); // terminó de entrar
    await captura(page, "problema-admin-confirmar", tema, ancho, false);
    await confirmar.getByRole("button", { name: "Volver" }).click();
    await expect(confirmar).toBeHidden();
    expect(resueltos).toHaveLength(0);

    await fila.getByRole("button", { name: "Se trabajó una parte" }).click();
    await page.getByRole("dialog", { name: "¿Cerrarlo como «Se trabajó una parte»?" }).getByRole("button", { name: "Sí, cerrarlo así" }).click();
    await expect(page.getByText("No hay turnos en pausa").locator("visible=true")).toBeVisible();
    expect(resueltos).toEqual([{ resolution: "parcial" }]);
    await captura(page, "problema-admin-vacia", tema, ancho);
  });
}

test("quien trabaja: si avisó el comercio, la pausa la invita a contar su versión por Soporte", async ({ page }) => {
  const estado = { actual: { status: "check_out", check_out_at: isoEnDias(0, "11:30"), ...EN_PAUSA("comercio") } as Record<string, unknown> };
  await conTurno(page, "trabajador", "light", estado);
  await page.goto("/my-shifts");

  const pausa = page.getByTestId("problema-en-pausa").locator("visible=true");
  await expect(pausa).toContainText("Bar Lavalle avisó que hubo un problema");
  await expect(pausa.getByRole("link", { name: "Contar mi versión en Soporte" })).toHaveAttribute(
    "href",
    "/support?categoria=turno&turno=t1",
  );
  // En pausa no promete que «se cierra solo» ni ofrece avisar de nuevo.
  await expect(page.getByText(/se cierra solo/).locator("visible=true")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hubo un problema" }).locator("visible=true")).toHaveCount(0);
});

test("comercio: si avisó la persona, lo dice con su nombre y no deja cerrar el turno", async ({ page }) => {
  const estado = { actual: { status: "check_out", check_out_at: isoEnDias(0, "11:30"), ...EN_PAUSA("persona") } as Record<string, unknown> };
  await conTurno(page, "comercio", "light", estado);
  await page.goto("/shifts");

  const pausa = page.getByTestId("problema-en-pausa").locator("visible=true");
  await expect(pausa).toContainText("Ana avisó que hubo un problema");
  await expect(pausa.getByRole("link", { name: "Contar mi versión en Soporte" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar turno" }).locator("visible=true")).toHaveCount(0);
});

test("comercio en la compu: «Para atender» lo lleva a contar su versión, no a cerrar el turno", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  const estado = { actual: { status: "check_out", check_out_at: isoEnDias(0, "11:30"), ...EN_PAUSA("persona") } as Record<string, unknown> };
  await conTurno(page, "comercio", "light", estado);
  await page.goto("/shifts");

  const atender = page.getByTestId("panel-para-atender");
  await expect(atender.getByRole("link", { name: /Ana avisó un problema: contá tu versión/ })).toHaveAttribute(
    "href",
    "/support?categoria=turno&turno=t1",
  );
  await expect(atender).not.toContainText("Cerrá el turno");
  await expect(page.getByText("En pausa: Ana avisó que hubo un problema y Oído lo está revisando.").locator("visible=true").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar turno" }).locator("visible=true")).toHaveCount(0);
});

test("un turno sin la llegada marcada no ofrece «Hubo un problema»", async ({ page }) => {
  const estado = { actual: { status: "confirmado", check_in_at: null, can_report_problem: false } as Record<string, unknown> };
  await conTurno(page, "trabajador", "light", estado);
  await page.goto("/my-shifts");

  await expect(page.getByText("Bar Lavalle").locator("visible=true").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Hubo un problema" })).toHaveCount(0);
  // Sigue estando la salida de siempre.
  await expect(page.getByRole("link", { name: "Reportar un problema" }).locator("visible=true").first()).toBeVisible();
});

test("administración: el registro dice quién resolvió un aviso y con qué resultado", async ({ page }) => {
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/admin/actions**", (r) =>
    r.fulfill(
      json([
        {
          id: "a1",
          created_at: "2026-12-26T15:00:00Z",
          admin_user_id: "u9",
          admin_name: "Julieta",
          action: "resolver_problema",
          target_type: "shift",
          target_id: "c7",
          target_name: null,
          reason: "persona_se_fue",
        },
      ]),
    ),
  );
  await page.goto("/admin/registro");

  await expect(page.getByText("resolvió el aviso de problema de un turno")).toBeVisible();
  await expect(page.getByText("Resultado: La persona se fue o no trabajó")).toBeVisible();
});
