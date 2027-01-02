import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme } from "./mocks";

/**
 * Stepper del ciclo de vida del turno (`components/ShiftLifecycleStepper.tsx`,
 * docs/planning/PULIDO_ROADMAP.md). Dos cosas a verificar:
 * 1. El paso resaltado en `ShiftCard` corresponde al estado real del turno
 *    (vista comercio en `/shifts`: Publicado → Asignado → En curso →
 *    Finalizado).
 * 2. El caso cancelado: se corta en el hito donde murió (marcador rojo
 *    "Cancelado"), sin agregar un 5º paso.
 */

const EMPLOYER_SESSION = {
  id: "user-1",
  email: "demo.comercio@staffya.com",
  full_name: "Comercio Demo",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: true,
};

function shift(overrides: Partial<Record<string, unknown>>) {
  return {
    id: "shift-base",
    company_id: "company-1",
    position: "mozo",
    quantity: 1,
    start_at: "2026-07-20T20:00:00-03:00",
    end_at: "2026-07-20T23:00:00-03:00",
    pay_amount: "15000",
    currency: "ARS",
    tips: false,
    dress_code: null,
    urgent: false,
    address: null,
    city: "Palermo, CABA",
    latitude: null,
    longitude: null,
    title: null,
    description: null,
    status: "publicado",
    worker_profile_id: null,
    check_in_latitude: null,
    check_in_longitude: null,
    check_in_at: null,
    check_out_latitude: null,
    check_out_longitude: null,
    check_out_at: null,
    paid_at: null,
    no_show_at: null,
    last_no_show_worker_profile_id: null,
    created_at: "2026-07-01T12:00:00-03:00",
    company_name: null,
    company_logo_url: null,
    ...overrides,
  };
}

async function mockEmployerShifts(page: Page, shifts: unknown[]) {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPLOYER_SESSION) })
  );
  await page.route("**/api/v1/shifts/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(shifts) })
  );
}

/** Los cancelados están en un renglón cerrado al final (2027-01-01): se abre y, si se pide, uno. */
async function abrirCancelado(page: Page, id?: string) {
  const renglon = page.getByTestId("panel-cancelados").getByRole("button", { name: /^Cancelados/ });
  if ((await renglon.getAttribute("aria-expanded")) !== "true") await renglon.click();
  if (id) await page.locator(`[data-testid="cancelado-renglon"][data-shift-id="${id}"]`).getByRole("button").click();
}

test("el stepper resalta el hito real (asignado→paso2, en curso→paso3, finalizado→paso4)", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-07-20T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockEmployerShifts(page, [
    shift({ id: "shift-asignado", status: "asignado", worker_profile_id: "wp-1" }),
    shift({ id: "shift-en-camino", status: "en_camino", worker_profile_id: "wp-1" }),
    shift({ id: "shift-finalizado", status: "finalizado", worker_profile_id: "wp-1" }),
  ]);

  await page.goto("/shifts");

  // Desde 2026-09-28 el texto "Paso N de 4" ya no se ve en el camino normal
  // (repetía el chip de estado); sigue siendo el nombre accesible del stepper.
  const asignadoCard = page.locator('[data-shift-id="shift-asignado"]');
  await expect(asignadoCard).toBeVisible();
  await expect(asignadoCard.getByText("Paso 2 de 4: Asignado")).toHaveCount(0);
  await expect(asignadoCard.getByRole("list", { name: "Paso 2 de 4: Asignado" })).toBeVisible();

  const enCaminoCard = page.locator('[data-shift-id="shift-en-camino"]');
  await expect(enCaminoCard.getByRole("list", { name: "Paso 3 de 4: En curso" })).toBeVisible();

  const finalizadoCard = page.locator('[data-shift-id="shift-finalizado"]');
  await expect(finalizadoCard.getByRole("list", { name: "Paso 4 de 4: Finalizado" })).toBeVisible();
});

test("turno cancelado: el stepper se corta con un marcador rojo en el paso donde murió, sin un 5º paso", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-07-20T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockEmployerShifts(page, [
    // Cancelado antes de asignar: murió en el paso 1 (Publicado).
    shift({ id: "shift-cancelado-temprano", status: "cancelado" }),
    // Cancelado con trabajador ya en curso (hubo check-in): murió en el paso 3.
    shift({
      id: "shift-cancelado-en-curso",
      status: "cancelado",
      worker_profile_id: "wp-1",
      check_in_at: "2026-07-10T20:05:00-03:00",
    }),
  ]);

  await page.goto("/shifts");

  await abrirCancelado(page, "shift-cancelado-temprano");
  const early = page.locator('[data-testid="shift-card"][data-shift-id="shift-cancelado-temprano"]');
  await expect(early.getByText("Cancelado en el paso 1 de 4 (Publicado)")).toBeVisible();

  const late = page.locator('[data-shift-id="shift-cancelado-en-curso"]');
  await expect(late.getByText("Cancelado en el paso 3 de 4 (En curso)")).toBeVisible();

  // Nunca un 5º paso: siempre 4 pasos (role="listitem") en el stepper de
  // cada tarjeta, cancelada o no.
  const steps = early.getByRole("listitem");
  await expect(steps).toHaveCount(4);
  // El paso donde murió, marcado como el actual; los dos de antes, hechos, y
  // el que sigue, cortado (no pasó). Desde el 2026-11-20 los pasos del panel
  // son barras (dirección suave), no palabras tachadas.
  const muerte = late.locator('[aria-current="step"]');
  await expect(muerte).toHaveText("En curso");
  await expect(muerte).toHaveAttribute("data-paso", "death");
  await expect(late.locator('[data-paso="completed"]')).toHaveCount(2);
  await expect(late.locator('[data-paso="cutoff"]')).toHaveCount(1);
  await expect(late.locator("svg.tacha")).toHaveCount(0);
});

/**
 * "No cubierto" (ADR-0015): el sistema resolvió solo un turno cuyo período
 * de gracia se agotó sin llegar a CONFIRMADO. Dos cosas a probar: (1) se
 * corta como "cancelado" —sin agregar un 5º paso— pero SIN el rojo, porque
 * nadie decidió esto; (2) se ve bien en los dos temas, porque el bug de
 * septiembre (contraste de tarjetas en oscuro) enseñó que "se ve bien en
 * claro" no prueba nada sobre oscuro.
 */
test("turno no cubierto: se corta con un marcador neutro (no rojo), sin un 5º paso", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-07-20T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockEmployerShifts(page, [
    // Nunca se asignó: murió en el paso 1 (Publicado).
    shift({ id: "shift-no-cubierto-temprano", status: "no_cubierto" }),
    // Asignado y nunca confirmado: murió en el paso 2 (Asignado).
    shift({
      id: "shift-no-cubierto-asignado",
      status: "no_cubierto",
      last_no_show_worker_profile_id: "wp-1",
    }),
  ]);

  await page.goto("/shifts");

  await abrirCancelado(page, "shift-no-cubierto-temprano");
  const early = page.locator('[data-testid="shift-card"][data-shift-id="shift-no-cubierto-temprano"]');
  await expect(early.getByText("No se cubrió en el paso 1 de 4 (Publicado)")).toBeVisible();
  // Nunca un 5º paso.
  await expect(early.getByRole("listitem")).toHaveCount(4);

  await abrirCancelado(page, "shift-no-cubierto-asignado");
  const asignado = page.locator('[data-testid="shift-card"][data-shift-id="shift-no-cubierto-asignado"]');
  await expect(asignado.getByText("No se cubrió en el paso 2 de 4 (Asignado)")).toBeVisible();

  // El caption NO usa el rojo de "cancelado" — sería decir que alguien
  // decidió esto, y nadie lo hizo.
  const caption = early.getByText("No se cubrió en el paso 1 de 4 (Publicado)");
  await expect(caption).not.toHaveClass(/text-danger-text/);
});

test("turno no cubierto se lee igual en claro y en oscuro", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-07-20T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockEmployerShifts(page, [shift({ id: "shift-no-cubierto-tema", status: "no_cubierto" })]);

  for (const tema of ["light", "dark"] as const) {
    await page.goto("/shifts");
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), tema);

    await abrirCancelado(page, "shift-no-cubierto-tema");
    const card = page.locator('[data-testid="shift-card"][data-shift-id="shift-no-cubierto-tema"]');
    const chip = card.getByText("No cubierto");
    await expect(chip).toBeVisible();

    // Contraste real computado del estado, no clases — mismo método que
    // enseñó el bug de septiembre (tarjetas del color del lienzo). El estado
    // es una palabra sobre la fila (dirección suave, 2026-11-20): no tiene
    // fondo propio, así que se mide su letra contra la fila.
    const contraste = await chip.evaluate((el) => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const luz = (c: string) => {
        const [r, g, b] = rgb(c).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const papel = getComputedStyle(el.closest('[data-testid="shift-card"]') as HTMLElement).backgroundColor;
      const [a, b] = [luz(getComputedStyle(el as HTMLElement).color), luz(papel)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    expect(contraste, `${tema}: el estado no se lee sobre su fila`).toBeGreaterThanOrEqual(4.5);
  }
});

/**
 * "Va en camino" del lado del comercio: mientras el trabajador comparte su
 * posición, la tarjeta del turno la muestra con la distancia que falta. Y
 * cuando el backend la borra (al marcar llegada), la tarjeta vuelve sola a su
 * estado normal — el bloque no debe quedar pegado con una posición vieja, que
 * es justo lo que haría que el comercio confíe en un dato que ya no vale.
 */
test("el comercio ve 'va en camino' sólo mientras el trabajador comparte", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-07-20T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockEmployerShifts(page, [
    shift({
      id: "shift-en-viaje",
      status: "confirmado",
      worker_profile_id: "wp-1",
      // El local y el trabajador, a ~1 km.
      latitude: -34.5875,
      longitude: -58.4257,
      en_route_latitude: -34.5955,
      en_route_longitude: -58.4257,
      en_route_at: new Date().toISOString(),
      // Sólo `/shifts/me` trae este dato (el backend no lo manda en las
      // vistas del trabajador).
      worker_name: "Juana Pérez",
    }),
    // Mismo turno confirmado pero sin compartir: no debe mostrar el bloque.
    shift({
      id: "shift-sin-compartir",
      status: "confirmado",
      worker_profile_id: "wp-2",
      latitude: -34.5875,
      longitude: -58.4257,
    }),
  ]);

  await page.goto("/shifts");

  const enViaje = page.locator('[data-shift-id="shift-en-viaje"]');
  // Con el nombre, no el genérico: con varios turnos confirmados a la vez,
  // "Va en camino" repetido no le dice al comercio cuál de ellos es.
  await expect(enViaje.getByText("Juana Pérez va en camino")).toBeVisible({ timeout: 15_000 });
  // La distancia es el dato que responde "¿llega?", no un adorno.
  await expect(enViaje.getByText(/\d/).filter({ hasText: /km|m ·/ }).first()).toBeVisible();
  // Y el tiempo estimado, que es la pregunta real ("¿llega a horario?"):
  // ~1 km en línea recta son unos 5 minutos en colectivo.
  await expect(enViaje.getByText("~5 min")).toBeVisible();

  await expect(
    page.locator('[data-shift-id="shift-sin-compartir"]').getByText("Va en camino")
  ).toHaveCount(0);
});

/**
 * El mapa no es una foto: mientras un turno confirmado está por empezar, el
 * panel se refresca solo y el comercio ve aparecer (y moverse) al trabajador
 * sin recargar la página.
 */
test("el panel se refresca solo mientras alguien puede venir en camino", async ({ page }) => {
  // Lunes al mediodía: el turno es de hoy corra el día que corra la prueba.
  const ahora = Date.parse("2026-07-20T12:00:00-03:00");
  await page.clock.install({ time: ahora });
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  const startSoon = new Date(ahora + 60 * 60 * 1000).toISOString();
  const base = {
    id: "shift-por-empezar",
    status: "confirmado",
    worker_profile_id: "wp-1",
    worker_name: "Juana Pérez",
    start_at: startSoon,
    latitude: -34.5875,
    longitude: -58.4257,
  };
  let enViaje = false;
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPLOYER_SESSION) })
  );
  await page.route("**/api/v1/shifts/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        shift(
          enViaje
            ? {
                ...base,
                en_route_latitude: -34.5955,
                en_route_longitude: -58.4257,
                en_route_at: new Date(ahora).toISOString(),
              }
            : base
        ),
      ]),
    })
  );

  await page.goto("/shifts");
  const card = page.locator('[data-shift-id="shift-por-empezar"]');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText("Juana Pérez va en camino")).toHaveCount(0);

  // El trabajador sale; el comercio no toca nada.
  enViaje = true;
  await page.clock.runFor(31_000);
  await expect(card.getByText("Juana Pérez va en camino")).toBeVisible({ timeout: 10_000 });
});

// Los pasos del panel del comercio son barras desde el 2026-11-20 (dirección
// suave, `variante="barras"`; del 19 al 20 fueron palabras tachadas a mano):
// desde el 2026-12-27 lo hecho va en gris y lo actual en verde (el color marca
// dónde está el turno), y lo que falta más claro; lo actual va en negrita. Todas las
// palabras se leen sobre la fila (4,5), de día y de noche.
for (const theme of ["light", "dark"] as const) {
  test(`comercio, ${theme}: lo hecho en gris, lo actual en verde y negrita, lo que falta aparte, todo se lee`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-07-20T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
    await injectSession(page);
    await setTheme(page, theme);
    await blockExternalHosts(page);
    await mockEmptyNotifications(page);
    await mockEmployerShifts(page, [shift({ id: "shift-asignado", status: "asignado", worker_profile_id: "wp-1" })]);
    await page.goto("/shifts");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const lista = page.locator('[data-shift-id="shift-asignado"]').getByRole("list", { name: "Paso 2 de 4: Asignado" });
    await expect(lista.getByRole("listitem")).toHaveCount(4);
    const pasos = await lista.evaluate((ol) => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]: number[]) => {
        const x = [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
      };
      const ratio = (a: string, b: string) => {
        const [p, q] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m);
        return (p + 0.05) / (q + 0.05);
      };
      const fila = getComputedStyle(ol.closest('[data-testid="shift-card"]') as HTMLElement).backgroundColor;
      return [...ol.querySelectorAll("li")].map((li) => {
        const st = getComputedStyle(li);
        return {
          estado: li.getAttribute("data-paso"),
          peso: st.fontWeight,
          contraste: ratio(st.color, fila),
          barra: getComputedStyle(li, "::before").backgroundColor,
          tachado: li.querySelector("svg.tacha") !== null,
        };
      });
    });
    expect(pasos.map((p) => p.estado)).toEqual(["completed", "current", "future", "future"]);
    expect(pasos[1].barra).toBe(theme === "light" ? "rgb(21, 128, 61)" : "rgb(74, 222, 128)");
    expect(new Set(pasos.slice(0, 3).map((p) => p.barra)).size).toBe(3);
    expect(pasos[3].barra).toBe(pasos[2].barra);
    expect(pasos.some((p) => p.tachado)).toBe(false);
    expect(pasos[1].peso).toBe("700");
    for (const p of pasos) expect(p.contraste).toBeGreaterThanOrEqual(4.5);
    await expect(lista.locator('[aria-current="step"]')).toHaveText("Asignado");
  });
}
