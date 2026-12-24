import { test, expect, type Locator, type Page } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { AHORA_JUEVES, blockExternalHosts, injectSession, isoDesdeJueves, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { ID_TURNO, PUERTO_TURNO, TURNO_PUBLICO } from "./turno-api-simulada";

/**
 * Que la pantalla no esconda ni prometa de más (2026-12-24): el Panel tiene
 * todos los turnos activos y trae el historial cuando se lo mira; quien no
 * terminó su perfil ve qué le falta y con qué botón, no un error; el comentario
 * de una reseña se puede reportar y ocultar; y las pantallas no ofrecen lo que
 * la app no hace. Se mira en el celular y en la compu. Reloj fijo: jueves
 * 19/11/2026, 12:00. Con CAPTURAS=<carpeta> guarda además las capturas en los
 * dos temas.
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
async function captura(page: Page, nombre: string, tam: Tamano, que?: Locator) {
  if (!CAPTURAS) return;
  if (que) await que.scrollIntoViewIfNeeded();
  for (const tema of ["light", "dark"] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), tema);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${CAPTURAS}/${nombre}_${tam.nombre}_${tema}.png` });
  }
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
}

// Un dato sin simular puede tirar la pantalla después de la última comprobación.
test.afterEach(async ({ page }) => expect(await page.getByText("Algo salió mal").count()).toBe(0));

const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

async function base(page: Page, tam: Tamano, rol: "worker" | "employer" | "admin") {
  await page.setViewportSize({ width: tam.width, height: tam.height });
  await page.clock.setFixedTime(AHORA_JUEVES);
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.fulfill(json({ detail: "sin simular" }, 500))));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    rol === "admin"
      ? r.fulfill(json({ id: "admin-1", email: "admin@oido.test", full_name: "Abril Demo", role: "admin", status: "activo", is_active: true, is_verified: true }))
      : fulfillContrato(r, rol === "worker" ? "auth_me_worker" : "auth_me_employer")
  );
}

// ---------------------------------------------------------------------------
// El historial del Panel
// ---------------------------------------------------------------------------

const delPanel = (o: Record<string, unknown>) =>
  deContrato("turnos_del_comercio_con_asignado", [{ worker_name: "Ana Pérez", confirm_by: null, ...o }])[0];
const activo = (id: string, dias: number) => delPanel({ id, status: "confirmado", start_at: a(dias, "20:00"), end_at: a(dias + 1, "01:00") });
let numero = 0;
/** Cuántos turnos ya cerrados de ese día. */
const cerrados = (cuantos: number, dias: number) =>
  Array.from({ length: cuantos }, () => delPanel({ id: `cerrado-${(numero += 1)}`, status: "pagado", start_at: a(dias, "12:00"), end_at: a(dias, "17:00") }));

/** 107 cerrados: 10 de esta semana, 45 de la anterior (partidos entre las dos primeras páginas), 45 de la otra y 7 de fines de octubre. */
function historial() {
  numero = 0;
  return [...cerrados(10, -1), ...cerrados(40, -5), ...cerrados(5, -6), ...cerrados(45, -12), ...cerrados(7, -19)];
}

async function panelConHistoria(page: Page, tam: Tamano) {
  const viejos = historial();
  const pedidas: number[] = [];
  const freno: { espera: Promise<void> | null; falla: boolean } = { espera: null, falla: false };
  await base(page, tam, "employer");
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([activo("manana", 1), activo("domingo", 3), ...viejos.slice(0, 50)])));
  await page.route("**/api/v1/shifts/me?*", async (r) => {
    const offset = Number(new URL(r.request().url()).searchParams.get("offset"));
    pedidas.push(offset);
    if (freno.espera) await freno.espera;
    if (freno.falla) return r.fulfill(json({ detail: "boom" }, 500));
    // Cada página trae también los activos, como el servidor.
    return r.fulfill(json([activo("manana", 1), activo("domingo", 3), ...viejos.slice(offset, offset + 50)]));
  });
  await page.route(/\/api\/v1\/shifts\/cerrado-\d+$/, (r) => {
    const id = r.request().url().split("/").pop();
    return r.fulfill(json(viejos.find((s) => s.id === id)));
  });
  return { pedidas, freno, viejos };
}

const filas = (page: Page) => page.locator("[data-shift-id]");
const enCamino = (page: Page) => page.getByTestId("historial-en-camino");
const semanaAnterior = (page: Page) => page.getByRole("button", { name: /^Semana anterior/ });

/** La app sin perfil: lo que contesta el servidor a quien cortó el alta. */
async function sinPerfil(page: Page, tam: Tamano) {
  await base(page, tam, "worker");
  const falta = json({ detail: "Primero creá tu perfil de trabajador" }, 400);
  await page.route("**/api/v1/shifts/mine", (r) => r.fulfill(falta));
  await page.route("**/api/v1/applications/mine**", (r) => r.fulfill(falta));
  await page.route("**/api/v1/saved-shifts**", (r) => r.fulfill(falta));
  await page.route("**/api/v1/applications/shifts/*", (r) => r.fulfill(falta));
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json({ detail: "Todavía no creaste tu perfil de trabajador" }, 404)));
}

for (const tam of TAMANOS) {
  test.describe(tam.nombre, () => {
    test("Panel: al ir a semanas de antes el historial llega solo, de a una página y sin decir de más mientras falta", async ({ page }) => {
      const { pedidas, freno } = await panelConHistoria(page, tam);
      await page.goto("/shifts");
      // Los activos están todos, y de esta semana no falta nada.
      await expect(page.locator('[data-shift-id="manana"]')).toBeVisible();
      await expect(filas(page)).toHaveCount(12);
      await expect(enCamino(page)).toHaveCount(0);
      expect(pedidas).toEqual([]);

      let soltar = () => {};
      freno.espera = new Promise((listo) => (soltar = listo));
      await semanaAnterior(page).click();
      await expect(enCamino(page)).toBeVisible();
      await expect(filas(page)).toHaveCount(40);
      if (tam.nombre === "compu") {
        // Los indicadores de esa semana esperan: un número a medias sería mentira.
        await expect(page.getByTestId("panel-indicador").locator('[aria-hidden="true"], .animate-pulse, [class*="skeleton"]').first()).toBeAttached();
      }
      await captura(page, "panel-historial-llegando", tam);
      freno.espera = null;
      soltar();
      await expect(filas(page)).toHaveCount(45);
      await expect(enCamino(page)).toHaveCount(0);
      expect(pedidas).toEqual([50]);

      await semanaAnterior(page).click();
      await expect(filas(page)).toHaveCount(45);
      await expect(enCamino(page)).toHaveCount(0);
      expect(pedidas).toEqual([50, 100]);
      // Ya vino todo: más atrás no se pide nada.
      await semanaAnterior(page).click();
      await expect(filas(page)).toHaveCount(7);
      expect(pedidas).toEqual([50, 100]);
      await sinScrollLateral(page);
    });

    test("Panel: si una página no llega lo dice, y «Reintentar» la trae", async ({ page }) => {
      const { pedidas, freno } = await panelConHistoria(page, tam);
      await page.goto("/shifts");
      await expect(filas(page)).toHaveCount(12);
      freno.falla = true;
      await semanaAnterior(page).click();
      const reintentar = page.getByRole("button", { name: "Reintentar" });
      await expect(reintentar).toBeVisible();
      await expect(filas(page)).toHaveCount(40);
      await captura(page, "panel-historial-error", tam, reintentar);
      freno.falla = false;
      const hasta = pedidas.length;
      await reintentar.click();
      await expect(filas(page)).toHaveCount(45);
      await expect(reintentar).toHaveCount(0);
      expect(pedidas.slice(hasta)).toEqual([50]);
    });

    test("Panel: el aviso de un turno viejo lo trae y lo deja a la vista en su semana", async ({ page }) => {
      const { viejos } = await panelConHistoria(page, tam);
      const viejo = viejos[viejos.length - 1].id;
      await page.goto(`/shifts?turno=${viejo}`);
      await expect(page.locator(`[data-shift-id="${viejo}"]`)).toBeInViewport();
      await expect(filas(page)).toHaveCount(7);
      await expect(page).toHaveURL(/\/shifts$/);
    });

    test("Panel: después de una acción no se borra: las filas siguen mientras se actualiza", async ({ page }) => {
      await base(page, tam, "employer");
      const enCurso = { id: "shift-1", start_at: a(0, "06:00"), end_at: a(0, "11:00"), check_in_at: a(0, "05:58"), status: "check_in" };
      let espera: Promise<void> | null = null;
      let pedidos = 0;
      await page.route("**/api/v1/shifts/me", async (r) => {
        pedidos += 1;
        const lista = [delPanel(enCurso), activo("manana", 1)];
        if (espera) await espera;
        return r.fulfill(json(lista));
      });
      await page.route("**/api/v1/shifts/shift-1/company-check-out", (r) =>
        r.fulfill(json(deContrato("turno_asignado_comercio", { ...enCurso, worker_name: null, confirm_by: null, status: "check_out", check_out_by: "comercio" })))
      );
      await page.goto("/shifts");
      await expect(filas(page)).toHaveCount(2);
      let soltar = () => {};
      espera = new Promise((listo) => (soltar = listo));
      const antes = pedidos;
      await page.getByRole("button", { name: "Ya se fue", exact: true }).click();
      // Lo que contestó el servidor ya se ve, con la lista nueva todavía en camino.
      await expect(page.getByRole("button", { name: "Cerrar turno" })).toBeVisible();
      await expect.poll(() => pedidos).toBeGreaterThan(antes);
      await expect(filas(page)).toHaveCount(2);
      soltar();
    });

    test("Mis turnos sin perfil: qué falta y el botón para completarlo, sin error ni pestañas", async ({ page }) => {
      await sinPerfil(page, tam);
      await page.goto("/my-shifts");
      const cartel = page.getByTestId("perfil-faltante");
      await expect(cartel.getByRole("heading", { name: "Te falta completar tu perfil" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
      await expect(page.getByText(/conexión|Primero creá/)).toHaveCount(0);
      await expect(page.getByText("Postulaciones", { exact: false })).toHaveCount(0);
      await sinScrollLateral(page);
      await captura(page, "mis-turnos-sin-perfil", tam);
      await cartel.getByRole("link", { name: "Completar mi perfil" }).click();
      await expect(page).toHaveURL(/\/bienvenida\?next=%2Fmy-shifts$/);
    });

    test("postularse sin perfil: qué falta, y completarlo vuelve a ese turno; «Ahora no» deja todo como estaba", async ({ page }) => {
      await sinPerfil(page, tam);
      const oferta = deContrato("feed", [{ id: ID_TURNO, position: "mozo", company_name: "Bar Central", start_at: a(1, "20:00"), end_at: a(2, "01:00"), apply_commits: false }]);
      await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(oferta)));
      await page.goto("/buscar");
      const postularme = page.getByRole("button", { name: /^Postularme/ }).first();
      await postularme.click();
      const aviso = page.getByRole("dialog", { name: "Te falta completar tu perfil" });
      await expect(aviso).toBeVisible();
      await expect(page.getByText(/Primero creá/)).toHaveCount(0);
      await captura(page, "postularse-sin-perfil", tam);
      await aviso.getByRole("button", { name: "Ahora no" }).click();
      await expect(aviso).toBeHidden();
      await expect(postularme).toBeEnabled();
      await postularme.click();
      await aviso.getByRole("button", { name: "Completar mi perfil" }).click();
      await expect(page).toHaveURL(new RegExp(`/bienvenida\\?next=%2Fturno%2F${ID_TURNO}$`));
    });

    test("el turno sin perfil: «Completar mi perfil» en lugar de «Postularme», y vuelve a ese turno", async ({ page }) => {
      test.skip(!PUERTO_TURNO, "necesita un build apuntando a una API simulada (TURNO_API_PORT)");
      await sinPerfil(page, tam);
      await page.route(`**/api/v1/shifts/${ID_TURNO}`, (r) => r.fulfill(json({ ...TURNO_PUBLICO, company_id: "c1", quantity: 1, status: "publicado", address: null, latitude: null, longitude: null, title: null, description: null, worker_profile_id: null, created_at: a(-9) })));
      await page.goto(`/turno/${ID_TURNO}`);
      const accion = page.getByTestId("turno-accion");
      await expect(accion.getByRole("link", { name: "Completar mi perfil" })).toBeVisible();
      await expect(accion).toContainText("Lo necesitás para postularte. Después volvés acá.");
      await expect(page.getByRole("button", { name: /Postularme|Puedo ir/ })).toHaveCount(0);
      await sinScrollLateral(page);
      await captura(page, "turno-sin-perfil", tam);
      await accion.getByRole("link", { name: "Completar mi perfil" }).click();
      await expect(page).toHaveURL(new RegExp(`/bienvenida\\?next=%2Fturno%2F${ID_TURNO}$`));
    });

    test("administración: las reseñas de una persona, y ocultar un comentario se puede deshacer", async ({ page }) => {
      await base(page, tam, "admin");
      const resena = (id: string, o: Record<string, unknown>) => ({
        id, shift_id: `turno-${id}`, written_by_them: false, other_user_id: "u-bar", other_name: "Bar Lavalle", rating: 5, comment: null, comment_hidden: false, created_at: a(-3), ...o,
      });
      const resenas = [
        resena("r1", { rating: 2, comment: "Escribime al 11 5555 1234 y lo arreglamos por afuera de la app." }),
        resena("r2", { written_by_them: true, rating: 4, comment: "Buen trato y pagaron en el día." }),
        resena("r3", { other_name: null }),
        resena("r4", { comment: "La cuarta queda guardada." }),
      ];
      const deAntes = Array.from({ length: 48 }, (_, i) => resena(`v${i}`, { created_at: a(-10 - i) }));
      let conHistoria = false;
      await page.route("**/api/v1/admin/users/u-ana", (r) =>
        r.fulfill(json({
          user: { id: "u-ana", email: "ana@oido.test", full_name: "Ana Mozo", role: "worker", status: "activo", is_verified: true, created_at: a(-60), photo_url: null },
          worker: { city: "Palermo", skills: ["mozo"], years_experience: 3, is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.92, cancellations: 0, no_shows: 0, level: "plata" },
          company: null, recent_shifts: [], tickets: [],
        }))
      );
      await page.route(/\/api\/v1\/admin\/users\/u-ana\/reviews/, (r) => {
        const desde = Number(new URL(r.request().url()).searchParams.get("offset"));
        const todas = conHistoria ? [...resenas, ...deAntes] : resenas;
        return r.fulfill(json(todas.slice(desde, desde + 50)));
      });
      const cambios: unknown[] = [];
      let falla = false;
      await page.route("**/api/v1/admin/reviews/r1/comment-visibility", (r) => {
        if (falla) return r.fulfill(json({ detail: "boom" }, 500));
        cambios.push(r.request().postDataJSON());
        return r.fulfill({ status: 204 });
      });
      await page.goto("/admin/personas/u-ana");
      const lista = page.getByTestId("resena-de-persona");
      await expect(lista).toHaveCount(3);
      await expect(lista.nth(0)).toContainText("Recibida de Bar Lavalle");
      await expect(lista.nth(0).getByRole("link", { name: "Bar Lavalle" })).toHaveAttribute("href", "/admin/personas/u-bar");
      await expect(lista.nth(1)).toContainText("Dejada a Bar Lavalle");
      // Sin comentario no hay nada que ocultar.
      await expect(lista.nth(2)).toContainText("Recibida de una cuenta que ya no existe");
      await expect(lista.nth(2).getByRole("button")).toHaveCount(0);
      await sinScrollLateral(page);
      await captura(page, "admin-resenas", tam, lista.nth(1));

      const boton = lista.nth(0).getByRole("button");
      await expect(boton).toHaveText("Ocultar comentario");
      falla = true;
      await boton.click();
      await expect(lista.nth(0)).not.toContainText("Comentario oculto");
      falla = false;
      await expect(boton).toBeEnabled();
      // Un doble toque lo oculta una vez: no lo vuelve a mostrar.
      await boton.dblclick();
      await expect(lista.nth(0)).toContainText("Comentario oculto");
      await expect(boton).toHaveText("Volver a mostrar");
      expect(cambios).toEqual([{ hidden: true }]);
      await captura(page, "admin-resena-oculta", tam, lista.nth(0));
      await expect(boton).toBeEnabled();
      await boton.click();
      await expect(boton).toHaveText("Ocultar comentario");
      expect(cambios).toEqual([{ hidden: true }, { hidden: false }]);

      await page.getByRole("button", { name: "Ver las 4" }).click();
      await expect(lista).toHaveCount(4);

      // Con más de una página se llega hasta la más vieja.
      conHistoria = true;
      await page.reload();
      await page.getByRole("button", { name: "Ver todas" }).click();
      await expect(lista).toHaveCount(50);
      await page.getByRole("button", { name: "Ver más" }).click();
      await expect(lista).toHaveCount(52);
      await expect(page.getByRole("button", { name: "Ver más" })).toHaveCount(0);
    });

    test("Perfil: un comentario recibido se puede reportar, y la consulta ya dice sobre qué es", async ({ page }) => {
      await base(page, tam, "worker");
      const turno = ["22222222", "2222", "4222", "8222", "222222222222"].join("-");
      await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador"))));
      await page.route("**/api/v1/identity/me", (r) => r.fulfill(json({ user_id: "u", assurance_level: "basico", claims: [] })));
      await page.route("**/api/v1/workers/me/available-now", (r) => r.fulfill(json({ active: false, until: null })));
      await page.route("**/api/v1/workers/me/earnings", (r) => r.fulfill(json({ total_earned: "0", this_month_earned: "0", shifts_completed: 1 })));
      await page.route("**/api/v1/reviews/received", (r) =>
        r.fulfill(json([{ id: "r1", shift_id: turno, reviewer_user_id: "c1", reviewee_user_id: "u", rating: 2, comment: "Un comentario que no corresponde.", created_at: a(-2) }]))
      );
      await page.goto("/profile");
      const reportar = page.getByRole("link", { name: "Reportar este comentario del" });
      await expect(reportar).toBeVisible();
      const caja = (await reportar.boundingBox())!;
      expect(Math.min(caja.width, caja.height)).toBeGreaterThanOrEqual(43.9);
      await sinScrollLateral(page);
      await captura(page, "perfil-reportar", tam, reportar);
      await reportar.click();
      await expect(page).toHaveURL(new RegExp(`/support\\?categoria=turno&turno=${turno}&sobre=resena$`));
      await expect(page.getByLabel("Asunto")).toHaveValue("El comentario de una reseña que recibí");
    });

    test("Candidatos: no promete un chat que se abre después, y «Sin datos» entra en su lugar", async ({ page }) => {
      await base(page, tam, "employer");
      const turno = deContrato("turno_asignado_comercio", { status: "publicado", worker_profile_id: null, worker_name: null, confirm_by: null, start_at: a(0, "20:00"), end_at: a(1, "01:00") });
      await page.route("**/api/v1/shifts/shift-1", (r) => r.fulfill(json(turno)));
      await page.route("**/api/v1/applications/shifts/shift-1", (r) =>
        r.fulfill(json(deContrato("postulantes", [{ application_id: "app-1", worker_profile_id: "wp-1", full_name: "Sofía Ramírez", photo_url: null, rating: 4.9, events_completed: 2, punctuality_rate: 0, punctuality_samples: 0, identidad_verificada: true }])))
      );
      // En la compu la ficha de la primera se abre sola.
      await page.route("**/api/v1/workers/wp-1", (r) => r.fulfill(json(deContrato("perfil_trabajador", { id: "wp-1", full_name: "Sofía Ramírez" }))));
      await page.route("**/api/v1/favorites/wp-1/status", (r) => r.fulfill(json({ is_favorite: false })));
      for (const width of tam.nombre === "celular" ? [390, 360, 320] : [tam.width]) {
        await page.setViewportSize({ width, height: tam.height });
        await page.goto("/shifts/shift-1/candidates");
        await expect(page.getByRole("button", { name: "Elegir a Sofía", exact: true })).toBeVisible();
        if (tam.nombre === "compu") await expect(page.getByTestId("ficha-candidato").getByRole("heading", { name: "Sobre Sofía" })).toBeVisible();
        await expect(page.getByText("Si algo falla")).toBeVisible();
        await expect(page.getByText(/chatear/)).toHaveCount(0);
        const cifras = page.locator("[data-destacado] dd, [data-testid=candidato-compu] dd");
        if (tam.nombre === "celular") {
          await expect(cifras.filter({ hasText: "Sin datos" })).toBeVisible();
          const cortadas = await cifras.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
          expect(cortadas, `a ${width}`).toEqual([]);
        }
        await sinScrollLateral(page);
      }
      await captura(page, "candidatos-promesas", tam);
    });
  });
}
