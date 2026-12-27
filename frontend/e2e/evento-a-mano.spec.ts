import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash, enDias, textosCortados } from "./mocks";
import {
  abrirHorario,
  almanaque,
  cerrarHoja,
  elegirDia,
  hoja,
  otroHorario,
  horarioPropio,
  renglonDelDia,
  renglonDe,
  seguir,
  sumarPuesto,
} from "./evento-pasos";

/**
 * «Publicar para un evento» hecho a mano (la opción D, 2026-12-27): el total que
 * manda, el día en el almanaque que se achica, los puestos en una tarjeta con
 * su ícono en gris, el horario en su hoja y el nombre escrito en el bloque negro.
 */
const TINTA = "rgb(10, 10, 10)";
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "user-1", email: "c@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true };
const PERFIL = { id: "c1", user_id: "user-1", name: "Bar La Esquina", address: "Honduras 5200, Palermo", city: "Palermo", latitude: -34.5875, longitude: -58.43 };
// Domingo 27 de diciembre de 2026, al mediodía en Argentina.
const AHORA = new Date("2026-12-27T12:00:00-03:00");

async function abrir(page: Page, ancho = 390, tema: "light" | "dark" = "light", alto = 844) {
  const pedidos: Record<string, unknown>[] = [];
  await page.setViewportSize({ width: ancho, height: alto });
  await page.clock.setFixedTime(AHORA);
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json(r.request().method() === "GET" ? [] : {})));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.route("**/api/v1/shifts/events", (r) => {
    pedidos.push(r.request().postDataJSON());
    return r.fulfill(json({ event_id: "ev-1", requested: 1, shifts: [{ id: "s" }] }, 201));
  });
  await page.goto("/shifts/new-event");
  await expect(almanaque(page)).toBeVisible();
  return pedidos;
}

const motivo = (page: Page) => page.getByTestId("motivo-continuar");
const botonSeguir = (page: Page) => page.getByRole("button", { name: "Seguir" });
const dia = (page: Page, nombre: RegExp) => almanaque(page).getByRole("button", { name: nombre });

/** ¿El botón se ve entero y es lo que se toca en su centro? */
const aLaVista = (page: Page) =>
  botonSeguir(page).evaluate((boton) => {
    const c = boton.getBoundingClientRect();
    const encima = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
    const barra = document.querySelector(".barra-app")?.getBoundingClientRect();
    // Apagado no recibe el toque: alcanza con que encima esté su propio pie.
    return c.top >= 0 && c.bottom <= (barra && barra.height > 0 ? barra.top : innerHeight) && boton.closest("[data-testid=pie-evento]")!.contains(encima);
  });

for (const [ancho, alto] of [[390, 844], [320, 568]] as const) {
  test(`«Seguir» está siempre a la vista a ${ancho} × ${alto}, arriba de la barra`, async ({ page }) => {
    await abrir(page, ancho, "light", alto);
    await expect.poll(() => aLaVista(page)).toBe(true);
    await sumarPuesto(page, /^Mozo/, "15000");
    await sumarPuesto(page, /^Bartender/, "18000");
    for (const y of [0, 200, 100000]) {
      await page.evaluate((arriba) => window.scrollTo(0, arriba), y);
      await expect.poll(() => aLaVista(page), `con la página en ${y}`).toBe(true);
    }
    // Entre el botón y la barra no asoma la lista que pasa por detrás.
    const tapa = await page.getByTestId("pie-evento").evaluate((pie) => {
      const despues = getComputedStyle(pie, "::after");
      const barra = document.querySelector(".barra-app")!.getBoundingClientRect();
      return {
        cubre: pie.getBoundingClientRect().bottom + (parseFloat(despues.height) || 0) >= barra.top,
        fondo: despues.backgroundColor,
      };
    });
    expect(tapa.cubre).toBe(true);
    expect(tapa.fondo).toMatch(/^rgb\(/);
  });
}

test("con el día elegido el almanaque se achica a un renglón, y con un toque vuelve", async ({ page }) => {
  await abrir(page);
  await expect(renglonDelDia(page)).toHaveCount(0);
  const altoAbierto = (await almanaque(page).boundingBox())!.height;
  expect(altoAbierto).toBeGreaterThan(250);

  await elegirDia(page, "2027-01-09");
  const renglon = renglonDelDia(page);
  await expect(renglon).toContainText("sábado 9 de enero");
  await expect(renglon).toContainText("Faltan 13 días");
  await expect(renglon).toHaveAttribute("aria-expanded", "false");
  await expect(renglon).toBeFocused();
  await expect(almanaque(page)).toBeHidden();
  // Cerrado no se lee ni recibe el foco.
  await expect(almanaque(page)).toHaveAttribute("inert", "");
  await expect(page.getByRole("button", { name: "Mes siguiente" })).toHaveCount(0);
  expect(await renglon.getAttribute("aria-controls")).toBe(await almanaque(page).getAttribute("id"));

  // Con teclado: se abre, se elige otro día y el foco vuelve al renglón.
  await page.keyboard.press("Enter");
  await expect(renglon).toHaveAttribute("aria-expanded", "true");
  await expect(renglon).toBeFocused();
  await expect(almanaque(page)).toBeVisible();
  await expect(dia(page, /^sábado 9 de enero$/)).toHaveAttribute("aria-pressed", "true");
  await dia(page, /^viernes 15 de enero$/).focus();
  await page.keyboard.press("Enter");
  await expect(renglon).toBeFocused();
  await expect(renglon).toContainText("viernes 15 de enero");
  await expect(renglon).toHaveAttribute("aria-expanded", "false");

  // Y con el mismo renglón se vuelve a cerrar.
  await renglon.click();
  await renglon.click();
  await expect(almanaque(page)).toBeHidden();

  // Al volver a la pantalla con el día puesto, arranca achicado.
  await page.reload();
  await expect(renglonDelDia(page)).toHaveAttribute("aria-expanded", "false");
  await expect(almanaque(page)).toBeHidden();
});

test("con «reducir movimiento» se achica sin animación", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(page);
  await dia(page, /^martes 29 de diciembre$/).click();
  expect(await almanaque(page).evaluate((e) => e.getBoundingClientRect().height)).toBe(0);
});

test("el total y las personas cambian al sumar; sin todos los pagos no se muestra un total", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000", 2);
  const total = page.getByTestId("total-evento");
  await expect(total).toContainText("$30.000");
  await expect(total).toContainText("por 2 personas");
});

test("el día en el almanaque y las horas con una franja y con − y +, y sale así al servidor", async ({ page }) => {
  const pedidos = await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000");
  await dia(page, /^jueves 31 de diciembre$/).click();
  await expect(renglonDelDia(page)).toContainText("Faltan 4 días");
  await expect(motivo(page)).toHaveText("Elegí a qué hora entran para seguir.");

  const h = await abrirHorario(page);
  const boton = (name: string) => h.caja.getByRole("button", { name, exact: true });
  await h.caja.getByRole("button", { name: /^Noche/ }).click();
  await expect(h.entra).toHaveValue("20:00");
  await expect(h.sale).toHaveValue("02:00");
  await expect(page.getByTestId("termina-otro-dia")).toHaveText("Termina el viernes 1 de enero");
  await boton("Salir media hora después").click();
  await boton("Entrar media hora antes").click();
  await expect(h.entra).toHaveValue("19:30");
  await expect(h.sale).toHaveValue("02:30");
  await h.listo();
  await expect(page.locator("#evento-horario-entra")).toContainText("19:30 a 02:30");
  await expect(page.locator("#evento-horario-entra")).toContainText("7 horas · termina el viernes 1");

  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Fin de año");
  await page.getByRole("button", { name: "Publicar evento" }).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
  expect(pedidos[0]).toMatchObject({ start_at: "2026-12-31T19:30:00-03:00", end_at: "2027-01-01T02:30:00-03:00" });
});

test("lo elegido a medias no inventa un horario y no se pierde al recargar", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  await expect(motivo(page)).toHaveText("Elegí el día del evento para seguir.");
  await dia(page, /^martes 29 de diciembre$/).click();
  await expect(motivo(page)).toHaveText("Elegí a qué hora entran para seguir.");
  await expect(botonSeguir(page)).toBeDisabled();

  await page.reload();
  await expect(renglonDelDia(page)).toContainText("martes 29 de diciembre");
  let h = await abrirHorario(page);
  await h.entra.fill("21:00");
  await h.listo();
  await expect(motivo(page)).toHaveText("Elegí a qué hora salen para seguir.");
  await page.reload();
  h = await abrirHorario(page);
  await expect(h.entra).toHaveValue("21:00");
  await expect(h.sale).toHaveValue("");
});

test("las horas sin día también se conservan", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  let h = await abrirHorario(page);
  await h.caja.getByRole("button", { name: /^Tarde/ }).click();
  await h.listo();
  await expect(motivo(page)).toHaveText("Elegí el día del evento para seguir.");
  await page.reload();
  h = await abrirHorario(page);
  await expect(h.entra).toHaveValue("16:00");
  await expect(h.sale).toHaveValue("20:00");
});

test("el nombre se escribe en el bloque negro y los extras son llaves", async ({ page }) => {
  const pedidos = await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  await elegirDia(page, "2026-12-31");
  const h = await abrirHorario(page);
  await h.caja.getByRole("button", { name: /^Noche/ }).click();
  await h.listo();
  await seguir(page);
  const nombre = page.getByLabel("Nombre del evento");
  await expect(nombre).toHaveAttribute("placeholder", "Ponele nombre");
  await nombre.fill("Fin de año");
  await nombre.press("Enter");
  await expect(nombre).toHaveValue("Fin de año");
  const comida = page.getByRole("switch", { name: "Incluye comida del personal" });
  await expect(comida).toContainText("Comida del personal");
  await comida.click();
  await expect(comida).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("Vestimenta (opcional)").fill("Camisa negra");
  await page.getByRole("button", { name: "Publicar evento" }).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
  expect(pedidos[0]).toMatchObject({ name: "Fin de año", meal: true, tips: false, dress_code: "Camisa negra" });
});

test("en la compu el total está en el Resumen y el bloque negro no lo repite", async ({ page }) => {
  await abrir(page, 1280);
  await sumarPuesto(page, /^Mozo/, "15000");
  await expect(page.getByTestId("publicar-costado").getByTestId("comanda-total")).toContainText("$15.000");
  await expect(page.getByTestId("total-evento")).toBeHidden();
});

test("en la compu, con el almanaque achicado, las listas usan el ancho", async ({ page }) => {
  await abrir(page, 1440);
  const ancho = async () => (await page.locator("#evento-puestos").boundingBox())!.width;
  const antes = await ancho();
  await elegirDia(page, "2026-12-31");
  await expect.poll(ancho).toBeGreaterThan(antes * 1.5);
});

test("un borrador con la fecha rota no tira la pantalla", async ({ page }) => {
  await abrir(page);
  await elegirDia(page, "2026-12-31");
  await page.evaluate(() => {
    const clave = "staffya:borrador:publicar-evento";
    const b = JSON.parse(sessionStorage.getItem(clave)!);
    Object.assign(b, { startAt: "20277-01-09T20:00", endAt: "20277-01-10T02:00", medias: { dia: "roto", entra: "99:99", sale: "02:00" } });
    // Al recargar, la pantalla no puede pisarlo antes de leerlo.
    const poner = sessionStorage.setItem.bind(sessionStorage);
    poner(clave, JSON.stringify(b));
    sessionStorage.setItem = () => {};
  });
  await page.reload();
  await expect(almanaque(page)).toBeVisible();
  await expect(renglonDelDia(page)).toHaveCount(0);
  const h = await abrirHorario(page);
  await expect(h.entra).toHaveValue("");
  await expect(h.sale).toHaveValue("02:00");
  await expect(page.getByText("Algo salió mal")).toHaveCount(0);
});

test("con un pago sin cargar (pedido del asistente) se dice cuál falta en vez de un total parcial", async ({ page }) => {
  await page.addInitScript(
    (draft) => sessionStorage.setItem("staffya_ai_event_draft", draft),
    JSON.stringify({
      event_positions: [
        { position: "mozo", quantity: 4, pay_amount: "30000", missing: [], assumptions: [] },
        { position: "bartender", quantity: 1, pay_amount: null, missing: [], assumptions: [] },
      ],
      start_at: `${enDias(30, "21:00")}:00-03:00`,
      end_at: null,
      pay_amount: null,
      urgent: false,
      tips: false,
      meal: false,
    })
  );
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.goto("/shifts/new-event?ai=1");
  const total = page.getByTestId("total-evento");
  await expect(total).toContainText("Falta el pago de Bartender");
  await expect(total).not.toContainText("$");
});

test("«−» de «Entra» cruza la medianoche llevando el día, también en un puesto", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  await dia(page, /^jueves 31 de diciembre$/).click();
  let h = await abrirHorario(page);
  await h.entra.fill("00:00");
  await h.sale.fill("06:00");
  await h.caja.getByRole("button", { name: "Entrar media hora antes" }).click();
  await expect(h.entra).toHaveValue("23:30");
  await h.listo();
  await expect(renglonDelDia(page)).toContainText("miércoles 30 de diciembre");
  h = await abrirHorario(page);
  await h.caja.getByRole("button", { name: "Entrar media hora después" }).click();
  await h.listo();
  await expect(renglonDelDia(page)).toContainText("jueves 31 de diciembre");

  await otroHorario(page, "Mozo/a");
  await page.getByRole("button", { name: "Entrar media hora antes, Mozo/a" }).click();
  await expect(horarioPropio(page).dia).toHaveValue("2026-12-30");
  await expect(horarioPropio(page).entra).toHaveValue("23:30");
  await expect(page.getByTestId("otro-dia")).toContainText("miércoles 30");
  await cerrarHoja(page);

  // Antes de hoy: el error de siempre.
  await elegirDia(page, "2026-12-27");
  h = await abrirHorario(page);
  await h.entra.fill("00:00");
  await h.caja.getByRole("button", { name: "Entrar media hora antes" }).click();
  await expect(h.caja.getByRole("alert").first()).toContainText("Ese inicio ya pasó");
});

test("«Sale» cruzando la hora de entrada: la duración nunca salta sin que se vea", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  await dia(page, /^jueves 31 de diciembre$/).click();
  const h = await abrirHorario(page);
  await h.entra.fill("20:00");
  await h.sale.fill("20:30");
  const error = h.caja.getByRole("alert");
  const antes = h.caja.getByRole("button", { name: "Salir media hora antes" });
  await antes.click();
  await expect(error).toContainText("distinto");
  await antes.click();
  await expect(error).toContainText("16 horas");
  await expect(page.getByTestId("termina-otro-dia")).toBeVisible();
  await h.listo();
  await expect(botonSeguir(page)).toBeDisabled();
});

test("al volver a la pantalla después de medianoche, «hoy» es el día nuevo", async ({ page }) => {
  await abrir(page);
  await expect(dia(page, /, hoy$/)).toHaveAccessibleName("domingo 27 de diciembre, hoy");
  await page.clock.setFixedTime(new Date("2026-12-28T00:05:00-03:00"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(dia(page, /, hoy$/)).toHaveAccessibleName("lunes 28 de diciembre, hoy");
});

for (const ancho of [320, 360]) {
  test(`a ${ancho} de ancho los cuatro horarios de siempre entran enteros en un renglón y se ven tocables`, async ({ page }) => {
    await abrir(page, ancho);
    const h = await abrirHorario(page);
    const grupo = h.caja.getByRole("group", { name: "Horarios de siempre" });
    const botones = grupo.getByRole("button");
    await expect(botones).toHaveText(["Mañana8 a 16", "Mediodía11 a 16", "Tarde16 a 20", "Noche20 a 2"]);
    expect(await textosCortados(grupo.locator("button, button span"))).toEqual([]);
    const cajas = await botones.evaluateAll((els) =>
      els.map((b) => {
        const c = b.getBoundingClientRect();
        return { arriba: Math.round(c.top), izquierda: c.left, derecha: c.right, alto: c.height };
      })
    );
    expect(new Set(cajas.map((c) => c.arriba)).size).toBe(1);
    for (const c of cajas) {
      expect(c.izquierda).toBeGreaterThanOrEqual(0);
      expect(c.derecha).toBeLessThanOrEqual(ancho);
      expect(c.alto).toBeGreaterThanOrEqual(44);
    }
    // Cada uno es una ficha suelta: fondo de tarjeta, aro y letra en tinta.
    for (let i = 0; i < 4; i++) {
      await expect(botones.nth(i)).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(botones.nth(i)).toHaveCSS("color", TINTA);
      await expect(botones.nth(i)).not.toHaveCSS("box-shadow", "none");
    }

    await botones.first().click();
    await expect(botones.first()).toHaveAttribute("aria-pressed", "true");
    await expect(botones.first()).toHaveCSS("background-color", TINTA);
    await expect(h.entra).toHaveValue("08:00");
    await expect(h.sale).toHaveValue("16:00");
  });
}

test("con el foco en «Vestimenta» se marca el renglón entero, redondeado, y no el campo", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  await elegirDia(page, "2026-12-31");
  const h = await abrirHorario(page);
  await h.caja.getByRole("button", { name: /^Noche/ }).click();
  await h.listo();
  await seguir(page);
  await page.getByRole("switch", { name: "Urgente" }).focus();
  await page.keyboard.press("Tab");
  const campo = page.getByLabel("Vestimenta (opcional)");
  await expect(campo).toBeFocused();
  await expect(campo).toHaveCSS("outline-style", "none");
  const renglon = campo.locator("xpath=ancestor::label");
  await expect(renglon).toHaveCSS("outline-style", "solid");
  expect(await renglon.evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius))).toBeGreaterThan(8);
});

/** El gris claro de los íconos y de «−» y «+», de día y de noche. */
const GRIS = { light: "rgb(244, 243, 242)", dark: "rgb(43, 43, 43)" } as const;
const TOMATE = "rgb(184, 50, 28)";

for (const tema of ["light", "dark"] as const) {
  test(`${tema}: los íconos y − + van en gris, el puesto elegido en tomate y las listas en tarjeta`, async ({ page }) => {
    await abrir(page, 390, tema);
    await sumarPuesto(page, /^Mozo/, "15000");
    await sumarPuesto(page, /^Bartender/, "18000");
    for (const oficio of ["mozo", "bartender"]) {
      const icono = page.locator(`[data-oficio="${oficio}"]`).first();
      await expect(icono).toHaveCSS("background-color", GRIS[tema]);
      await expect(icono).toHaveCSS("background-image", "none");
    }
    const lista = page.locator("#evento-puestos").locator("xpath=..");
    await expect(lista).toHaveCSS("border-top-left-radius", "22px");
    await expect(lista).toHaveCSS("background-color", tema === "light" ? "rgb(255, 255, 255)" : "rgb(31, 31, 31)");
    await expect(page.getByRole("heading", { name: "Puestos" })).toHaveCSS("text-transform", "uppercase");

    // Las flechas del mes van sobre el taco, que es blanco en los dos temas.
    await expect(page.getByRole("button", { name: "Mes siguiente" })).toHaveCSS("background-color", GRIS.light);
    await renglonDe(page, "Mozo/a").click();
    await expect(hoja(page, "Mozo/a").getByRole("button", { name: "Una persona más" }).locator("span")).toHaveCSS("background-color", GRIS[tema]);
    await cerrarHoja(page);
    // En la grilla el color dice cuál está elegido.
    await page.locator("#evento-puestos button").last().click();
    const nuevo = hoja(page, "Sumar un puesto");
    const runner = nuevo.getByRole("button", { name: /^Runner/ });
    await expect(runner.locator("[data-oficio]")).toHaveCSS("background-color", GRIS[tema]);
    await runner.click();
    await expect(runner.locator("[data-oficio]")).toHaveCSS("background-color", TOMATE);
    await expect(nuevo.locator('[aria-pressed="false"] [data-oficio]').first()).toHaveCSS("background-color", GRIS[tema]);
  });
}

test("el último paso lleva los íconos en gris", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/);
  await elegirDia(page, "2026-12-31");
  const h = await abrirHorario(page);
  await h.caja.getByRole("button", { name: /^Noche/ }).click();
  await h.listo();
  await seguir(page);
  await expect(page.locator('[data-oficio="mozo"]').first()).toHaveCSS("background-color", GRIS.light);
  const iconos = page.locator("#evento-extras li span[aria-hidden]:has(svg)");
  await expect(iconos).toHaveCount(4);
  for (let i = 0; i < 4; i++) await expect(iconos.nth(i)).toHaveCSS("background-color", GRIS.light);
});
