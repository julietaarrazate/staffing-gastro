import { test, expect, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { blockExternalHosts, injectSession, isoDesdeJueves as isoEnDias, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Puntualidad sin llegada marcada (ADR-0047) y uso del plan al completar
 * (ADR-0048), pedido de Julieta del 2026-12-20:
 *
 * - Con menos de 3 turnos que cuentan, la ficha dice «puntualidad: sin datos
 *   todavía» en vez de un porcentaje.
 * - Al calificar un turno cerrado sin llegada marcada, el comercio puede
 *   responder «¿Llegó a horario?» en la misma caja de la reseña.
 * - «Mi plan» cuenta turnos completados, no publicados.
 *
 * Respuestas reales del backend (e2e/contrato). Capturas sólo a pedido
 * (CAPTURAS_DIR).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const AHORA = new Date(isoEnDias(0, "18:30"));
const TEMAS = ["light", "dark"] as const;
const ANCHOS = [390, 1280] as const;
const CASOS = ANCHOS.flatMap((ancho) => TEMAS.map((tema) => [tema, ancho] as const));

// `fullPage: false` donde la captura de página entera cambia el alto de la
// ventana y el panel de la compu se vuelve a armar (cerraría la caja abierta).
const captura = async (page: Page, nombre: string, tema: string, ancho: number, fullPage = true) => {
  if (process.env.CAPTURAS_DIR) await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/${nombre}-${tema}-${ancho}.png`, fullPage });
};

async function base(page: Page, tema: "light" | "dark", ancho: number) {
  await page.setViewportSize({ width: ancho, height: ancho >= 1024 ? 900 : 844 });
  await setTheme(page, tema);
  await page.clock.setFixedTime(AHORA);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, "auth_me_employer", { full_name: "Comercio Demo" }));
}

const TRABAJADORA = {
  id: "wp-1",
  user_id: "u-9",
  full_name: "Vera Mozo",
  photo_url: null,
  birth_date: null,
  age: 29,
  city: "Palermo, CABA",
  bio: null,
  latitude: null,
  longitude: null,
  skills: ["mozo"],
  years_experience: 2,
  languages: [],
  certifications: [],
  cv_url: null,
  cv_filename: null,
  cv_kind: null,
  is_available: true,
  rating: 4.6,
  events_completed: 5,
  punctuality_rate: 0,
  punctuality_samples: 2,
  cancellations: 0,
  no_shows: 0,
  badges: [],
  level: "bronce",
  identidad_verificada: true,
};

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: con menos de 3 turnos que cuentan, la ficha dice «sin datos todavía», no un porcentaje`, async ({ page }) => {
    await base(page, tema, ancho);
    await page.route("**/api/v1/reviews/workers/*", (r) => r.fulfill(json([])));
    await page.route("**/api/v1/favorites/**", (r) => r.fulfill(json({ is_favorite: false })));
    await page.route("**/api/v1/workers/wp-*", (r) => r.fulfill(json(TRABAJADORA)));
    await page.goto("/workers/wp-1");
    await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
    // En el celular, al lado de los turnos hechos; en la compu, en su casilla
    // de indicadores («Sin datos» / «de puntualidad todavía»).
    if (ancho < 1024) {
      await expect(page.getByText("puntualidad: sin datos todavía").first()).toBeVisible();
    } else {
      await expect(page.getByText("de puntualidad todavía").first()).toBeVisible();
    }
    await expect(page.locator("main")).not.toContainText(/puntualidad \d+%/);
    await captura(page, "ficha-puntualidad-sin-datos", tema, ancho);
  });
}

test("con 3 o más turnos que cuentan, el porcentaje vuelve", async ({ page }) => {
  await base(page, "light", 390);
  await page.route("**/api/v1/reviews/workers/*", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/favorites/**", (r) => r.fulfill(json({ is_favorite: false })));
  await page.route("**/api/v1/workers/wp-*", (r) =>
    r.fulfill(json({ ...TRABAJADORA, punctuality_rate: 0.75, punctuality_samples: 4 }))
  );
  await page.goto("/workers/wp-1");
  await expect(page.getByText(/puntualidad 75%/).first()).toBeVisible();
  await expect(page.getByText("puntualidad: sin datos todavía")).toHaveCount(0);
});

function turnoCerrado(o: Record<string, unknown> = {}) {
  const [turno] = deContrato("turnos_del_comercio_con_asignado", [{}]);
  return {
    ...turno,
    id: "c1",
    status: "finalizado",
    worker_name: "Lucía Pérez",
    start_at: isoEnDias(0, "08:00"),
    end_at: isoEnDias(0, "13:00"),
    check_in_at: null,
    asks_arrival_at_close: true,
    arrival_on_time_at_close: null,
    ...o,
  };
}

async function panelConTurnoCerrado(page: Page, turno: Record<string, unknown>) {
  const pedidos: { url: string; body: unknown }[] = [];
  await page.route("**/api/v1/reviews/shifts/*", (r) => {
    if (r.request().method() === "POST") {
      pedidos.push({ url: new URL(r.request().url()).pathname, body: r.request().postDataJSON() });
      return r.fulfill(
        json({ id: "r1", shift_id: "c1", reviewer_user_id: "user-employer-1", reviewee_user_id: "u-9", rating: 5, comment: null, created_at: AHORA.toISOString() }, 201)
      );
    }
    return r.fulfill(json([]));
  });
  await page.route("**/api/v1/shifts/c1/arrival-at-close", (r) => {
    pedidos.push({ url: new URL(r.request().url()).pathname, body: r.request().postDataJSON() });
    return r.fulfill(json({ ...turno, asks_arrival_at_close: false, arrival_on_time_at_close: true }));
  });
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([turno])));
  await page.goto("/shifts");
  return pedidos;
}

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: sin llegada marcada, la reseña pregunta «¿Llegó a horario?» y la respuesta se manda con ella`, async ({ page }) => {
    await base(page, tema, ancho);
    const pedidos = await panelConTurnoCerrado(page, turnoCerrado());
    if (ancho >= 1024) {
      await page.getByRole("button", { name: /Calificar/ }).first().click();
    }
    const pregunta = page.getByTestId("pregunta-llegada");
    await expect(pregunta).toBeVisible();
    await expect(pregunta).toContainText("¿Llegó a horario?");
    await expect(pregunta).toContainText("Si no respondés, este turno no cuenta para su puntualidad.");
    await page.getByRole("button", { name: "5 estrellas" }).click();
    await pregunta.getByRole("button", { name: "Sí" }).click();
    await expect(pregunta.getByRole("button", { name: "Sí" })).toHaveAttribute("aria-pressed", "true");
    await captura(page, "resena-llegada", tema, ancho, ancho < 1024);

    await page.getByRole("button", { name: "Enviar calificación" }).click();
    await expect(page.getByText("Tu calificación").first()).toBeVisible();
    expect(pedidos).toEqual([
      { url: "/api/v1/reviews/shifts/c1", body: { rating: 5, comment: null } },
      { url: "/api/v1/shifts/c1/arrival-at-close", body: { on_time: true } },
    ]);
  });
}

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: con la llegada marcada tarde, la reseña dice cuántos minutos y pregunta igual`, async ({ page }) => {
    await base(page, tema, ancho);
    const pedidos = await panelConTurnoCerrado(
      page,
      turnoCerrado({ check_in_at: isoEnDias(0, "08:20"), arrival_late_minutes: 20 })
    );
    if (ancho >= 1024) {
      await page.getByRole("button", { name: /Calificar/ }).first().click();
    }
    const pregunta = page.getByTestId("pregunta-llegada");
    await expect(pregunta).toContainText("Marcó la llegada 20 min tarde. ¿Llegó a horario?");
    await expect(pregunta).toContainText("Si no respondés, queda como llegada tarde.");
    await page.getByRole("button", { name: "5 estrellas" }).click();
    await pregunta.getByRole("button", { name: "Sí" }).click();
    await captura(page, "resena-llegada-tarde", tema, ancho, ancho < 1024);
    await page.getByRole("button", { name: "Enviar calificación" }).click();
    await expect(page.getByText("Tu calificación").first()).toBeVisible();
    expect(pedidos[1]).toEqual({ url: "/api/v1/shifts/c1/arrival-at-close", body: { on_time: true } });
  });
}

/**
 * El contraste que se ve entre la letra y lo pintado detrás. El elegido se
 * rellena con un degradado (`--suave-elegido`): se mide contra cada uno de sus
 * colores, encima de los fondos de sus contenedores, y vale el peor.
 */
function contrasteVisto(el: Element): number {
  const lienzo = document.createElement("canvas");
  lienzo.width = lienzo.height = 1;
  const ctx = lienzo.getContext("2d", { willReadFrequently: true })!;
  const luz = (capas: string[]) => {
    for (const color of ["#ffffff", ...capas]) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const fondos: string[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) fondos.unshift(getComputedStyle(n).backgroundColor);
  const degradado = getComputedStyle(el).backgroundImage.match(/rgba?\([^)]*\)/g);
  const letra = getComputedStyle(el).color;
  return Math.min(
    ...(degradado ?? ["transparent"]).map((relleno) => {
      const fondo = luz([...fondos, relleno]);
      const tinta = luz([...fondos, relleno, letra]);
      return (Math.max(tinta, fondo) + 0.05) / (Math.min(tinta, fondo) + 0.05);
    })
  );
}

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: en «¿Llegó a horario?», la opción elegida se lee (4,5:1)`, async ({ page }) => {
    await base(page, tema, ancho);
    await panelConTurnoCerrado(page, turnoCerrado());
    if (ancho >= 1024) {
      await page.getByRole("button", { name: /Calificar/ }).first().click();
    }
    const pregunta = page.getByTestId("pregunta-llegada");
    for (const rotulo of ["Sí", "No"]) {
      const opcion = pregunta.getByRole("button", { name: rotulo });
      await opcion.click();
      await expect(opcion).toHaveAttribute("aria-pressed", "true");
      // El fondo cambia con una transición corta: se espera a que termine.
      await expect.poll(() => opcion.evaluate(contrasteVisto), { message: rotulo }).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("con la llegada marcada a horario, la reseña no pregunta", async ({ page }) => {
  await base(page, "light", 390);
  await panelConTurnoCerrado(page, turnoCerrado({ asks_arrival_at_close: false, check_in_at: isoEnDias(0, "07:55") }));
  await expect(page.getByText("Calificar este turno").first()).toBeVisible();
  await expect(page.getByTestId("pregunta-llegada")).toHaveCount(0);
});

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: «Mi plan» cuenta turnos completados este mes`, async ({ page }) => {
    await base(page, tema, ancho);
    await page.route("**/api/v1/subscription", (r) =>
      r.fulfill(json(deContrato("suscripcion_comercio", { limite_exigido: true, max_turnos_mes: 5, turnos_usados_mes: 2 })))
    );
    await page.route("**/api/v1/subscription/plans", (r) => r.fulfill(json(deContrato("planes"))));
    await page.goto("/subscription");
    await expect(page.getByRole("heading", { level: 2, name: "Planes disponibles" })).toBeVisible();
    await expect(page.locator("main")).toContainText("de 5 turnos completados este mes");
    await expect(page.locator("main")).toContainText("Hasta 5 turnos completados por mes");
    await expect(page.locator("main")).not.toContainText("turnos usados");
    await captura(page, "mi-plan-completados", tema, ancho);
  });
}
