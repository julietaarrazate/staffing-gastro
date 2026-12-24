import { test, expect, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import {
  AHORA_JUEVES,
  blockExternalHosts,
  confirmarEleccion,
  injectSession,
  isoDesdeJueves,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";

/**
 * Ningún turno queda trabado (ADR-0053, 2026-12-23): quien se elige tiene un
 * plazo para confirmar y el comercio puede elegir a otra persona; la salida que
 * nadie marcó se marca desde cualquier lado, de los dos lados; un turno ya
 * trabajado no se cancela; y elegir a alguien pregunta antes. Se mira en el
 * celular y en la compu. Reloj fijo: jueves 19/11/2026, 12:00. Con
 * CAPTURAS=<carpeta> guarda además las capturas en los dos temas.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const a = isoDesdeJueves;
const CAPTURAS = process.env.CAPTURAS;
const TAMANOS = [
  { nombre: "celular", width: 390, height: 844 },
  { nombre: "compu", width: 1280, height: 900 },
] as const;
type Tamano = (typeof TAMANOS)[number];

/** Una captura en cada tema de la pantalla ya armada. */
async function captura(page: Page, nombre: string, tam: Tamano) {
  if (!CAPTURAS) return;
  for (const tema of ["light", "dark"] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), tema);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${CAPTURAS}/${nombre}_${tam.nombre}_${tema}.png` });
  }
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
}

const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

async function base(page: Page, tam: Tamano, rol: "worker" | "employer") {
  await page.setViewportSize({ width: tam.width, height: tam.height });
  await page.clock.setFixedTime(AHORA_JUEVES);
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.fulfill(json({ detail: "sin simular" }, 500))));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => fulfillContrato(r, rol === "worker" ? "auth_me_worker" : "auth_me_employer"));
}

// ---------------------------------------------------------------------------
// El comercio
// ---------------------------------------------------------------------------

const deHoy = { start_at: a(0, "20:00"), end_at: a(1, "01:00") };
/** Terminó hace una hora y nadie marcó la salida. */
const yaTermino = { start_at: a(0, "06:00"), end_at: a(0, "11:00"), check_in_at: a(0, "05:58") };
/** El domingo a la noche (mirado el jueves, es de otra semana), cancelado con la persona ya en el local. */
const delDomingo = { status: "cancelado", start_at: a(-4, "21:00"), end_at: a(-3, "02:00"), check_in_at: a(-4, "20:58") };

/** Como lo manda `GET /shifts/me` (con el nombre de la persona). */
const delPanel = (o: Record<string, unknown>) =>
  deContrato("turnos_del_comercio_con_asignado", [{ id: "shift-1", worker_name: "Ana Pérez", confirm_by: null, ...deHoy, ...o }])[0];
/** Como lo manda `GET /shifts/{id}` (sin el nombre de la persona). */
const detalle = (o: Record<string, unknown>) => deContrato("turno_asignado_comercio", { worker_name: null, confirm_by: null, ...deHoy, ...o });

const ANA = { application_id: "app-1", worker_profile_id: "worker-profile-1", full_name: "Ana Pérez", rating: 4.8, events_completed: 12, punctuality_rate: 0.95, identidad_verificada: true };
const BRUNO = { application_id: "app-2", worker_profile_id: "worker-profile-2", full_name: "Bruno Díaz", rating: 4.5, events_completed: 6, punctuality_rate: 0.9, identidad_verificada: true };
const CLARA = { application_id: "app-3", worker_profile_id: "worker-profile-3", full_name: "Clara Sosa", rating: 4.2, events_completed: 3, punctuality_rate: 0.9, identidad_verificada: true };
const postulantes = (...filas: Record<string, unknown>[]) => deContrato("postulantes", filas);

async function candidatos(page: Page, tam: Tamano, turno: () => unknown, lista: () => unknown[]) {
  await base(page, tam, "employer");
  await page.route("**/api/v1/shifts/shift-1", (r) => r.fulfill(json(turno())));
  await page.route("**/api/v1/shifts/me**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/applications/shifts/shift-1", (r) => r.fulfill(json(lista())));
  await page.route(/\/api\/v1\/workers\/worker-profile-\d$/, (r) => r.fulfill(json(deContrato("perfil_trabajador"))));
}

async function panel(page: Page, tam: Tamano, turnos: () => unknown[]) {
  await base(page, tam, "employer");
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos())));
  await page.route(/\/api\/v1\/workers\/worker-profile-\d$/, (r) => r.fulfill(json(deContrato("perfil_trabajador"))));
}

for (const tam of TAMANOS) {
  test.describe(tam.nombre, () => {
    test("elegir pregunta antes: «Volver» o un doble toque no eligen a nadie; «Sí» dice hasta cuándo puede confirmar", async ({ page }) => {
      const publicado = detalle({ status: "publicado", worker_profile_id: null });
      await candidatos(page, tam, () => publicado, () => postulantes(ANA, BRUNO));
      const pedidos: unknown[] = [];
      await page.route("**/api/v1/shifts/shift-1/assign", (r) => {
        pedidos.push(r.request().postDataJSON());
        return r.fulfill(json(detalle({ status: "asignado", confirm_by: a(0, "13:00") })));
      });
      await page.goto("/shifts/shift-1/candidates");
      const elegir = page.getByRole("button", { name: "Elegir a Ana", exact: true });
      await elegir.dblclick();
      const pregunta = page.getByRole("dialog", { name: "¿Elegís a Ana?" });
      await expect(pregunta).toBeVisible();
      await expect(pregunta).toContainText("Le avisamos ahora y tiene 1 hora para confirmar.");
      await expect(pregunta).toContainText("Si no contesta a tiempo, vuelve a buscar personal y te avisamos.");
      await expect(pregunta.getByRole("button", { name: "Sí, elegir a Ana" })).toBeEnabled();
      expect(pedidos).toEqual([]);
      await sinScrollLateral(page);
      await captura(page, "elegir-pregunta", tam);

      await pregunta.getByRole("button", { name: "Volver" }).click();
      await expect(pregunta).toBeHidden();
      expect(pedidos).toEqual([]);

      await elegir.click();
      await confirmarEleccion(page, "Ana");
      await expect(page.getByTestId("oido-elegido")).toContainText("Ya le avisamos: tiene hasta hoy a las 13:00 para confirmar.");
      expect(pedidos).toEqual([{ worker_profile_id: "worker-profile-1" }]);
      await captura(page, "elegir-oido", tam);
    });

    test("quien se ofreció para ya, también desde Recomendados: se acepta y queda confirmada en el momento", async ({ page }) => {
      const publicado = detalle({ status: "publicado", worker_profile_id: null });
      await candidatos(page, tam, () => publicado, () => postulantes({ ...BRUNO, se_ofrecio_para_ya: true }));
      const recomendada = (o: Record<string, unknown>) => ({ falta_verificar: false, identidad_verificada: true, ...o });
      await page.route("**/api/v1/shifts/shift-1/candidates", (r) =>
        r.fulfill(
          json(
            deContrato("candidatos_recomendados", [
              recomendada({ profile_id: "worker-profile-2", full_name: "Bruno Díaz" }),
              recomendada({ profile_id: "worker-profile-3", full_name: "Clara Sosa" }),
            ])
          )
        )
      );
      await page.goto("/shifts/shift-1/candidates?tab=recomendados");
      await expect(page.getByTestId("puede-ir-ya").locator("visible=true").first()).toHaveText("Puede ir ya");
      await page.getByRole("button", { name: "Aceptar a Bruno", exact: true }).click();
      const pregunta = page.getByRole("dialog", { name: "¿Aceptás a Bruno?" });
      await expect(pregunta).toContainText("queda confirmado en el momento");
      await expect(pregunta).not.toContainText("para confirmar");
      await captura(page, "recomendados-puede-ir-ya", tam);
      await pregunta.getByRole("button", { name: "Volver" }).click();
      // Clara no se postuló: a ella se la elige y tiene su plazo.
      const clara = page.locator("[data-fila-candidato]").filter({ hasText: "Clara Sosa" });
      await clara.getByRole("button", { name: /^Elegir a Clara/ }).click();
      await expect(page.getByRole("dialog", { name: "¿Elegís a Clara?" })).toContainText("tiene 1 hora para confirmar");
    });

    test("si los postulantes no cargaron, elegir desde Recomendados no promete un plazo que quizás no corra", async ({ page }) => {
      const publicado = detalle({ status: "publicado", worker_profile_id: null, apply_commits: true });
      await candidatos(page, tam, () => publicado, () => []);
      await page.route("**/api/v1/applications/shifts/shift-1", (r) => r.fulfill(json({ detail: "falló" }, 500)));
      await page.route("**/api/v1/shifts/shift-1/candidates", (r) =>
        r.fulfill(
          json(
            deContrato("candidatos_recomendados", [
              { profile_id: "worker-profile-1", full_name: "Ana Pérez", falta_verificar: false, identidad_verificada: true },
            ])
          )
        )
      );
      // Se había ofrecido para ya: el servidor la deja confirmada.
      await page.route("**/api/v1/shifts/shift-1/assign", (r) => r.fulfill(json(detalle({ status: "confirmado" }))));
      await page.goto("/shifts/shift-1/candidates?tab=recomendados");
      await expect(page.getByText("No pudimos cargar los postulantes.").locator("visible=true").first()).toBeVisible();
      await page.getByRole("button", { name: "Elegir a Ana", exact: true }).click();
      const pregunta = page.getByRole("dialog", { name: "¿Elegís a Ana?" });
      await expect(pregunta).toContainText("Si ya dijo que puede ir, el turno queda confirmado en el momento.");
      await expect(pregunta).not.toContainText("Le avisamos ahora y tiene");
      await sinScrollLateral(page);
      await captura(page, "elegir-sin-saber", tam);
      await confirmarEleccion(page, "Ana");
      await expect(page.getByTestId("oido-elegido")).toBeVisible();
      await expect(page.getByTestId("oido-elegido")).not.toContainText("para confirmar");
    });

    test("quien ya tiene un turno a esa hora se ve con su marca, al final y sin «Elegir»", async ({ page }) => {
      const publicado = detalle({ status: "publicado", worker_profile_id: null });
      await candidatos(page, tam, () => publicado, () => postulantes(ANA, CLARA, { ...BRUNO, ocupado_a_esa_hora: true }));
      await page.goto("/shifts/shift-1/candidates");
      const bruno = page.locator("[data-fila-candidato]").filter({ hasText: "Bruno Díaz" });
      await expect(bruno.getByTestId("ocupada-a-esa-hora")).toContainText("Ya tiene un turno a esa hora");
      await expect(bruno.getByRole("button", { name: /^Elegir/ })).toHaveCount(0);
      await expect(page.getByTestId("nadie-verificado")).toHaveCount(0);
      await sinScrollLateral(page);
      await captura(page, "ocupada", tam);
      if (tam.nombre === "compu") {
        // En la compu la ficha va al lado: tampoco ofrece elegirla.
        await bruno.getByRole("link").click();
        const ficha = page.getByTestId("ficha-candidato");
        await expect(ficha.getByTestId("ocupada-a-esa-hora")).toBeVisible();
        await expect(ficha.getByRole("button", { name: /^Elegir/ })).toHaveCount(0);
        await captura(page, "ocupada-ficha", tam);
      }
    });

    test("si todas las personas están ocupadas, dice por qué no se puede elegir", async ({ page }) => {
      const publicado = detalle({ status: "publicado", worker_profile_id: null });
      await candidatos(page, tam, () => publicado, () => postulantes({ ...ANA, ocupado_a_esa_hora: true }, { ...BRUNO, ocupado_a_esa_hora: true }));
      await page.goto("/shifts/shift-1/candidates");
      await expect(page.getByTestId("nadie-verificado")).toHaveText(
        "Todas las personas de esta lista ya tienen otro turno a esa hora. Fijate en Recomendados: ahí podés elegir o invitar a otras."
      );
      await expect(page.getByRole("button", { name: /^Elegir/ })).toHaveCount(0);
      await captura(page, "todas-ocupadas", tam);
    });

    test("esperando que confirme: hasta cuándo, y «Elegir a otra persona» devuelve la lista", async ({ page }) => {
      let soltada = false;
      const unassign: string[] = [];
      await candidatos(
        page,
        tam,
        () => (soltada ? detalle({ status: "buscando_personal", worker_profile_id: null }) : detalle({ status: "asignado", confirm_by: a(0, "13:00") })),
        () =>
          soltada
            ? postulantes(BRUNO, { ...ANA, status: "desasignada", motivo: "cambio" })
            : postulantes({ ...ANA, status: "aceptada" }, BRUNO)
      );
      await page.route("**/api/v1/shifts/shift-1/unassign", (r) => {
        unassign.push(r.request().method());
        soltada = true;
        return r.fulfill(json(detalle({ status: "buscando_personal", worker_profile_id: null })));
      });
      await page.goto("/shifts/shift-1/candidates");
      const espera = page.getByTestId("esperando-a-quien-elegiste");
      await expect(espera).toContainText("Esperando que Ana confirme");
      await expect(espera).toContainText("Tiene hasta hoy a las 13:00. Si no contesta, el turno vuelve a buscar personal y te avisamos.");
      await expect(page.getByRole("button", { name: /^Elegir a (?!otra persona)/ })).toHaveCount(0);
      await sinScrollLateral(page);
      await captura(page, "esperando", tam);
      // El reloj corre: pasada la hora, deja de decir «hasta hoy a las 13:00».
      await page.clock.setFixedTime(new Date(a(0, "13:05")));
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(espera).not.toContainText("13:00");
      await expect(espera).toContainText("Esperando que Ana confirme");

      await espera.getByRole("button", { name: "Elegir a otra persona" }).click();
      const pregunta = page.getByRole("dialog", { name: "¿Dejar de esperar a Ana?" });
      await expect(pregunta).toContainText("sin que le afecte la reputación");
      await captura(page, "dejar-de-esperar", tam);
      await pregunta.getByRole("button", { name: "Volver" }).click();
      expect(unassign).toEqual([]);

      await espera.getByRole("button", { name: "Elegir a otra persona" }).click();
      await pregunta.getByRole("button", { name: "Sí, elegir a otra persona" }).click();
      await expect(espera).toHaveCount(0);
      expect(unassign).toEqual(["POST"]);
      await expect(page.getByRole("button", { name: "Elegir a Bruno", exact: true })).toBeVisible();
      await expect(page.getByTestId("postulante-desasignado").filter({ hasText: "No había confirmado" })).toHaveCount(1);
    });

    test("mientras se espera, la lista ya dice quién no podría ir; a quien se eligió, no", async ({ page }) => {
      await candidatos(
        page,
        tam,
        () => detalle({ status: "asignado", confirm_by: a(0, "13:00") }),
        // Ana, además, confirmó otro turno a esa hora: ya se dice arriba que falta que conteste.
        () => postulantes({ ...ANA, status: "aceptada", ocupado_a_esa_hora: true }, { ...BRUNO, ocupado_a_esa_hora: true, is_available: true })
      );
      await page.goto("/shifts/shift-1/candidates");
      const marca = page.getByTestId("ocupada-a-esa-hora");
      await expect(marca).toHaveCount(1);
      await expect(page.locator("[data-fila-candidato]").filter({ has: marca })).toContainText("Bruno Díaz");
      await expect(page.locator("[data-fila-candidato]").filter({ has: marca })).not.toContainText("Disponible");
    });

    test("si justo confirmó, «Elegir a otra persona» lo dice y no la suelta", async ({ page }) => {
      let confirmo = false;
      await candidatos(
        page,
        tam,
        () => detalle(confirmo ? { status: "confirmado" } : { status: "asignado", confirm_by: a(0, "13:00") }),
        () => postulantes({ ...ANA, status: "aceptada" }, BRUNO)
      );
      await page.route("**/api/v1/shifts/shift-1/unassign", (r) => {
        confirmo = true;
        return r.fulfill(json({ detail: "La persona ya confirmó: si no la necesitás, cancelá el turno." }, 400));
      });
      await page.goto("/shifts/shift-1/candidates");
      await page.getByTestId("esperando-a-quien-elegiste").getByRole("button", { name: "Elegir a otra persona" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Sí, elegir a otra persona" }).click();
      await expect(page.getByText("La persona ya confirmó: si no la necesitás, cancelá el turno.")).toBeVisible();
      await expect(page.getByTestId("esperando-a-quien-elegiste")).toHaveCount(0);
      await expect(page.getByTestId("candidatos-turno-cerrado")).toBeVisible();
    });

    test("el panel dice hasta cuándo puede confirmar y lleva a elegir a otra persona", async ({ page }) => {
      let soltada = false;
      await panel(page, tam, () => [
        soltada ? delPanel({ status: "buscando_personal", worker_profile_id: null, worker_name: null }) : delPanel({ status: "asignado", confirm_by: a(0, "13:00") }),
      ]);
      await page.route("**/api/v1/shifts/shift-1", (r) => r.fulfill(json(detalle({ status: "buscando_personal", worker_profile_id: null }))));
      await page.route("**/api/v1/applications/shifts/shift-1", (r) => r.fulfill(json(postulantes(BRUNO))));
      let pedidos = 0;
      await page.route("**/api/v1/shifts/shift-1/unassign", (r) => {
        pedidos += 1;
        soltada = true;
        return r.fulfill(json(detalle({ status: "buscando_personal", worker_profile_id: null })));
      });
      await page.goto("/shifts");
      await expect(page.getByText("Asignado a Ana. Tiene hasta hoy a las 13:00 para confirmar.").locator("visible=true").first()).toBeVisible();
      await sinScrollLateral(page);
      await captura(page, "panel-asignado", tam);
      await page.getByRole("button", { name: "Elegir a otra persona" }).click();
      const pregunta = page.getByRole("dialog", { name: "¿Dejar de esperar a Ana?" });
      await expect(pregunta).toBeVisible();
      expect(pedidos).toBe(0);
      await pregunta.getByRole("button", { name: "Sí, elegir a otra persona" }).click();
      await expect(page).toHaveURL(/\/shifts\/shift-1\/candidates$/);
      await expect(page.getByRole("button", { name: "Elegir a Bruno", exact: true })).toBeVisible();
      expect(pedidos).toBe(1);
    });

    test("terminó el horario y nadie marcó la salida: «Ya se fue» la marca y sigue el cierre; ya no se cancela", async ({ page }) => {
      let salida = false;
      await panel(page, tam, () => [
        delPanel({ ...yaTermino, status: salida ? "check_out" : "check_in", check_out_at: salida ? a(0, "11:00") : null, check_out_by: salida ? "comercio" : null }),
      ]);
      let pedidos = 0;
      await page.route("**/api/v1/shifts/shift-1/company-check-out", (r) => {
        pedidos += 1;
        salida = true;
        return r.fulfill(json(detalle({ ...yaTermino, status: "check_out", check_out_by: "comercio" })));
      });
      await page.goto("/shifts");
      await expect(
        page.getByText("Ana todavía no marcó la salida. Si nadie la marca, lo hace Oído hoy a las 23:00.").locator("visible=true").first()
      ).toBeVisible();
      if (tam.nombre === "compu") {
        await expect(page.getByText("Marcá si ya se fue Ana")).toBeVisible();
      }
      await sinScrollLateral(page);
      await captura(page, "panel-salida", tam);

      await page.getByRole("button", { name: "Más acciones" }).click();
      const menu = page.getByRole("dialog", { name: "Más acciones" });
      await expect(menu.getByRole("link", { name: "Duplicar turno" })).toBeVisible();
      await expect(menu.getByRole("button", { name: "Cancelar turno" })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();

      await page.getByRole("button", { name: "Ya se fue", exact: true }).click();
      await expect(page.getByRole("button", { name: "Cerrar turno" })).toBeVisible();
      expect(pedidos).toBe(1);
    });

    test("cancelado con la persona ya en el local: se ve si dijo que no cobró, se coordina y se registra el pago", async ({ page }) => {
      let pagado: string | null = null;
      await panel(page, tam, () => [
        delPanel({ ...yaTermino, status: "cancelado", worker_reported_unpaid_at: a(0, "11:30"), paid_at: pagado }),
      ]);
      let pedidos = 0;
      await page.route("**/api/v1/shifts/shift-1/mark-paid", (r) => {
        pedidos += 1;
        pagado = a(0, "12:00");
        return r.fulfill(json(detalle({ ...yaTermino, status: "cancelado", paid_at: pagado })));
      });
      await page.goto("/shifts");
      if (tam.nombre === "celular") await expect(page.getByTestId("shifts-panel-list")).toBeVisible();
      await expect(
        page.getByText("Se canceló con Ana ya en el local.", { exact: true }).locator("visible=true").first()
      ).toBeVisible();
      await expect(page.getByText(/^Ana Pérez avisó que todavía no cobró\./).locator("visible=true").first()).toBeVisible();
      await expect(page.getByRole("link", { name: "Abrir chat con el trabajador" })).toHaveAttribute("href", "/chats/shift-1");
      if (tam.nombre === "compu") await expect(page.getByText("Marcá el pago a Ana")).toBeVisible();
      await sinScrollLateral(page);
      await captura(page, "panel-cancelado", tam);

      await page.getByRole("button", { name: "Marcar como pagado" }).click();
      const pregunta = page.getByRole("dialog", { name: "¿Ya le pagaste lo que trabajó?" });
      await expect(pregunta).toContainText("Le avisamos a Ana Pérez que ya le pagaste lo que trabajó antes de que cancelaras.");
      await captura(page, "panel-cancelado-pago", tam);
      expect(pedidos).toBe(0);
      await pregunta.getByRole("button", { name: "Sí, ya le pagué" }).click();
      await expect(
        page.getByText("Se canceló con Ana ya en el local. Ya marcaste que le pagaste.").locator("visible=true").first()
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Marcar como pagado" })).toHaveCount(0);
      await expect(page.getByText("Marcá el pago a Ana")).toHaveCount(0);
      expect(pedidos).toBe(1);
      await captura(page, "panel-cancelado-pagado", tam);
    });

    test("cancelado la semana pasada y sin pagar: sigue en el panel de hoy hasta que se resuelva", async ({ page }) => {
      const conReclamo = { ...delDomingo, worker_reported_unpaid_at: a(-2, "10:00") };
      let pagado: string | null = null;
      await panel(page, tam, () => [delPanel({ ...conReclamo, paid_at: pagado })]);
      await page.route("**/api/v1/shifts/shift-1/mark-paid", (r) => {
        pagado = a(0, "12:00");
        return r.fulfill(json(detalle({ ...conReclamo, paid_at: pagado })));
      });
      await page.goto("/shifts");
      await page.getByRole("button", { name: "Marcar como pagado" }).click();
      await page.getByRole("dialog", { name: "¿Ya le pagaste lo que trabajó?" }).getByRole("button", { name: "Sí, ya le pagué" }).click();
      // Recién resuelto, no desaparece debajo del dedo.
      await expect(
        page.getByText("Se canceló con Ana ya en el local. Ya marcaste que le pagaste.").locator("visible=true").first()
      ).toBeVisible();
    });

    // -----------------------------------------------------------------------
    // Quien trabaja
    // -----------------------------------------------------------------------

    test("Mis turnos: hasta cuándo se puede confirmar; al confirmar, el plazo se va", async ({ page }) => {
      let estado: Record<string, unknown> = { status: "asignado", confirm_by: a(0, "13:00") };
      await misTurnos(page, tam, () => [mio(estado)]);
      await page.route("**/api/v1/shifts/shift-1/confirm", (r) => {
        estado = { status: "confirmado", confirm_by: null };
        return fulfillContrato(r, "turno_confirmar");
      });
      await page.goto("/my-shifts");
      const plazo = page.getByTestId("plazo-para-confirmar");
      await expect(plazo).toHaveText("Tenés hasta hoy a las 13:00 para confirmar. Si no, el turno vuelve a buscar personal.");
      await sinScrollLateral(page);
      await captura(page, "mis-turnos-plazo", tam);
      const confirmar = page.getByRole("button", { name: "Confirmar", exact: true });
      // Con el plazo corriendo, el botón se ve sin desplazarse (en el celular
      // quedaba abajo del mapa).
      await expect(confirmar).toBeInViewport({ ratio: 1 });
      await confirmar.click();
      await expect(page.getByRole("heading", { name: "¡Turno confirmado!" })).toBeVisible();
      await expect(plazo).toHaveCount(0);
    });

    test("Mis turnos: terminó el horario, la salida se marca desde cualquier lado y sin ubicación", async ({ page }) => {
      let salida = false;
      await misTurnos(page, tam, () => [mio({ ...yaTermino, status: salida ? "check_out" : "check_in", check_out_at: salida ? a(0, "12:00") : null })]);
      const cuerpos: unknown[] = [];
      await page.route("**/api/v1/shifts/shift-1/check-out", (r) => {
        cuerpos.push(r.request().postDataJSON());
        salida = true;
        return r.fulfill(json(mio({ ...yaTermino, status: "check_out", check_out_at: a(0, "12:00") })));
      });
      await page.goto("/my-shifts");
      await expect(page.getByTestId("falta-tu-salida")).toHaveText(
        "Terminó el horario. Marcá tu salida desde donde estés: así el comercio puede cerrar el turno y registrar el pago."
      );
      await sinScrollLateral(page);
      await captura(page, "mis-turnos-salida", tam);
      const meFui = page.getByRole("button", { name: "Me fui" });
      await expect(meFui).toBeInViewport({ ratio: 1 });
      await meFui.click();
      await page.getByRole("dialog", { name: "¿Marcar tu salida?" }).getByRole("button", { name: "Sí, me fui" }).click();
      await expect(page.getByTestId("falta-tu-salida")).toHaveCount(0);
      // Sin permiso de ubicación (el navegador de la prueba no lo da) igual salió, con el cuerpo vacío.
      expect(cuerpos).toEqual([{}]);
    });

    test("Mis turnos: antes de que termine, la salida sigue pidiendo la ubicación", async ({ page }) => {
      await misTurnos(page, tam, () => [mio({ start_at: a(0, "09:00"), end_at: a(0, "15:00"), check_in_at: a(0, "08:58"), status: "check_in" })]);
      const pedidos: string[] = [];
      await page.route("**/api/v1/shifts/shift-1/check-out", (r) => {
        pedidos.push(r.request().postData() ?? "");
        return r.fulfill(json({ detail: "no debería llegar" }, 400));
      });
      await page.goto("/my-shifts");
      await expect(page.getByRole("button", { name: "Me fui" })).toBeVisible();
      await expect(page.getByTestId("falta-tu-salida")).toHaveCount(0);
      await page.getByRole("button", { name: "Me fui" }).click();
      await page.getByRole("dialog", { name: "¿Marcar tu salida?" }).getByRole("button", { name: "Sí, me fui" }).click();
      await expect(page.getByText(/ubicación/i).locator("visible=true").first()).toBeVisible();
      expect(pedidos).toEqual([]);
    });

    test("Mis turnos: la salida olvidada de anoche no le saca el lugar al turno que está por empezar", async ({ page }) => {
      const anoche = mio({ id: "anoche", status: "check_in", start_at: a(-1, "18:00"), end_at: a(-1, "23:00"), check_in_at: a(-1, "17:58") });
      const pronto = mio({ id: "pronto", status: "confirmado", start_at: a(0, "13:00"), end_at: a(0, "18:00") });
      await misTurnos(page, tam, () => [anoche, pronto]);
      await page.goto("/my-shifts");
      await expect(page.locator('[data-shift-id="pronto"]')).toHaveAttribute("data-turno", "destacado");
      await expect(page.locator('[data-shift-id="anoche"]')).toHaveAttribute("data-turno", "fila");
      await expect(page.locator('[data-shift-id="anoche"]').getByRole("button", { name: "Me fui" })).toBeVisible();
      // Un solo tomate en el contenido: el del turno que está por empezar.
      await expect(page.locator("main button.boton-relieve:not(:disabled):visible, main button.boton-compu-ambar:not(:disabled):visible")).toHaveCount(1);
      await captura(page, "mis-turnos-anoche", tam);
    });

    test("Mis turnos: si la salida la marcó el comercio, la persona se entera", async ({ page }) => {
      await misTurnos(page, tam, () => [mio({ ...yaTermino, status: "check_out", check_out_at: a(0, "11:00"), check_out_by: "comercio" })]);
      await page.goto("/my-shifts");
      await expect(page.getByText(/^El comercio marcó tu salida\. Falta que el comercio cierre el turno; si no, Oído lo cierra .+\.$/)).toBeVisible();
      await captura(page, "mis-turnos-salida-comercio", tam);
    });

    test("Mis turnos: cancelado cuando ya había llegado, dice si le pagaron y puede escribirle al comercio", async ({ page }) => {
      await misTurnos(page, tam, () => [mio({ ...yaTermino, status: "cancelado", unpaid_report_opens_at: a(0, "11:30") })]);
      const avisos: string[] = [];
      await page.route("**/api/v1/shifts/shift-1/payment-missing", (r) => {
        avisos.push("payment-missing");
        return r.fulfill(json(mio({ status: "cancelado" })));
      });
      await page.goto("/my-shifts");
      const tarjeta = page.locator('[data-shift-id="shift-1"]');
      await expect(tarjeta.getByText("El comercio canceló este turno cuando ya habías llegado.")).toBeVisible();
      await expect(tarjeta.getByText("¿Te pagaron lo que trabajaste?")).toBeVisible();
      await expect(tarjeta.getByRole("link", { name: "Chatear" })).toHaveAttribute("href", "/chats/shift-1");
      await sinScrollLateral(page);
      await captura(page, "mis-turnos-cancelado", tam);
      await tarjeta.getByRole("button", { name: "Todavía no" }).click();
      await expect.poll(() => avisos).toEqual(["payment-missing"]);
    });

    test("Mis turnos: cancelado la semana pasada y sin contestar si le pagaron, la pregunta sigue a la vista", async ({ page }) => {
      await misTurnos(page, tam, () => [mio({ ...delDomingo, unpaid_report_opens_at: a(-3, "02:00") })]);
      await page.goto("/my-shifts");
      await expect(page.locator('[data-shift-id="shift-1"]').getByText("¿Te pagaron lo que trabajaste?")).toBeVisible();
    });

    test("Inicio: «Te eligieron», para cuándo, hasta cuándo y directo a ese turno", async ({ page }) => {
      await base(page, tam, "worker");
      await page.route("**/api/v1/applications/mine**", (r) =>
        r.fulfill(
          json(
            deContrato("postulaciones_mias", [
              { status: "aceptada", shift_id: "shift-1", shift: { id: "shift-1", position: "mozo", status: "asignado", company_name: "Bar Lavalle", start_at: a(2, "20:00"), end_at: a(3, "01:00"), confirm_by: a(0, "16:00") } },
            ])
          )
        )
      );
      await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador", { city: "Palermo, CABA", skills: ["mozo"] }))));
      await page.goto("/feed");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Te eligieron");
      const turno = page.getByTestId("inicio-turno");
      await expect(turno).toContainText("Mozo/a en Bar Lavalle, el sábado 21/11 a las 20:00");
      await expect(turno).toContainText("Tenés hasta hoy a las 16:00 para confirmar.");
      await expect(page.getByTestId("inicio-ver-turno")).toHaveAttribute("href", "/my-shifts?turno=shift-1");
      await sinScrollLateral(page);
      await captura(page, "inicio-te-eligieron", tam);
    });
  });
}

/** Un turno de `GET /shifts/mine`. */
function mio(o: Record<string, unknown>) {
  return deContrato("turnos_asignados_trabajador", [{ id: "shift-1", position: "mozo", company_name: "Bar Lavalle", confirm_by: null, ...deHoy, ...o }])[0];
}

async function misTurnos(page: Page, tam: Tamano, turnos: () => unknown[]) {
  await base(page, tam, "worker");
  await page.route("**/api/v1/shifts/mine**", (r) => r.fulfill(json(turnos())));
}
