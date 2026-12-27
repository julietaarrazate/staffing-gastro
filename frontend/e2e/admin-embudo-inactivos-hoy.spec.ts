import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Panel de admin (pedido de Julieta, 2026-12-19): «Hoy en números» en la
 * portada, el embudo de altas en «Métricas», el filtro «Inactivos» y la marca
 * de email confirmado en «Personas».
 */

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const ADMIN = {
  id: "admin-1",
  email: "admin@oido.test",
  full_name: "Julieta Arrazate",
  role: "admin",
  status: "active",
  is_active: true,
  is_verified: true,
};

export const HOY = {
  signups_workers: 3,
  signups_companies: 1,
  shifts_published: 5,
  shifts_covered: 2,
  applications: 9,
  unconfirmed_accounts: 14,
};

const paso = (key: string, count: number, prev: number | null, altas: number) => ({
  key,
  count,
  pct_of_previous: prev === null ? null : prev === 0 ? null : (count / prev) * 100,
  pct_of_signups: altas === 0 ? null : (count / altas) * 100,
});
const serie = (keys: string[], counts: number[]) =>
  keys.map((k, i) => paso(k, counts[i], i === 0 ? null : counts[i - 1], counts[0]));
const W_KEYS = ["signups", "email_confirmed", "profile_complete", "first_application", "first_shift_confirmed"];
const E_KEYS = ["signups", "email_confirmed", "profile_created", "first_shift_published", "first_shift_covered"];
const W_VERIF = ["identity_submitted", "identity_verified"];
const E_VERIF = ["verification_submitted", "verified"];
// La verificación se cuenta sobre «perfil completo/creado» (el tercer paso).
const rama = (keys: string[], counts: number[], perfil: number, altas: number) =>
  keys.map((k, i) => paso(k, counts[i], perfil, altas));
const funnel = (days: number, w: number[], e: number[], wv: number[], ev: number[]) => ({
  days,
  start: "2026-12-13T03:00:00Z",
  end: "2026-12-20T03:00:00Z",
  workers: serie(W_KEYS, w),
  employers: serie(E_KEYS, e),
  workers_verification: rama(W_VERIF, wv, w[2], w[0]),
  employers_verification: rama(E_VERIF, ev, e[2], e[0]),
});
export const FUNNEL_7 = funnel(7, [9, 7, 7, 3, 2], [8, 7, 6, 2, 1], [5, 4], [5, 4]);
export const FUNNEL_30 = funnel(30, [40, 30, 28, 12, 7], [20, 18, 15, 5, 3], [20, 15], [10, 8]);
export const FUNNEL_VACIO = funnel(7, [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0], [0, 0]);

const user = (id: string, name: string, role: string, verified: boolean, extra = {}) => ({
  id,
  email: `${name.split(" ")[0].toLowerCase()}@mail.com`,
  full_name: name,
  role,
  status: "active",
  is_verified: verified,
  created_at: "2026-09-01T12:00:00Z",
  photo_url: null,
  ...extra,
});
const ANA = user("u-ana", "Ana Mozo", "worker", false);
const PEPE = user("u-pepe", "Pepe Bodegón", "employer", true);
const ROOT = user("u-root", "Rita Admin", "admin", false);

const STATS = {
  total_users: 12,
  workers: 7,
  employers: 4,
  admins: 1,
  active: 11,
  suspended: 1,
  verified: 9,
  coverage_sample_size: 5,
  avg_time_to_fill_minutes: 8,
  pct_filled_under_10_min: 80,
  shift_assignment_rate_sample_size: 0,
  shift_assignment_rate_pct: null,
  shift_completion_rate_sample_size: 0,
  shift_completion_rate_pct: null,
  application_acceptance_sample_size: 0,
  application_to_acceptance_rate_pct: null,
  no_show_sample_size: 0,
  no_show_rate_pct: null,
  worker_completion_repeat_sample_size: 0,
  worker_completion_repeat_rate_pct: null,
  employer_return_30d_sample_size: 0,
  employer_return_30d_rate_pct: null,
};
const PS = (n: number) => ({
  start: "2026-12-13T03:00:00Z",
  end: "2026-12-20T03:00:00Z",
  shifts_published: n,
  shifts_covered: n - 2,
  covered_pct: 80,
  covered_under_10_min_pct: 60,
  avg_minutes_to_cover: 12,
  applications: 40,
  median_minutes_to_cover: 9,
  short_notice_covered: 5,
  short_notice_under_10_min_pct: 50,
  fulfilled: 6,
  fulfilled_pct: 90,
  active_companies: 8,
  companies_with_covered: 6,
});

type Opts = {
  hoy?: "ok" | "error";
  embudo?: "ok" | "vacio" | "error";
  queries?: string[];
  funnelQueries?: string[];
};

async function setup(page: Page, o: Opts = {}) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(ADMIN)));
  await page.route("**/api/v1/identity/claims/pending/summary", (r) =>
    r.fulfill(json({ total: 3, waiting_application: 1, oldest_submitted_at: null }))
  );
  await page.route("**/api/v1/identity/claims/pending", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/support/tickets?**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/leads/summary**", (r) =>
    r.fulfill(json({ counts: { nuevo: 4 }, total: 4 }))
  );
  await page.route("**/api/v1/admin/stats", (r) => r.fulfill(json(STATS)));
  await page.route("**/api/v1/admin/today", (r) =>
    r.fulfill(json({ urgent_uncovered: 2, no_shows_today: 1 }))
  );
  await page.route("**/api/v1/admin/today-numbers", (r) =>
    o.hoy === "error" ? r.fulfill(json({ detail: "Falló" }, 500)) : r.fulfill(json(HOY))
  );
  await page.route("**/api/v1/admin/period-metrics**", (r) =>
    r.fulfill(json({ days: 7, current: PS(10), previous: PS(8), signups_by_origin: [] }))
  );
  await page.route("**/api/v1/admin/weekly-metrics**", (r) => r.fulfill(json({ weeks: [] })));
  await page.route("**/api/v1/admin/subscription-stats", (r) =>
    r.fulfill(
      json({
        mrr_ars: "0",
        total_companies: 4,
        companies_by_plan: { inicial: 4 },
        companies_at_plan_limit: 0,
        billing_enabled: false,
        companies_with_chosen_plan: {},
        committed_companies: 0,
        committed_mrr_ars: "0",
      })
    )
  );
  await page.route("**/api/v1/admin/funnel**", (r) => {
    const period = new URL(r.request().url()).searchParams.get("period");
    o.funnelQueries?.push(period ?? "");
    if (o.embudo === "error") return r.fulfill(json({ detail: "Falló" }, 500));
    if (o.embudo === "vacio") return r.fulfill(json(FUNNEL_VACIO));
    return r.fulfill(json(period === "30" ? FUNNEL_30 : FUNNEL_7));
  });
  await page.route(/\/api\/v1\/admin\/users\?/, (r) => {
    const url = new URL(r.request().url());
    o.queries?.push(url.search);
    const days = url.searchParams.get("inactive_days");
    const role = url.searchParams.get("role");
    const verified = url.searchParams.get("verified");
    let people = [ANA, PEPE, ROOT];
    if (days) {
      people = [
        user("w-nunca", "Nora Nunca", "worker", false, { last_activity_at: null }),
        user("w-vieja", "Vera Vieja", "worker", true, { last_activity_at: "2026-11-03T15:00:00Z" }),
        user("e-nunca", "Local Nunca", "employer", false, { last_activity_at: null }),
        user("e-viejo", "Local Viejo", "employer", true, { last_activity_at: "2026-10-20T15:00:00Z" }),
      ];
    }
    people = people.filter(
      (p) =>
        (!role || p.role === role) && (verified === null || String(p.is_verified) === verified)
    );
    return r.fulfill(json(people));
  });
  await page.route("**/api/v1/admin/users/u-ana", (r) =>
    r.fulfill(
      json({
        user: ANA,
        worker: null,
        company: null,
        recent_shifts: [],
        tickets: [],
        identity_status: "pendiente",
      })
    )
  );
}

const sinScrollLateral = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  ).toBe(true);

for (const [nombre, ancho] of [
  ["celular", 390],
  ["compu", 1280],
] as const) {
  test.describe(`${nombre} (${ancho} px)`, () => {
    test.use({ viewport: { width: ancho, height: 900 } });

    test("Hoy: «Hoy en números» va debajo de lo urgente y trae los cinco números", async ({ page }) => {
      await setup(page);
      await page.goto("/admin");
      const bloque = page.getByTestId("hoy-en-numeros");
      await expect(bloque).toBeVisible();
      await expect(bloque.getByText("3 · 1")).toBeVisible();
      await expect(bloque.getByText("Altas: trabajadores · comercios")).toBeVisible();
      await expect(bloque.getByText("Turnos publicados")).toBeVisible();
      await expect(bloque.getByText("Turnos cubiertos (la persona confirmó)")).toBeVisible();
      await expect(bloque.getByText("Postulaciones")).toBeVisible();
      await expect(bloque.getByText("Cuentas con email sin confirmar (total)")).toBeVisible();
      await expect(bloque.getByText("14", { exact: true })).toBeVisible();
      // Lo urgente sigue arriba.
      const urgentes = await page.getByText("Urgentes sin cubrir").first().boundingBox();
      const numeros = await bloque.boundingBox();
      expect(urgentes!.y).toBeLessThan(numeros!.y);
      await sinScrollLateral(page);
    });

    test("Hoy: si falla, el bloque dice el error y reintenta sin tocar lo urgente", async ({ page }) => {
      await setup(page, { hoy: "error" });
      await page.goto("/admin");
      const bloque = page.getByTestId("hoy-en-numeros");
      await expect(bloque.getByRole("button", { name: /Reintentar/ })).toBeVisible();
      await expect(page.getByText("Urgentes sin cubrir").first()).toBeVisible();
    });

    test("Métricas: el embudo de los dos roles, y cambia con el período", async ({ page }) => {
      const funnelQueries: string[] = [];
      await setup(page, { funnelQueries });
      await page.goto("/admin/metricas");
      const trabajadores = page.getByTestId("embudo-workers");
      const comercios = page.getByTestId("embudo-employers");
      await expect(trabajadores).toBeVisible();
      await expect(trabajadores.getByText("Perfil completo (zona y oficio)")).toBeVisible();
      await expect(trabajadores.getByText("Primer turno confirmado")).toBeVisible();
      await expect(trabajadores.getByText("67 % del paso anterior · 22 % de las altas")).toBeVisible();
      await expect(comercios.getByText("Primer turno cubierto")).toBeVisible();
      await expect(comercios.getByText("50 % del paso anterior · 13 % de las altas")).toBeVisible();
      // La verificación va aparte, debajo, con su título y sobre el perfil.
      const verifTrab = page.getByTestId("embudo-verificacion-workers");
      const verifCom = page.getByTestId("embudo-verificacion-employers");
      await expect(page.getByText("Verificación (no es requisito para postularse)")).toBeVisible();
      await expect(page.getByText("Verificación (no es requisito para publicar)")).toBeVisible();
      await expect(verifTrab.getByText("Identidad verificada")).toBeVisible();
      await expect(verifTrab.getByText("71 % de quienes completaron el perfil · 56 % de las altas")).toBeVisible();
      await expect(verifCom.getByText("Comercio verificado")).toBeVisible();
      await expect(verifCom.getByText("67 % de quienes crearon el perfil · 50 % de las altas")).toBeVisible();
      // No son pasos del embudo.
      await expect(trabajadores.getByText("Identidad verificada")).toHaveCount(0);
      await expect(comercios.getByText("Comercio verificado")).toHaveCount(0);
      await sinScrollLateral(page);

      await page.getByRole("button", { name: "Últimos 30 días" }).click();
      await expect(trabajadores.getByText("Altas").first()).toBeVisible();
      await expect.poll(() => funnelQueries).toContain("30");
      await expect(trabajadores.getByText("58 % del paso anterior · 18 % de las altas")).toBeVisible();
    });

    test("Métricas: sin altas en el período no hay porcentajes inventados", async ({ page }) => {
      await setup(page, { embudo: "vacio" });
      await page.goto("/admin/metricas");
      await expect(page.getByText("Ninguna alta en el período.")).toHaveCount(2);
    });

    test("Métricas: si el embudo falla, el resto de la pantalla sigue y se puede reintentar", async ({
      page,
    }) => {
      await setup(page, { embudo: "error" });
      await page.goto("/admin/metricas");
      const embudo = page.getByTestId("embudo-altas");
      await expect(embudo.getByRole("button", { name: /Reintentar/ })).toBeVisible();
      await expect(page.getByText("Turnos publicados").first()).toBeVisible();
    });

    test("Personas: «Inactivos» se combina con el rol, cambia de lapso y dice desde cuándo", async ({
      page,
    }) => {
      const queries: string[] = [];
      await setup(page, { queries });
      await page.goto("/admin/personas");
      await expect(page.getByText("Ana Mozo")).toBeVisible();
      // Sin el filtro, la fila no habla de actividad.
      await expect(page.getByTestId("actividad-fila")).toHaveCount(0);

      await page.getByRole("button", { name: "Inactivos" }).click();
      await expect(page.getByText("Nora Nunca")).toBeVisible();
      await expect.poll(() => queries.some((q) => q.includes("inactive_days=14"))).toBe(true);
      await expect(page.getByText("Nunca se postuló")).toBeVisible();
      await expect(page.getByText("Sin actividad desde 3/11/2026")).toBeVisible();
      await expect(page.getByText("Nunca publicó")).toBeVisible();
      await expect(page.getByText("Sin actividad desde 20/10/2026")).toBeVisible();

      await page.getByRole("button", { name: "30 días", exact: true }).click();
      await expect.poll(() => queries.some((q) => q.includes("inactive_days=30"))).toBe(true);

      await page.getByRole("button", { name: "Comercios" }).click();
      await expect
        .poll(() => queries.some((q) => q.includes("role=employer") && q.includes("inactive_days=30")))
        .toBe(true);
      await expect(page.getByText("Nora Nunca")).toHaveCount(0);
      await expect(page.getByText("Local Viejo")).toBeVisible();
      await sinScrollLateral(page);

      // Apagarlo vuelve a la lista de siempre.
      await page.getByRole("button", { name: "Inactivos" }).click();
      await expect(page.getByText("Pepe Bodegón")).toBeVisible();
      await expect(page.getByTestId("actividad-fila")).toHaveCount(0);
    });

    test("Personas: cada fila y la ficha dicen si el email está confirmado, sin mezclarlo con la identidad", async ({
      page,
    }) => {
      await setup(page);
      await page.goto("/admin/personas");
      const filaAna = page.getByRole("link", { name: /Ana Mozo/ });
      await expect(filaAna.getByText("Email sin confirmar")).toBeVisible();
      const filaPepe = page.getByRole("link", { name: /Pepe Bodegón/ });
      // En el celular sólo se marca lo que falta; en la compu, los dos.
      await expect(filaPepe).toBeVisible();
      if (ancho < 1024) await expect(filaPepe.getByText(/Email (sin )?confirmado/)).toHaveCount(0);
      else await expect(filaPepe.getByText("Email confirmado")).toBeVisible();
      // Las cuentas admin no llevan la marca.
      const filaAdmin = page.getByRole("link", { name: /Rita Admin/ });
      await expect(filaAdmin).toBeVisible();
      await expect(filaAdmin.getByText(/Email (sin )?confirmado/)).toHaveCount(0);

      await filaAna.click();
      await expect(page.getByText("Email sin confirmar").first()).toBeVisible();
      await expect(page.getByText("Identidad en revisión")).toBeVisible();
      await expect(page.getByText("Email confirmado")).toHaveCount(0);
    });
  });
}
