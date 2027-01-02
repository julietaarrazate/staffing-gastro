import { test, expect, type Page } from "@playwright/test";
import { AHORA_JUEVES, blockExternalHosts, injectSession, isoDesdeJueves, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Buscar y «Mis turnos» con un evento (ADR-0064): «3 mozos» son tres turnos
 * iguales. Se ve una tarjeta por puesto, postularse una vez vale para todos y
 * «Retirar» retira de todos.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const WORKER = { id: "u", email: "w@oido.test", full_name: "Sofía Demo", role: "worker", status: "activo", is_active: true, is_verified: true };

const turno = (id: string, position: string, pay: string, lugares: number | null, extra: Record<string, unknown> = {}) => ({
  id, company_id: "c", position, quantity: 1, start_at: isoDesdeJueves(2, "10:00"), end_at: isoDesdeJueves(2, "17:00"), pay_amount: pay, currency: "ARS",
  tips: true, meal: false, dress_code: null, urgent: false, address: null, city: "Palermo, CABA", latitude: -34.585, longitude: -58.43,
  title: lugares === null ? null : "Aperol", description: null, event_id: lugares === null ? null : "ev", event_name: lugares === null ? null : "Aperol",
  equal_places_open: lugares, status: "publicado", worker_profile_id: null, created_at: "2026-11-01T12:00:00-03:00",
  company_name: "Mi comercio", company_logo_url: null, company_verified: false, ...extra,
});
const MOZOS = ["m1", "m2", "m3"].map((id) => turno(id, "mozo", "50000", 3));
const BARRA = ["b1", "b2"].map((id) => turno(id, "bartender", "60000", 2));
const SUELTO = turno("s1", "runner", "30000", null);

type Postulacion = { id: string; shift_id: string; worker_profile_id: string; status: string; created_at: string; motivo: null; se_ofrecio_para_ya: boolean; shift: unknown };

/** La API simulada con la regla del servidor: postularse a uno crea una fila
 *  por lugar igual y retirar las retira todas. */
async function preparar(page: Page, theme: "light" | "dark", { turnos = [...MOZOS, ...BARRA, SUELTO], yaPostulado = false } = {}) {
  // «Mis turnos» filtra por semana: con el reloj en un jueves, el turno del
  // sábado cae siempre en la semana que se ve. Contando desde hoy, fallaba los
  // sábados y domingos, cuando «en dos días» ya es la semana siguiente.
  await page.clock.setFixedTime(AHORA_JUEVES);
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  // Sin la hoja que ofrece los avisos después de la primera postulación.
  await page.addInitScript(() => localStorage.setItem("staffya_push_prompt_shown", "1"));
  await blockExternalHosts(page);
  const iguales = (id: string) => turnos.filter((t) => t.position === turnos.find((x) => x.id === id)!.position);
  let filas: Postulacion[] = [];
  const postular = (id: string) => {
    for (const t of iguales(id)) {
      filas.push({ id: `a-${t.id}`, shift_id: t.id, worker_profile_id: "w", status: "pendiente", created_at: isoDesdeJueves(0, "09:00"), motivo: null, se_ofrecio_para_ya: false, shift: t });
    }
  };
  if (yaPostulado) postular("m1");
  const pedidos: string[] = [];
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(WORKER)));
  await page.route("**/api/v1/shifts/feed*", (r) => r.fulfill(json(turnos)));
  await page.route("**/api/v1/applications/mine*", (r) => r.fulfill(json(filas)));
  await page.route("**/api/v1/applications/shifts/*", (r) => {
    const id = r.request().url().split("/").pop()!;
    pedidos.push(`postular ${id}`);
    postular(id);
    return r.fulfill(json(filas.find((f) => f.shift_id === id), 201));
  });
  await page.route("**/api/v1/applications/*/withdraw", (r) => {
    const id = r.request().url().split("/").at(-2)!.replace("a-", "");
    pedidos.push(`retirar ${id}`);
    const fuera = new Set(iguales(id).map((t) => t.id));
    filas = filas.filter((f) => !fuera.has(f.shift_id));
    return r.fulfill(json({ id: `a-${id}`, status: "retirada" }));
  });
  return pedidos;
}

const fondo = (page: Page, indice: number) =>
  page.getByTestId("buscar-card").nth(indice).getByRole("button", { name: "Postularme" }).evaluate((el) => getComputedStyle(el).backgroundImage + " " + getComputedStyle(el).backgroundColor);

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: una tarjeta por puesto del evento, con un solo tomate`, async ({ page }) => {
    await preparar(page, theme);
    await page.goto("/buscar");
    const tarjetas = page.getByTestId("buscar-card");
    await expect(tarjetas).toHaveCount(3);
    await expect(page.getByTestId("buscar-resumen")).toContainText("3 turnos");
    const mozo = tarjetas.filter({ hasText: "Mozo/a" });
    await expect(mozo).toContainText("Evento · Aperol");
    await expect(mozo.getByTestId("buscar-lugares")).toHaveText("3 lugares");
    await expect(tarjetas.filter({ hasText: "Bartender" }).getByTestId("buscar-lugares")).toHaveText("2 lugares");
    // Un turno suelto, como siempre.
    const suelto = tarjetas.filter({ hasText: "Runner" });
    await expect(suelto.getByTestId("buscar-lugares")).toHaveCount(0);
    await expect(suelto).not.toContainText("Evento");
    // El primero en tomate; los demás, llenos (negro de día, blanco de noche).
    const lleno = theme === "light" ? "rgb(10, 10, 10)" : "rgb(255, 255, 255)";
    expect(await fondo(page, 0)).not.toContain(lleno);
    expect(await fondo(page, 1)).toContain(lleno);
    expect(await fondo(page, 2)).toContain(lleno);
  });

  test(`${theme}: postularse vale para los 3 lugares y «Retirar» retira de verdad`, async ({ page }) => {
    const pedidos = await preparar(page, theme, { turnos: [...MOZOS] });
    await page.goto("/buscar");
    const tarjeta = page.getByTestId("buscar-card");
    await tarjeta.getByRole("button", { name: "Postularme" }).click();
    await expect(tarjeta).toHaveCount(1);
    await expect(tarjeta.getByTestId("buscar-postulado")).toContainText("Te postulaste");
    await expect(tarjeta.getByTestId("buscar-postulado")).toContainText("Vale para los 3 lugares");
    await expect(tarjeta.getByRole("button", { name: "Postularme" })).toHaveCount(0);
    const retirar = tarjeta.getByRole("button", { name: "Retirar" });
    expect((await retirar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await retirar.click();
    await expect(tarjeta.getByRole("button", { name: "Postularme" })).toBeVisible();
    expect(pedidos).toEqual(["postular m1", "retirar m1"]);
  });
}

test("«No, gracias» esconde el grupo entero", async ({ page }) => {
  await preparar(page, "light", { turnos: [...MOZOS, SUELTO] });
  await page.goto("/buscar");
  await page.getByTestId("buscar-card").first().getByRole("button", { name: "No, gracias" }).click();
  await expect(page.getByTestId("buscar-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Mozo/a" })).toHaveCount(0);
});

test("un turno suelto postulado dice «Te postulaste», sin hablar de lugares", async ({ page }) => {
  await preparar(page, "light", { turnos: [SUELTO] });
  await page.goto("/buscar");
  await page.getByRole("button", { name: "Postularme" }).click();
  await expect(page.getByTestId("buscar-postulado")).toContainText("Te postulaste");
  await expect(page.getByTestId("buscar-postulado")).not.toContainText("lugares");
});

test("compu: la tarjeta agrupada queda en su lugar al postularse", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await preparar(page, "light");
  await page.goto("/buscar");
  const tarjetas = page.getByTestId("buscar-card");
  await expect(tarjetas).toHaveCount(3);
  const mozo = tarjetas.filter({ hasText: "Mozo/a" });
  await expect(mozo.getByTestId("buscar-lugares")).toHaveText("3 lugares");
  await mozo.getByRole("button", { name: "Postularme" }).click();
  await expect(mozo.getByTestId("buscar-postulado")).toContainText("Vale para los 3 lugares");
  await expect(tarjetas).toHaveCount(3);
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: en la compu, con la primera ya postulada el tomate pasa a la que sigue`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await preparar(page, theme);
    await page.goto("/buscar");
    const tarjetas = page.getByTestId("buscar-card");
    await tarjetas.first().getByRole("button", { name: "Postularme" }).click();
    await expect(tarjetas.first().getByTestId("buscar-postulado")).toBeVisible();
    const tomates = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main .fila-buscar-celda button")].map((b) =>
          getComputedStyle(b).backgroundImage.includes("rgb(184, 50, 28)") ? b.closest("[data-turno-id]")!.getAttribute("data-turno-id") : null
        ).filter(Boolean)
      );
    await expect.poll(tomates).toEqual(["b1"]);
    // Con el mouse sobre la postulada (queda «elegida») el tomate no se pierde.
    await tarjetas.first().hover();
    await expect.poll(tomates).toEqual(["b1"]);
    // Y sobre otra, pasa a ésa: sigue habiendo uno solo.
    await tarjetas.nth(2).hover();
    await expect.poll(tomates).toEqual(["s1"]);
  });
}

test("Inicio (celular): una sola tarjeta por grupo", async ({ page }) => {
  await preparar(page, "light");
  await page.goto("/feed");
  await expect(page.getByRole("heading", { name: "Para vos" })).toBeVisible();
  // Tres grupos: uno va de recomendado y los otros dos en «Cerca tuyo».
  await expect(page.getByRole("button", { name: /^Descubrir rápido/ })).toContainText("los 3 turnos");
});

test("Inicio (tablet): después de postularse, los lugares iguales no ofrecen «Postularme»", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1000 });
  const pedidos = await preparar(page, "light", { turnos: [...MOZOS, SUELTO] });
  await page.goto("/feed");
  const tarjetas = page.getByTestId("feed-grid-card");
  await expect(tarjetas).toHaveCount(2);
  const mozo = tarjetas.filter({ hasText: "Mozo/a" });
  await mozo.getByRole("button", { name: "Postularme" }).click();
  await expect(mozo.getByText("Postulado")).toBeVisible();
  await expect(tarjetas).toHaveCount(2);
  await expect(mozo.getByRole("button", { name: "Postularme" })).toHaveCount(0);
  expect(pedidos).toEqual(["postular m1"]);
});

test("Mapa: después de postularse a un lugar, salen los iguales", async ({ page }) => {
  const pedidos = await preparar(page, "light", { turnos: [...MOZOS, SUELTO] });
  await page.goto("/map");
  const mozos = page.getByRole("heading", { name: "Mozo/a" });
  await expect(mozos.first()).toBeVisible();
  // Se postula desde la ficha del primero.
  await page.getByRole("button", { name: "Postularme" }).first().click();
  const ficha = page.getByRole("dialog");
  await ficha.getByRole("button", { name: "Postularme" }).click();
  await expect.poll(() => pedidos).toEqual(["postular m1"]);
  // Sin recargar: salen los tres lugares y queda sólo el turno suelto.
  await expect(mozos).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Runner" }).first()).toBeVisible();
});

for (const ancho of [390, 1280]) {
  test(`${ancho}px: «Mis turnos» muestra una sola postulación por grupo`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    const pedidos = await preparar(page, "light", { turnos: [...MOZOS], yaPostulado: true });
    await page.goto("/my-shifts");
    await page.getByRole("button", { name: /^Postulaciones/ }).click();
    await expect(page.getByRole("button", { name: /^Postulaciones/ })).toContainText("1");
    await expect(page.getByTestId("postulacion-evento")).toHaveCount(1);
    await expect(page.getByTestId("postulacion-evento")).toHaveText("Evento Aperol · vale para 3 lugares");
    const cancelar = page.getByRole("button", { name: "Cancelar postulación" });
    await expect(cancelar).toHaveCount(1);
    await cancelar.click();
    await page.getByRole("button", { name: "Sí, cancelar" }).click();
    await expect(page.getByTestId("postulacion-evento")).toHaveCount(0);
    await expect(page.getByText("No tenés postulaciones activas")).toBeVisible();
    expect(pedidos).toEqual(["retirar m1"]);
  });
}

/** Nada se sale de la pantalla ni de su caja. */
async function entra(page: Page, testid: string) {
  const ancho = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
  const afuera = await page.getByTestId(testid).first().evaluate((caja, ancho) => {
    const marco = caja.getBoundingClientRect();
    return [caja, ...caja.querySelectorAll("*")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > Math.min(marco.right, ancho) + 1 || r.left < marco.left - 1);
      })
      .map((el) => `${el.tagName} ${el.textContent?.slice(0, 30)}`);
  }, ancho);
  expect(afuera).toEqual([]);
}

for (const theme of ["light", "dark"] as const) {
  for (const [nombre, ancho, letra] of [["320 px", 320, 100], ["letra al 200 %", 390, 200]] as const) {
    test(`${theme}, ${nombre}: la tarjeta agrupada y la postulación agrupada no se salen`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await preparar(page, theme, { turnos: [...MOZOS] });
      const agrandar = () => page.addStyleTag({ content: `html { font-size: ${letra}% !important; }` });
      await page.goto("/buscar");
      await agrandar();
      const tarjeta = page.getByTestId("buscar-card");
      await expect(tarjeta.getByTestId("buscar-lugares")).toBeVisible();
      await entra(page, "buscar-card");
      await tarjeta.getByRole("button", { name: "Postularme" }).click();
      await expect(tarjeta.getByTestId("buscar-postulado")).toContainText("Vale para los 3 lugares");
      await expect(tarjeta.getByRole("button", { name: "Retirar" })).toBeVisible();
      await entra(page, "buscar-card");
      await page.goto("/my-shifts");
      await agrandar();
      await page.getByRole("button", { name: /^Postulaciones/ }).click();
      await expect(page.getByTestId("postulacion-evento")).toBeVisible();
      await entra(page, "postulacion-evento");
      const boton = (await page.getByRole("button", { name: "Cancelar postulación" }).boundingBox())!;
      expect(boton.x).toBeGreaterThanOrEqual(0);
      expect(boton.x + boton.width).toBeLessThanOrEqual(ancho);
    });
  }
}
