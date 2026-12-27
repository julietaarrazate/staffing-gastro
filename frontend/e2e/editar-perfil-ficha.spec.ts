import { test, expect, type Page } from "@playwright/test";
import { deContrato, opcionesDeContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Editar perfil» de quien trabaja como ficha (segunda vuelta, 2026-12-27): el
 * bloque con lo que ve el comercio, las tarjetas que se tocan, «Disponible» en
 * verde, la zona como lista y los años de oficio con − y +. El guardado por
 * partes sigue en `editar-perfil-por-partes.spec.ts`.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
type Cuerpo = Record<string, unknown>;

const PERFIL: Cuerpo = {
  city: "Palermo, CABA",
  latitude: -34.5775,
  longitude: -58.4256,
  skills: ["mozo", "bartender"],
  years_experience: 6,
  bio: "Seis años en salón y barra.",
  languages: ["Español", "Inglés"],
  certifications: ["Manipulación de alimentos"],
  cv_file: null,
  cv_url: null,
  cv_filename: null,
  is_available: true,
  rating: 4.8,
  events_completed: 23,
  identidad_verificada: true,
  photo_url: null,
};

const NUEVA: Cuerpo = {
  city: null,
  latitude: null,
  longitude: null,
  skills: [],
  years_experience: 0,
  bio: null,
  languages: [],
  certifications: [],
  rating: 0,
  events_completed: 0,
  identidad_verificada: false,
};

async function abrir(page: Page, extra: Cuerpo = {}, sinPerfil = false) {
  const estado = { perfil: deContrato("perfil_trabajador", { ...PERFIL, ...extra }) as unknown as Cuerpo, puts: [] as Cuerpo[] };
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(opcionesDeContrato("auth_me_worker", { full_name: "Vera Díaz" })));
  await page.route("**/api/v1/workers/me/profile", (r) => {
    if (r.request().method() === "PUT") {
      const cuerpo = r.request().postDataJSON() as Cuerpo;
      estado.puts.push(cuerpo);
      estado.perfil = { ...estado.perfil, ...cuerpo };
    } else if (sinPerfil) {
      return r.fulfill(json({ detail: "No existe" }, 404));
    }
    return r.fulfill(json(estado.perfil));
  });
  await page.goto("/profile/edit");
  await expect(page.getByRole("button", { name: /^Zona\s/ })).toBeVisible();
  return estado;
}

const bloque = (page: Page) => page.getByTestId("bloque-perfil");

test("el bloque dice cómo la ve el comercio: nombre, zona, identidad y las tres cifras", async ({ page }) => {
  await abrir(page);
  await expect(page.getByRole("heading", { name: "Así te ve el comercio" })).toBeVisible();
  for (const texto of ["Vera Díaz", "Palermo, CABA", "Identidad verificada", "VD"]) {
    await expect(bloque(page)).toContainText(texto);
  }
  await expect(bloque(page)).toContainText(/4,8\s*Reputación/);
  await expect(bloque(page)).toContainText(/23\s*Turnos/);
  await expect(bloque(page)).toContainText(/6\s*Años/);
  // Ninguna acción en tomate en la ficha.
  await expect(page.getByRole("button", { name: "Guardar" })).toHaveCount(0);
});

test("quien recién empieza no ve ceros ni una identidad que no verificó", async ({ page }) => {
  await abrir(page, NUEVA);
  await expect(bloque(page)).toContainText("Nuevo en Oído");
  await expect(bloque(page)).not.toContainText(/Reputación|Turnos|Años|Identidad verificada|0/);
  for (const invita of ["Elegí tu oficio", "Elegí tu zona", "Contá tu experiencia", "Sumá idiomas y cursos", "Subí tu CV"]) {
    await expect(page.getByRole("button", { name: new RegExp(invita) })).toBeVisible();
  }
  await expect(page.getByTestId("falta")).toHaveCount(5);
});

test("sin perfil todavía, el rótulo no promete que ya la ven y no hay dónde subir la foto", async ({ page }) => {
  await abrir(page, NUEVA, true);
  await expect(page.getByRole("heading", { name: "Así te va a ver el comercio" })).toBeVisible();
  await expect(page.getByRole("button", { name: /foto de perfil/ })).toHaveCount(0);
});

test("la cámara para cambiar la foto está en el bloque y se puede tocar", async ({ page }) => {
  // El guardado de la foto se prueba en `WorkerProfileForm.foto.test.tsx` (sin Cloudinary).
  await abrir(page);
  const camara = bloque(page).getByRole("button", { name: "Subir foto de perfil" });
  const caja = (await camara.boundingBox())!;
  expect(Math.min(caja.width, caja.height)).toBeGreaterThanOrEqual(44);
});

test("«Disponible» dice con palabras cuándo no lo está", async ({ page }) => {
  await abrir(page);
  const interruptor = page.getByRole("switch", { name: "Disponible para tomar turnos" });
  await expect(interruptor).toContainText("Disponiblepara tomar turnos");
  await interruptor.click();
  await expect(interruptor).toContainText("No disponible");
  expect((await interruptor.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("la zona se busca y se toca: sale la misma ciudad, provincia y coordenadas", async ({ page }) => {
  const estado = await abrir(page);
  await page.getByRole("button", { name: /^Zona\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Zona" });
  await expect(hoja.getByRole("radio", { name: "Palermo" })).toBeChecked();
  await hoja.getByRole("searchbox", { name: "Buscar barrio" }).fill("nunez");
  await expect(hoja.getByRole("radio")).toHaveCount(1);
  // Enter en el buscador no guarda.
  await hoja.getByRole("searchbox", { name: "Buscar barrio" }).press("Enter");
  await hoja.getByRole("radio", { name: "Núñez" }).check();
  expect(estado.puts).toHaveLength(0);
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0]).toMatchObject({ city: "Núñez, CABA", latitude: -34.546, longitude: -58.4569 });
});

test("la zona de otra provincia se elige desde su renglón", async ({ page }) => {
  const estado = await abrir(page);
  await page.getByRole("button", { name: /^Zona\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Zona" });
  await hoja.getByRole("combobox", { name: "Provincia" }).selectOption({ label: "Santa Fe" });
  await hoja.getByRole("radio", { name: "Rosario" }).check();
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0].city).toBe("Rosario, Santa Fe");
});

test("«Usar mi ubicación» nombra el barrio y entrega las coordenadas del teléfono", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -34.5875, longitude: -58.4538 });
  const estado = await abrir(page);
  await page.getByRole("button", { name: /^Zona\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Zona" });
  await hoja.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(hoja.getByRole("status")).toContainText("Listo");
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0]).toMatchObject({ latitude: -34.5875, longitude: -58.4538 });
  expect(estado.puts[0].city).toMatch(/, CABA$/);
});

test("si niega la ubicación se explica y la zona queda como estaba", async ({ page }) => {
  const estado = await abrir(page);
  await page.getByRole("button", { name: /^Zona\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Zona" });
  await hoja.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(hoja.getByRole("status")).toContainText("Activá los permisos de ubicación");
  await expect(hoja.getByRole("radio", { name: "Palermo" })).toBeChecked();
  expect(estado.puts).toHaveLength(0);
});

test("los años de oficio suben y bajan sin inventar un número", async ({ page }) => {
  const estado = await abrir(page, { years_experience: 0 });
  await page.getByRole("button", { name: /^Oficio\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Oficio" });
  const anios = hoja.getByRole("textbox", { name: "Años de oficio" });
  const menos = hoja.getByRole("button", { name: "Un año menos de oficio" });
  const mas = hoja.getByRole("button", { name: "Un año más de oficio" });
  await expect(anios).toHaveValue("");
  await expect(menos).toHaveAttribute("aria-disabled", "true");
  await mas.click();
  await mas.click();
  await expect(anios).toHaveValue("2");
  await menos.click();
  await menos.click();
  await expect(anios).toHaveValue("");
  await mas.click();
  await expect(hoja.getByText("1 año de oficio", { exact: true })).toHaveCount(1);
  await anios.fill("80");
  await expect(mas).toHaveAttribute("aria-disabled", "true");
  await anios.fill("7");
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0].years_experience).toBe(7);
});

test("a 320 px y con la letra al doble nada se sale a lo ancho", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await abrir(page, { skills: ["encargado_salon", "personal_eventos", "maestranza"] });
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  const entra = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await entra()).toBe(true);
  for (const parte of [/^Zona\s/, /^Oficio\s/]) {
    await page.getByRole("button", { name: parte }).click();
    const hoja = page.getByRole("dialog");
    await expect(hoja).toBeVisible();
    await expect.poll(() => hoja.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(hoja).toHaveCount(0);
  }
});

test("usar la ubicación limpia lo buscado: en una provincia corta la lista no queda vacía", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -32.8895, longitude: -68.8458 });
  await abrir(page);
  await page.getByRole("button", { name: /^Zona\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Zona" });
  await hoja.getByRole("searchbox", { name: "Buscar barrio" }).fill("palermo");
  await hoja.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(hoja.getByRole("status")).toContainText("Listo");
  await expect(hoja.getByRole("radio", { name: "Mendoza Capital" })).toBeChecked();
});

test("en los años de oficio lo que se ve es lo que se guarda", async ({ page }) => {
  const estado = await abrir(page);
  await page.getByRole("button", { name: /^Oficio\s/ }).click();
  const hoja = page.getByRole("dialog", { name: "Oficio" });
  const anios = hoja.getByRole("textbox", { name: "Años de oficio" });
  for (const [escrito, visto] of [["99", "80"], ["ab", ""], ["", ""], ["00", ""], ["07", "7"], ["99", "80"]]) {
    await anios.fill(escrito);
    await expect(anios).toHaveValue(visto);
  }
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0].years_experience).toBe(80);
});

for (const [tema, tinta] of [["light", "rgb(10, 10, 10)"], ["dark", "rgb(255, 255, 255)"]] as const) {
  test(`${tema}: el puesto elegido se distingue por el aro de tinta`, async ({ page }) => {
    await abrir(page);
    await setTheme(page, tema);
    await page.reload();
    await page.getByRole("button", { name: /^Oficio\s/ }).click();
    const hoja = page.getByRole("dialog");
    const aro = (nombre: string) =>
      hoja.getByRole("button", { name: nombre }).locator(":scope > span").first().evaluate((e) => getComputedStyle(e).boxShadow);
    expect(await aro("Bartender")).toContain(tinta);
    expect(await aro("Barista")).not.toContain(tinta);
  });
}

for (const [ancho, alto] of [[360, 640], [1024, 560]]) {
  test(`a ${ancho} × ${alto} la cruz sigue a la vista al deslizar la parte`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await abrir(page);
    await page.getByRole("button", { name: /^Oficio\s/ }).click();
    const dialogo = page.getByRole("dialog", { name: "Oficio" });
    await dialogo.getByRole("button", { name: "Ver más puestos" }).click();
    const ultimo = dialogo.getByRole("button", { name: "Maestranza y limpieza" });
    await expect(ultimo).toBeVisible();
    await page.waitForTimeout(600); // la hoja termina de subir
    const corrido = await dialogo.evaluate((e) => ((e.scrollTop = e.scrollHeight), e.scrollTop));
    expect(corrido).toBeGreaterThan(0);
    const cruz = dialogo.getByRole("button", { name: "Cerrar" });
    await expect(cruz).toHaveCount(1);
    await expect(cruz).toBeInViewport({ ratio: 1 });
    // Nada la tapa y ella no tapa lo último de la lista.
    expect(await cruz.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    await ultimo.click({ trial: true });
    await cruz.click();
    await expect(dialogo).toHaveCount(0);
  });
}

test("con la letra al doble los rótulos de las cifras no se pegan ni se parten", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await abrir(page, { events_completed: 123, years_experience: 12 });
  const rotulos = () =>
    bloque(page).evaluate((b) =>
      [...b.querySelectorAll("p")]
        .filter((p) => /^(Reputación|Turnos|Años)$/.test(p.textContent ?? ""))
        .map((p) => {
          const rango = document.createRange();
          rango.selectNodeContents(p);
          const cajas = [...rango.getClientRects()];
          return { izq: cajas[0].left, der: cajas[0].right, y: cajas[0].top, renglones: cajas.length };
        }),
    );
  const normal = await page.setViewportSize({ width: 390, height: 844 }).then(rotulos);
  expect(new Set(normal.map((r) => Math.round(r.y))).size).toBe(1);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  const grandes = await rotulos();
  expect(grandes).toHaveLength(3);
  grandes.forEach((r, i) => {
    expect(r.renglones).toBe(1);
    const otro = grandes[i + 1];
    if (otro && Math.abs(otro.y - r.y) < 5) expect(otro.izq - r.der).toBeGreaterThanOrEqual(8);
  });
});

test("con la letra al 200 % en 320 px la cifra de los años se ve entera", async ({ page }) => {
  await abrir(page, { years_experience: 12 });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await page.getByRole("button", { name: /Mozo\/a/ }).first().click();
  const cifra = page.getByRole("textbox", { name: "Años de oficio" });
  await expect(cifra).toHaveValue("12");
  const [ancho, lugar] = await cifra.evaluate((e) => [e.scrollWidth, e.clientWidth]);
  expect(ancho).toBeLessThanOrEqual(lugar);
});

for (const ancho of [1024, 1440, 1920]) {
  test(`a ${ancho} las dos columnas arrancan a la misma altura`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await abrir(page);
    const arriba = (nombre: string) =>
      page.getByRole("heading", { name: nombre }).evaluate((h) => Math.round(h.nextElementSibling!.getBoundingClientRect().top));
    expect(await arriba("Tu ficha")).toBe(await arriba("Así te ve el comercio"));
  });
}
