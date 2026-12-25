import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, isoEnDias, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato, respuesta } from "./contrato";

/**
 * «Invitar a mi turno» (ADR-0046, pedido de Julieta 2026-12-20): el comercio
 * invita a mano, persona por persona, desde la ficha, desde Buscar con
 * `?turno=` y desde «Recomendados»; quien trabaja dice «Voy» o «No puedo»
 * desde el Inicio o desde «Mis turnos». El panel avisa cuando los postulantes
 * no se pueden elegir todavía y empuja a invitar cuando nadie se postuló.
 * Capturas en claro y oscuro, a 390 y 1280.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };

const turno = (id: string, extra: Record<string, unknown> = {}) => ({
  id, company_id: "c1", position: "mozo", quantity: 1, start_at: isoEnDias(2, "20:00"), end_at: isoEnDias(3, "01:00"), pay_amount: "45000",
  currency: "ARS", tips: false, meal: false, dress_code: null, urgent: false, address: null, city: "Palermo, CABA", latitude: null, longitude: null,
  title: null, description: null, status: "publicado", worker_profile_id: null, created_at: "2026-12-19T12:00:00-03:00",
  company_name: "Bar Central", company_logo_url: null, company_verified: false, apply_commits: false, is_editable: true, ...extra,
});

const FICHA = {
  id: "wp-1", user_id: "u-9", full_name: "Vera Mozo", photo_url: null, birth_date: null, age: 29, city: "Palermo, CABA",
  bio: "Seis años en salón y barra.", latitude: null, longitude: null, skills: ["mozo"], years_experience: 6, languages: [], certifications: [],
  cv_url: null, cv_filename: null, cv_kind: null, is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.95, cancellations: 0,
  no_shows: 0, badges: [], level: "plata", identidad_verificada: true, verificacion_requerida: true,
};

async function base(page: Page, theme: "light" | "dark", ancho: number) {
  await page.setViewportSize({ width: ancho, height: ancho < 768 ? 844 : 900 });
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
}

async function comoComercio(page: Page, theme: "light" | "dark", ancho: number) {
  await base(page, theme, ancho);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) =>
    r.fulfill(json({ id: "c1", user_id: "u-e", name: "Bar Central", logo_url: null, category: null, description: null, address: "Honduras 5200", city: "Palermo, CABA", latitude: -34.5875, longitude: -58.4257, capacity: null, opening_hours: null, rating: 4.5, events_published: 0, on_time_payment_rate: 1, late_cancellations: 0 })),
  );
}

const ambares = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("button, a")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && (s.backgroundImage.includes("rgb(184, 50, 28)") || s.backgroundColor === "rgb(184, 50, 28)");
      })
      .map((e) => (e.textContent ?? "").trim()),
  );

for (const theme of ["light", "dark"] as const) {
  for (const ancho of [390, 1280]) {
    test(`${theme} ${ancho}: invitar desde la ficha manda la invitación al turno elegido`, async ({ page }) => {
      await comoComercio(page, theme, ancho);
      await page.route("**/api/v1/favorites/**", (r) => r.fulfill(json({ is_favorite: false })));
      await page.route("**/api/v1/workers/wp-1", (r) => r.fulfill(json(FICHA)));
      await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json([turno("s1"), turno("s2", { status: "confirmado" })])));
      let enviado: unknown = null;
      await page.route("**/api/v1/shifts/s1/invitations", (r) => {
        if (r.request().method() === "POST") {
          enviado = r.request().postDataJSON();
          return r.fulfill(json({ id: "i1", shift_id: "s1", worker_profile_id: "wp-1", worker_name: "Vera Mozo", status: "vigente", created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 4 * 3_600_000).toISOString(), responded_at: null, shift_waiting_count: 1 }, 201));
        }
        return r.fulfill(json([]));
      });
      await page.goto("/workers/wp-1");
      const boton = page.getByTestId("invitar-a-turno");
      await expect(boton).toBeEnabled();
      await boton.click();
      const lista = page.getByTestId("invitar-turnos");
      // Sólo el turno que sigue buscando.
      await expect(lista.locator("li")).toHaveCount(1);
      await page.screenshot({ path: test.info().outputPath(`ficha-elegir-turno-${theme}-${ancho}.png`) });
      await lista.getByRole("button", { name: "Invitar" }).click();
      await expect(lista.getByTestId("invitada")).toBeVisible();
      expect(enviado).toEqual({ worker_profile_id: "wp-1" });
    });
  }

  test(`${theme}: en la ficha, sin «Recibo turnos» o sin verificar, el botón queda apagado y dice por qué`, async ({ page }) => {
    await comoComercio(page, theme, 390);
    await page.route("**/api/v1/favorites/**", (r) => r.fulfill(json({ is_favorite: false })));
    await page.route("**/api/v1/workers/wp-1", (r) => r.fulfill(json({ ...FICHA, is_available: false })));
    await page.goto("/workers/wp-1");
    await expect(page.getByTestId("invitar-a-turno")).toBeDisabled();
    await expect(page.getByTestId("invitar-motivo")).toHaveText("No está recibiendo turnos ahora");
    await page.route("**/api/v1/workers/wp-1", (r) => r.fulfill(json({ ...FICHA, identidad_verificada: false })));
    await page.reload();
    await expect(page.getByTestId("invitar-motivo")).toHaveText("Todavía no verificó su identidad");
    await page.screenshot({ path: test.info().outputPath(`ficha-sin-verificar-${theme}-390.png`) });
  });

  for (const ancho of [390, 1280]) {
    test(`${theme} ${ancho}: Buscar con ?turno= trae «Invitar» por persona, salvo a quien no verificó`, async ({ page }) => {
      await comoComercio(page, theme, ancho);
      await page.route("**/api/v1/matching/search**", (r) =>
        r.fulfill(json([
          { profile_id: "w1", user_id: "u1", full_name: "Sofía Ramírez", photo_url: null, rating: 4.6, distance_km: 1.2, latitude: -34.585, longitude: -58.43, skills: ["mozo"], is_live: false, position_updated_at: null, identidad_verificada: true, falta_verificar: false },
          { profile_id: "w2", user_id: "u2", full_name: "Lucas Medina", photo_url: null, rating: 0, distance_km: 2.4, latitude: -34.58, longitude: -58.42, skills: ["mozo"], is_live: false, position_updated_at: null, identidad_verificada: false, falta_verificar: true },
          { profile_id: "w3", user_id: "u3", full_name: "Ana Paz", photo_url: null, rating: 4.9, distance_km: 3, latitude: -34.59, longitude: -58.41, skills: ["mozo"], is_live: false, position_updated_at: null, identidad_verificada: true, falta_verificar: false },
        ])),
      );
      await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(turno("s1"))));
      let posts = 0;
      await page.route("**/api/v1/shifts/s1/invitations", (r) => {
        if (r.request().method() === "POST") {
          posts++;
          return r.fulfill(json({ id: "i2", shift_id: "s1", worker_profile_id: "w1", worker_name: "Sofía Ramírez", status: "vigente", created_at: new Date().toISOString(), expires_at: new Date().toISOString(), responded_at: null, shift_waiting_count: 2 }, 201));
        }
        return r.fulfill(json([{ id: "i0", shift_id: "s1", worker_profile_id: "w3", worker_name: "Ana Paz", status: "vigente", created_at: null, expires_at: new Date().toISOString(), responded_at: null }]));
      });
      await page.goto("/search?turno=s1&skill=mozo");
      // En el celular la lista vive en la hoja: se despliega al máximo.
      if (ancho < 768) await page.locator(".mapa-hoja").locator("..").locator(".cursor-grab").click();
      await expect(page.getByTestId("buscar-invitando").filter({ visible: true })).toBeVisible();
      const filas = page.getByTestId("persona-con-invitar").filter({ visible: true });
      await expect(filas).toHaveCount(3);
      // Ana ya estaba invitada; Lucas no verificó: no hay «Invitar».
      await expect(filas.nth(2).getByTestId("invitada")).toBeVisible();
      await expect(filas.nth(1).getByRole("button", { name: "Invitar" })).toHaveCount(0);
      await expect(filas.nth(1)).toContainText("Sin verificar");
      await page.screenshot({ path: test.info().outputPath(`buscar-con-turno-${theme}-${ancho}.png`) });
      await filas.nth(0).getByRole("button", { name: "Invitar" }).click();
      await expect(filas.nth(0).getByTestId("invitada")).toBeVisible();
      expect(posts).toBe(1);
      // No hay botón masivo.
      await expect(page.getByRole("button", { name: /Invitar a los/ })).toHaveCount(0);
    });
  }
}

// --- Quien trabaja -----------------------------------------------------------------

const invitacion = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, status, created_at: new Date(Date.now() - 10 * 60_000).toISOString(), expires_at: new Date(Date.now() + 50 * 60_000).toISOString(),
  responded_at: null, shift: turno(`s-${id}`, { start_at: isoEnDias(1, "21:00"), end_at: isoEnDias(2, "02:00") }), ...extra,
});

async function comoTrabajador(page: Page, theme: "light" | "dark", ancho: number, invitaciones: unknown[]) {
  await base(page, theme, ancho);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_worker", { full_name: "Sofía Demo" }))));
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill(json(deContrato("perfil_trabajador", { city: "Palermo, CABA", skills: ["mozo"] }))),
  );
  await page.route("**/api/v1/shifts/invitations/mine", (r) => r.fulfill(json(invitaciones)));
}

for (const theme of ["light", "dark"] as const) {
  for (const ancho of [390, 1280]) {
    test(`${theme} ${ancho}: el Inicio muestra «Te invitaron» con «Voy» en tomate y la nota; «Voy» confirma`, async ({ page }) => {
      await comoTrabajador(page, theme, ancho, [invitacion("i1", "vigente")]);
      const vistos: unknown[] = [];
      await page.route("**/api/v1/shifts/invitations/i1/accept", (r) => {
        vistos.push(r.request().postDataJSON());
        return r.fulfill(json(turno("s-i1", { status: "confirmado" })));
      });
      await page.goto("/feed");
      const seccion = page.getByTestId("te-invitaron");
      await expect(seccion).toBeVisible();
      await expect(seccion).toContainText("Bar Central te invita");
      await expect(seccion.getByTestId("nota-voy")).toHaveText("Al tocar «Voy» quedás confirmado para este turno.");
      const tomates = await ambares(page);
      expect(tomates.filter((t) => t === "Voy")).toHaveLength(1);
      await page.screenshot({ path: test.info().outputPath(`inicio-te-invitaron-${theme}-${ancho}.png`) });
      await seccion.getByTestId("invitacion-voy").click();
      await expect(page.getByText("¡Listo! Quedaste confirmado")).toBeVisible();
      // Con «Voy» viaja el horario y el pago que decía la tarjeta.
      expect(vistos).toEqual([{ start_at: isoEnDias(1, "21:00"), end_at: isoEnDias(2, "02:00"), pay_amount: "45000" }]);
    });
  }

  test(`${theme}: el comercio cambió el horario mientras lo miraba: «Voy» no confirma y la tarjeta dice cómo era`, async ({ page }) => {
    const vieja = invitacion("i1", "vigente");
    const nueva = { ...vieja, shift: { ...vieja.shift, end_at: isoEnDias(2, "06:00") } };
    const lista = [vieja];
    await comoTrabajador(page, theme, 390, lista);
    const vistos: { end_at: string }[] = [];
    await page.route("**/api/v1/shifts/invitations/i1/accept", (r) => {
      const visto = r.request().postDataJSON() as { end_at: string };
      vistos.push(visto);
      lista[0] = nueva;
      return visto.end_at === nueva.shift.end_at
        ? r.fulfill(json({ ...nueva.shift, status: "confirmado" }))
        : r.fulfill(json(respuesta("turno_cambio_confirmar"), 409));
    });
    await page.goto("/my-shifts?tab=invitaciones");
    const tarjeta = page.getByTestId("tarjeta-invitacion");
    await expect(tarjeta).toContainText("21:00 a 02:00");
    await expect(tarjeta.getByTestId("invitacion-cambio")).toHaveCount(0);
    await tarjeta.getByTestId("invitacion-voy").click();

    await expect(page.getByText("El local cambió este turno mientras lo mirabas.")).toBeVisible();
    await expect(tarjeta).toContainText("21:00 a 06:00");
    await expect(tarjeta.getByTestId("invitacion-cambio")).toHaveText("El local lo cambió mientras lo mirabas. Antes era de 21:00 a 02:00.");
    await page.screenshot({ path: test.info().outputPath(`invitacion-cambio-${theme}.png`) });
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/voy-cambio-${theme}.png` });

    // El segundo «Voy» ya es para lo nuevo.
    await tarjeta.getByTestId("invitacion-voy").click();
    await expect(page.getByText("¡Listo! Quedaste confirmado")).toBeVisible();
    expect(vistos.map((v) => v.end_at)).toEqual([vieja.shift.end_at, nueva.shift.end_at]);
  });

  test(`${theme}: «Mis turnos» → Invitaciones: el 409 dice «Este turno ya se cubrió»`, async ({ page }) => {
    await comoTrabajador(page, theme, 390, [
      invitacion("i1", "vigente"),
      invitacion("i2", "vencida", { expires_at: new Date(Date.now() - 60_000).toISOString() }),
      invitacion("i3", "rechazada"),
    ]);
    await page.route("**/api/v1/shifts/invitations/i1/accept", (r) => r.fulfill(json({ detail: "Este turno ya se cubrió" }, 409)));
    await page.goto("/my-shifts?tab=invitaciones");
    const lista = page.getByTestId("lista-invitaciones");
    await expect(lista.getByTestId("tarjeta-invitacion")).toHaveCount(3);
    await expect(lista.locator('[data-estado="vencida"]')).toContainText("Venció");
    await expect(lista.locator('[data-estado="rechazada"]')).toContainText("Dijiste que no");
    await page.screenshot({ path: test.info().outputPath(`mis-turnos-invitaciones-${theme}-390.png`), fullPage: true });
    await lista.getByTestId("invitacion-voy").click();
    await expect(page.getByText("Este turno ya se cubrió")).toBeVisible();
  });

  test(`${theme} 1280: «Mis turnos» → Invitaciones en la compu`, async ({ page }) => {
    await comoTrabajador(page, theme, 1280, [invitacion("i1", "vigente"), invitacion("i3", "cubierto")]);
    let rechazada = false;
    await page.route("**/api/v1/shifts/invitations/i1/decline", (r) => {
      rechazada = true;
      return r.fulfill({ status: 204, body: "" });
    });
    await page.goto("/my-shifts?tab=invitaciones");
    const lista = page.getByTestId("lista-invitaciones");
    await expect(lista.locator('[data-estado="cubierto"]')).toContainText("Ya se cubrió");
    await page.screenshot({ path: test.info().outputPath(`mis-turnos-invitaciones-${theme}-1280.png`) });
    await lista.getByTestId("invitacion-no-puedo").click();
    await expect(page.getByText("Le avisamos que no podés.")).toBeVisible();
    expect(rechazada).toBe(true);
  });
}

// --- El panel del comercio ------------------------------------------------------------

for (const theme of ["light", "dark"] as const) {
  for (const ancho of [390, 1280]) {
    test(`${theme} ${ancho}: postulantes sin verificar no piden elegir; «Ver postulantes» neutro e invitar a gente cerca`, async ({ page }) => {
      await comoComercio(page, theme, ancho);
      await page.route("**/api/v1/shifts/me", (r) =>
        r.fulfill(json([turno("s1", { start_at: isoEnDias(0, "23:00"), end_at: isoEnDias(1, "03:00"), pending_applicants_count: 2, eligible_applicants_count: 0, published_at: new Date(Date.now() - 30 * 60_000).toISOString(), invitations_waiting_count: 0, invitations_declined_count: 0, invitations_expired_count: 0 })])),
      );
      await page.goto("/shifts");
      if (ancho < 1024) {
        const aviso = page.getByTestId("panel-sin-verificar");
        await expect(aviso).toContainText("Se postularon 2, sin verificar");
        await expect(aviso.getByRole("link", { name: "Ver postulantes" })).toBeVisible();
        await expect(aviso.getByRole("link", { name: "Invitar gente cerca" })).toHaveAttribute("href", "/search?turno=s1&skill=mozo");
        await expect(page.getByTestId("panel-elegir")).toHaveCount(0);
      } else {
        const prota = page.getByTestId("panel-protagonista");
        await expect(prota).toContainText("2 postulantes sin verificar la identidad todavía");
        await expect(prota.getByRole("link", { name: "Ver postulantes" })).toBeVisible();
        await expect(prota.getByTestId("protagonista-invitar")).toHaveAttribute("href", "/search?turno=s1&skill=mozo");
      }
      expect(await ambares(page)).not.toContain("Ver postulantes");
      await page.screenshot({ path: test.info().outputPath(`panel-sin-verificar-${theme}-${ancho}.png`) });
    });

    test(`${theme} ${ancho}: pasado el plazo sin postulantes, el panel empuja a invitar gente cerca`, async ({ page }) => {
      await comoComercio(page, theme, ancho);
      await page.route("**/api/v1/shifts/me", (r) =>
        r.fulfill(json([turno("s1", { start_at: isoEnDias(2, "20:00"), pending_applicants_count: 0, eligible_applicants_count: 0, published_at: new Date(Date.now() - 5 * 3_600_000).toISOString(), invitations_waiting_count: 0, invitations_declined_count: 1, invitations_expired_count: 1 })])),
      );
      await page.goto("/shifts");
      if (ancho < 1024) {
        const nadie = page.getByTestId("panel-nadie");
        await expect(nadie).toContainText("Nadie se postuló todavía: invitá a gente cerca");
        await expect(nadie.getByTestId("panel-invitaciones")).toHaveText("1 dijo que no · 1 no respondió a tiempo");
        await expect(nadie.getByTestId("panel-invitar")).toHaveAttribute("href", "/search?turno=s1&skill=mozo");
      } else {
        const prota = page.getByTestId("panel-protagonista");
        await expect(prota).toContainText("Nadie se postuló todavía: invitá a gente cerca");
        await expect(prota.getByTestId("protagonista-invitar")).toBeVisible();
      }
      await page.screenshot({ path: test.info().outputPath(`panel-invitar-${theme}-${ancho}.png`) });
    });
  }
}

test("Recomendados: «Invitar» al lado de «Elegir»", async ({ page }) => {
  await comoComercio(page, "light", 390);
  await page.route("**/api/v1/shifts/s1", (r) => r.fulfill(json(turno("s1"))));
  await page.route("**/api/v1/applications/shifts/s1", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/shifts/s1/candidates**", (r) =>
    r.fulfill(json([
      { profile_id: "w1", user_id: "u1", full_name: "Sofía Ramírez", photo_url: null, rating: 4.6, score: 0.9, distance_km: 1.2, events_completed: 3, punctuality_rate: 1, years_experience: 2, badges: [], level: "bronce", identidad_verificada: true, falta_verificar: false },
      { profile_id: "w2", user_id: "u2", full_name: "Lucas Medina", photo_url: null, rating: 4.2, score: 0.8, distance_km: 2, events_completed: 1, punctuality_rate: 1, years_experience: 1, badges: [], level: "bronce", identidad_verificada: true, falta_verificar: false },
    ])),
  );
  let posts = 0;
  await page.route("**/api/v1/shifts/s1/invitations", (r) => {
    if (r.request().method() === "POST") {
      posts++;
      return r.fulfill(json({ id: "i9", shift_id: "s1", worker_profile_id: "w2", worker_name: "Lucas Medina", status: "vigente", created_at: null, expires_at: new Date().toISOString(), responded_at: null, shift_waiting_count: 1 }, 201));
    }
    return r.fulfill(json([]));
  });
  await page.goto("/shifts/s1/candidates?tab=recomendados");
  await page.getByRole("button", { name: /Recomendados/ }).or(page.getByRole("tab", { name: /Recomendados/ })).first().click();
  const invitar = page.getByRole("button", { name: "Invitar" });
  await expect(invitar).toHaveCount(2);
  await expect(page.getByRole("button", { name: /Elegir/ }).first()).toBeVisible();
  await invitar.nth(1).click();
  await expect(page.getByTestId("invitada")).toHaveCount(1);
  expect(posts).toBe(1);
});
