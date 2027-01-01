import { test, expect, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { blockExternalHosts, injectSession, isoDesdeJueves as isoEnDias, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Las reseñas se publican cuando calificaron los dos, o a los 14 días
 * (auditoría antes de la beta, S5; pedido de Abril del 2026-12-29).
 *
 * - Antes de enviar, la caja dice cuándo la va a ver la otra parte.
 * - Después de enviar, dice que todavía no se publicó.
 * - Con el plazo cerrado, dice que el turno quedó sin calificar (y en la
 *   compu no ofrece «Calificar»).
 *
 * Respuestas reales del backend (e2e/contrato). Capturas sólo a pedido
 * (CAPTURAS_DIR).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const AHORA = new Date(isoEnDias(0, "18:30"));
const TEMAS = ["light", "dark"] as const;
const ANCHOS = [390, 1280] as const;
const CASOS = ANCHOS.flatMap((ancho) => TEMAS.map((tema) => [tema, ancho] as const));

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

/** Un turno ya cerrado del comercio. `cierra`: en cuántos días cierra el
 * plazo para calificarlo (negativo: ya cerró). */
function turnoCerrado(cierra: number, o: Record<string, unknown> = {}) {
  const [turno] = deContrato("turnos_del_comercio_con_asignado", [{}]);
  return {
    ...turno,
    id: "c1",
    status: "finalizado",
    worker_name: "Lucía Pérez",
    start_at: isoEnDias(cierra - 14, "08:00"),
    end_at: isoEnDias(cierra - 14, "13:00"),
    review_closes_at: isoEnDias(cierra, "13:00"),
    // La llegada quedó marcada a horario: la caja no pregunta por ella.
    asks_arrival_at_close: false,
    arrival_on_time_at_close: true,
    my_review: null,
    ...o,
  };
}

async function panel(page: Page, turno: Record<string, unknown>) {
  const enviadas: unknown[] = [];
  await page.route("**/api/v1/reviews/shifts/*", (r) => {
    if (r.request().method() !== "POST") return r.fulfill(json([]));
    enviadas.push(r.request().postDataJSON());
    return r.fulfill(
      json(
        {
          id: "r1",
          shift_id: "c1",
          reviewer_user_id: "user-employer-1",
          reviewee_user_id: "u-9",
          rating: 5,
          comment: null,
          created_at: AHORA.toISOString(),
          // Recién enviada: todavía no se publicó.
          published_at: null,
          window_closes_at: turno.review_closes_at,
        },
        201
      )
    );
  });
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([turno])));
  await page.goto("/shifts");
  return enviadas;
}

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: la caja dice cuándo la ve la otra parte, antes y después de enviar`, async ({ page }) => {
    await base(page, tema, ancho);
    const enviadas = await panel(page, turnoCerrado(10));
    if (ancho >= 1024) {
      await page.getByRole("button", { name: /Calificar/ }).first().click();
    }
    const aviso = page.getByTestId("cuando-se-publica");
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText(/La otra parte la ve cuando también califique, o el \d{1,2}\/\d{1,2}, cuando cierra el plazo\./);
    await expect(aviso).toContainText("Una vez enviada, no se puede cambiar ni borrar.");
    await captura(page, "resena-antes-de-enviar", tema, ancho, ancho < 1024);

    await page.getByRole("button", { name: "5 estrellas" }).click();
    await page.getByRole("button", { name: "Enviar calificación" }).click();

    await expect(page.getByText("Tu calificación").first()).toBeVisible();
    const sinPublicar = page.getByTestId("resena-sin-publicar");
    await expect(sinPublicar).toBeVisible();
    await expect(sinPublicar).toContainText(/Todavía no se publicó: la otra parte la ve cuando también califique, o el \d{1,2}\/\d{1,2}, cuando cierra el plazo\./);
    expect(enviadas).toEqual([{ rating: 5, comment: null }]);
    await captura(page, "resena-sin-publicar", tema, ancho, ancho < 1024);
  });
}

for (const [tema, ancho] of CASOS) {
  test(`${tema} ${ancho}: con el plazo cerrado, el turno queda sin calificar y no se ofrece calificarlo`, async ({ page }) => {
    await base(page, tema, ancho);
    await panel(page, turnoCerrado(-1));
    await expect(page.getByText("Lucía Pérez").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar calificación" })).toHaveCount(0);
    await expect(page.getByTestId("cuando-se-publica")).toHaveCount(0);
    if (ancho >= 1024) {
      // En la compu la fila no ofrece «Calificar».
      await expect(page.getByRole("button", { name: /Calificar/ })).toHaveCount(0);
    } else {
      await expect(page.getByTestId("plazo-para-calificar-cerrado")).toContainText(
        "Quedó sin calificar: el plazo cierra a los 14 días de terminado el turno."
      );
    }
    await captura(page, "resena-plazo-cerrado", tema, ancho, ancho < 1024);
  });
}

for (const ancho of ANCHOS) {
  test(`${ancho}: con el plazo cerrado y sin llegada marcada, «¿Llegó a horario?» se responde igual`, async ({ page }) => {
    await base(page, "light", ancho);
    const turno = turnoCerrado(-1, { check_in_at: null, asks_arrival_at_close: true, arrival_on_time_at_close: null });
    const respuestas: unknown[] = [];
    await page.route("**/api/v1/shifts/c1/arrival-at-close", (r) => {
      respuestas.push(r.request().postDataJSON());
      return r.fulfill(json({ ...turno, asks_arrival_at_close: false, arrival_on_time_at_close: true }));
    });
    await panel(page, turno);
    if (ancho >= 1024) {
      // La fila no ofrece «Calificar»: ofrece responder por la llegada.
      await expect(page.getByRole("button", { name: /Calificar/ })).toHaveCount(0);
      await page.getByRole("button", { name: "¿Llegó a horario?" }).first().click();
    }
    await expect(page.getByTestId("plazo-para-calificar-cerrado")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar calificación" })).toHaveCount(0);
    const pregunta = page.getByTestId("pregunta-llegada");
    await pregunta.getByRole("button", { name: "Sí" }).click();
    await captura(page, "resena-plazo-cerrado-llegada", "light", ancho, ancho < 1024);
    await page.getByRole("button", { name: "Guardar respuesta" }).click();
    await expect(pregunta).toHaveCount(0);
    expect(respuestas).toEqual([{ on_time: true }]);
  });
}

test("una reseña ya publicada no lleva el aviso de «todavía no se publicó»", async ({ page }) => {
  await base(page, "light", 390);
  await panel(
    page,
    turnoCerrado(10, {
      my_review: { rating: 4, comment: null, comment_hidden: false, published_at: AHORA.toISOString(), window_closes_at: isoEnDias(10, "13:00") },
    })
  );
  await expect(page.getByText("Tu calificación").first()).toBeVisible();
  await expect(page.getByTestId("resena-sin-publicar")).toHaveCount(0);
});
