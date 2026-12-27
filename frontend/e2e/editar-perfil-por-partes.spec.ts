import { test, expect, type Page } from "@playwright/test";
import { deContrato, opcionesDeContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Editar perfil» de quien trabaja, por partes: un resumen donde cada renglón
 * dice lo cargado (o lo que falta) y abre sólo lo suyo, en una hoja que sube en
 * el celular y en un cartel desde 768 px. Guardar una parte manda lo mismo que
 * mandaba el formulario entero y no toca las otras.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
type Cuerpo = Record<string, unknown>;

const PERFIL = deContrato("perfil_trabajador", {
  city: "Retiro, CABA",
  latitude: -34.59,
  longitude: -58.37,
  skills: ["mozo", "bartender", "cajero"],
  years_experience: 4,
  bio: "Seis años en salón y barra.",
  languages: ["Español"],
  certifications: ["Manipulación de alimentos"],
  cv_file: null,
  cv_url: null,
  cv_filename: null,
  is_available: true,
}) as unknown as Cuerpo;

/** Un freno para dejar un pedido en camino hasta que la prueba lo suelte. */
function freno() {
  let soltar = () => {};
  const pasa = new Promise<void>((r) => (soltar = r));
  return { pasa, soltar };
}

async function abrir(
  page: Page,
  extra: Cuerpo = {},
  theme: "light" | "dark" = "light",
  antes: (estado: { sinPerfil: boolean }) => unknown = () => {}
) {
  const estado = {
    perfil: { ...PERFIL, ...extra } as Cuerpo,
    puts: [] as Cuerpo[],
    posts: [] as Cuerpo[],
    error: null as string | null,
    sinPerfil: false,
    /** Si está, el guardado espera a que se suelte. */
    enCamino: null as Promise<void> | null,
    /** El alta contesta 409: el perfil ya estaba. */
    yaExiste: false,
    /** El servidor guarda, pero la respuesta no llega. */
    sinContestar: false,
  };
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(opcionesDeContrato("auth_me_worker")));
  await page.route("**/api/v1/workers/me/profile", async (r) => {
    const metodo = r.request().method();
    if (metodo === "GET") {
      return r.fulfill(estado.sinPerfil ? json({ detail: "No existe" }, 404) : json(estado.perfil));
    }
    await estado.enCamino;
    if (estado.error) return r.fulfill(json({ detail: estado.error }, 400));
    const cuerpo = r.request().postDataJSON() as Cuerpo;
    if (metodo === "POST" && estado.yaExiste) {
      estado.sinPerfil = false;
      return r.fulfill(json({ detail: "Ya tenés un perfil" }, 409));
    }
    if (metodo === "POST") {
      estado.posts.push(cuerpo);
      estado.sinPerfil = false;
    } else estado.puts.push(cuerpo);
    estado.perfil = { ...estado.perfil, ...cuerpo };
    if (estado.sinContestar) return;
    return r.fulfill(json(estado.perfil));
  });
  await antes(estado);
  await page.goto("/profile/edit");
  await expect(renglon(page, "Zona")).toBeVisible();
  return estado;
}

const elegirPalermo = (page: Page) => parte(page, "Zona").getByRole("radio", { name: "Palermo" }).check();

// El nombre del renglón: el título, un espacio y lo que dice («CV-Vera.pdf» no es el renglón «CV»).
const renglon = (page: Page, titulo: string) => page.getByRole("button", { name: new RegExp(`^${titulo}\\s`) });
const parte = (page: Page, titulo: string) => page.getByRole("dialog", { name: titulo, exact: true });

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: a 390 × 844 el perfil se lee entero y cambiar la zona son tres toques`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const estado = await abrir(page, {}, theme);
    await expect(renglon(page, "Zona")).toHaveAccessibleName(/Zona\s+Retiro, CABA/);
    await expect(renglon(page, "Oficio")).toHaveAccessibleName(/Oficio\s+Mozo\/a, Bartender, Cajero\/a/);
    await expect(page.getByTestId("bloque-perfil")).toContainText(/4\s*Años/);
    await expect(renglon(page, "Sobre mí")).toContainText("Seis años en salón y barra.");
    for (const dato of ["Español", "Manipulación de alimentos"]) {
      await expect(renglon(page, "Idiomas y certificaciones")).toContainText(dato);
    }
    await expect(renglon(page, "CV")).toContainText("Subí tu CV");
    await expect(renglon(page, "CV").getByTestId("falta")).toBeVisible();
    await expect(page.getByTestId("falta")).toHaveCount(1);
    // Ni el porcentaje ni «4 de 5 partes»: es una idea sin decidir.
    await expect(page.getByText(/partes completas|%/)).toHaveCount(0);

    // Entero sin desplazar: «Disponible», lo último, queda arriba de la barra de abajo.
    const interruptor = (await page.getByRole("switch", { name: "Disponible para tomar turnos" }).boundingBox())!;
    const barra = (await page.locator(".barra-app:visible, nav:visible").last().boundingBox())!;
    expect(interruptor.y + interruptor.height).toBeLessThanOrEqual(Math.min(barra.y, 844) - 12);

    await renglon(page, "Zona").click(); // 1
    await parte(page, "Zona").getByRole("radio", { name: "Palermo" }).check(); // 2
    await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click(); // 3
    await expect(parte(page, "Zona")).toHaveCount(0);
    await expect(renglon(page, "Zona")).toContainText("Palermo, CABA");
    expect(estado.puts).toHaveLength(1);
    expect(estado.puts[0].city).toBe("Palermo, CABA");
  });
}

test("guardar una parte manda lo tocado y el resto como está en el servidor", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const estado = await abrir(page);
  await renglon(page, "Oficio").click();
  const hoja = parte(page, "Oficio");
  // Con la hoja abierta, otra pantalla guarda.
  estado.perfil = { ...estado.perfil, city: "Rosario, Santa Fe", latitude: -32.95, longitude: -60.64, is_available: false, bio: "Otra bio" };
  await hoja.getByRole("button", { name: "Runner" }).click();
  await hoja.getByRole("textbox", { name: "Años de oficio" }).fill("6");
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0]).toMatchObject({
    skills: ["mozo", "bartender", "cajero", "runner"],
    years_experience: 6,
    city: "Rosario, Santa Fe",
    latitude: -32.95,
    longitude: -60.64,
    is_available: false,
    bio: "Otra bio",
    languages: ["Español"],
    certifications: ["Manipulación de alimentos"],
    cv_url: null,
    cv_filename: null,
  });
  // El perfil entero, con la misma forma de siempre.
  expect(Object.keys(estado.puts[0]).sort()).toEqual([
    "bio", "birth_date", "certifications", "city", "cv_file", "cv_filename", "cv_url",
    "is_available", "languages", "latitude", "longitude", "photo_url", "skills", "years_experience",
  ]);
  await expect(renglon(page, "Oficio")).toContainText("Mozo/a, Bartender, Cajero/a, Runner");
  await expect(page.getByTestId("bloque-perfil")).toContainText(/6\s*Años/);
});

test("cerrar sin guardar conserva lo escrito, también si se sale de la pantalla y se vuelve", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const estado = await abrir(page);
  await renglon(page, "Sobre mí").click();
  const texto = parte(page, "Sobre mí").getByRole("textbox");
  await texto.fill("A medio escribir");
  await parte(page, "Sobre mí").getByRole("button", { name: "Cerrar" }).click();
  await expect(parte(page, "Sobre mí")).toHaveCount(0);
  await expect(renglon(page, "Sobre mí")).toContainText("Seis años en salón y barra.");
  await expect(renglon(page, "Sobre mí")).toContainText("Tenés cambios sin guardar");

  await renglon(page, "Sobre mí").click();
  await expect(texto).toHaveValue("A medio escribir");
  await page.keyboard.press("Escape");

  await page.goto("/profile/settings");
  await page.goto("/profile/edit");
  await renglon(page, "Sobre mí").click();
  await expect(texto).toHaveValue("A medio escribir");
  expect(estado.puts).toHaveLength(0);
});

test("un error del servidor se ve en la hoja y no se pierde lo escrito", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const estado = await abrir(page);
  estado.error = "Ese link no es válido";
  await renglon(page, "CV").click();
  const hoja = parte(page, "CV");
  await hoja.getByLabel("O pegá un link").fill("no es un link");
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(hoja.getByRole("alert")).toHaveText("Ese link no es válido");
  await expect(hoja.getByLabel("O pegá un link")).toHaveValue("no es un link");

  estado.error = null;
  await hoja.getByLabel("O pegá un link").fill("linkedin.com/in/vera");
  await expect(hoja.getByRole("alert")).toHaveCount(0);
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(hoja).toHaveCount(0);
  expect(estado.puts[0]).toMatchObject({ cv_url: "https://linkedin.com/in/vera", cv_file: null });
  await expect(renglon(page, "CV")).toContainText("Cargado como link");
});

test("cada habilidad lleva su ícono y la elegida, además, el tilde", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  await renglon(page, "Oficio").click();
  const grupo = parte(page, "Oficio").getByRole("group", { name: "Habilidades" });
  await grupo.getByRole("button", { name: "Ver más puestos" }).click();
  await expect(grupo.getByRole("button")).toHaveCount(20);
  const elegida = grupo.getByRole("button", { name: "Mozo/a" });
  const otra = grupo.getByRole("button", { name: "Barista" });
  for (const boton of [elegida, otra]) expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // El ícono no se cambia por el tilde: el tilde va aparte.
  await expect(elegida.locator('[data-oficio="mozo"]')).toHaveCount(1);
  await expect(elegida.locator("svg")).toHaveCount(2);
  await expect(otra.locator('[data-oficio="barista"]')).toHaveCount(1);
  await expect(otra.locator("svg")).toHaveCount(1);
});

test("«Disponible» queda a la vista y se guarda al tocarlo", async ({ page }) => {
  const estado = await abrir(page);
  const interruptor = page.getByRole("switch", { name: "Disponible para tomar turnos" });
  await interruptor.click();
  await expect.poll(() => estado.puts.length).toBe(1);
  expect(estado.puts[0]).toMatchObject({ is_available: false, city: "Retiro, CABA", years_experience: 4 });
  await expect(interruptor).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("status").filter({ hasText: "Perfil guardado" })).toBeVisible();
});

test("a 1280 la parte se abre en un cartel centrado, Escape la cierra y el foco vuelve al renglón", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const estado = await abrir(page);
  await renglon(page, "Idiomas y certificaciones").press("Enter");
  const cartel = parte(page, "Idiomas y certificaciones");
  await expect(cartel).toBeVisible();
  await expect(cartel.locator(":focus")).toHaveCount(1);
  // Centrado y angosto, no una hoja pegada abajo de borde a borde.
  await expect.poll(async () => {
    const c = (await cartel.boundingBox())!;
    return c.width < 700 && c.y > 20 && c.y + c.height < 780 && Math.abs(c.x + c.width / 2 - 640) < 12;
  }).toBe(true);
  await page.keyboard.press("Escape");
  await expect(cartel).toHaveCount(0);
  await expect(renglon(page, "Idiomas y certificaciones")).toBeFocused();

  await page.keyboard.press("Enter");
  await cartel.getByLabel("Idiomas").fill("Español, Inglés");
  await cartel.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(cartel).toHaveCount(0);
  await expect(renglon(page, "Idiomas y certificaciones")).toContainText("Español, Inglés");
  expect(estado.puts[0].languages).toEqual(["Español", "Inglés"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

const CLAVE = "staffya:borrador:editar-perfil";
const enElNavegador = (page: Page) => page.evaluate((k) => sessionStorage.getItem(k), CLAVE);
const SIN_GUARDAR = "Tenés cambios sin guardar";

/** Elige Palermo, toca «Guardar» con el servidor lento y cierra la hoja. */
async function guardarZonaYCerrar(page: Page) {
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click();
  await parte(page, "Zona").getByRole("button", { name: "Cerrar" }).click();
  await expect(parte(page, "Zona")).toHaveCount(0);
}

/** Sale de «Editar perfil» y vuelve sin recargar la app. */
async function salir(page: Page) {
  await page.getByRole("link", { name: "Volver al perfil" }).click();
  await expect(page).toHaveURL("/profile");
}

test("cerrar y reabrir con el guardado en camino no deja nada «sin guardar»", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  await guardarZonaYCerrar(page);
  await renglon(page, "Zona").click();
  f.soltar();
  await expect(parte(page, "Zona")).toHaveCount(0);
  await expect(renglon(page, "Zona")).toContainText("Palermo, CABA");
  await expect(renglon(page, "Zona")).not.toContainText(SIN_GUARDAR);
  expect(await enElNavegador(page)).toBeNull();
});

test("si el dato cambia después por otro lado, la parte muestra lo del servidor y no el borrador viejo", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  await guardarZonaYCerrar(page);
  await renglon(page, "Zona").click();
  f.soltar();
  // Al responder, la hoja reabierta se cierra.
  await expect(parte(page, "Zona")).toHaveCount(0);
  estado.perfil = { ...estado.perfil, city: "Rosario, Santa Fe", latitude: -32.95, longitude: -60.64 };
  // Recarga: se lee de nuevo, con lo que haya quedado en el navegador.
  await page.reload();
  await expect(renglon(page, "Zona")).toContainText("Rosario, Santa Fe");
  await renglon(page, "Zona").click();
  await expect(parte(page, "Zona").getByRole("radio", { name: "Rosario" })).toBeChecked();
  await expect(parte(page, "Zona").getByRole("combobox", { name: "Provincia" }).locator("option:checked")).toHaveText("Santa Fe");
});

test("salir con el guardado en camino y volver: queda lo guardado y ningún borrador", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  await guardarZonaYCerrar(page);
  await salir(page);
  await page.goBack();
  await expect(page).toHaveURL("/profile/edit");
  await page.waitForTimeout(500);
  f.soltar();
  await expect(renglon(page, "Zona")).toContainText("Palermo, CABA");
  await expect(renglon(page, "Zona")).not.toContainText(SIN_GUARDAR);
  expect(await enElNavegador(page)).toBeNull();
});

test("al cargar se descarta el borrador que ya coincide con el servidor", async ({ page }) => {
  await abrir(page, {}, "light", () =>
    page.addInitScript((k) => {
      sessionStorage.setItem(k, JSON.stringify({
        owner: "user-worker-1",
        partes: { sobre: { base: { bio: "Vieja" }, valores: { bio: "Seis años en salón y barra." } } },
      }));
    }, CLAVE)
  );
  await expect(renglon(page, "Sobre mí")).toContainText("Seis años en salón y barra.");
  await expect(renglon(page, "Sobre mí")).not.toContainText(SIN_GUARDAR);
  await expect.poll(() => enElNavegador(page)).toBeNull();
});

test("el borrador de otra cuenta en el mismo navegador no se muestra", async ({ page }) => {
  await abrir(page, {}, "light", () =>
    page.addInitScript((k) => {
      sessionStorage.setItem(k, JSON.stringify({
        owner: "otra-cuenta",
        partes: { sobre: { base: { bio: "" }, valores: { bio: "Texto de otra persona" } } },
      }));
    }, CLAVE)
  );
  await expect(renglon(page, "Sobre mí")).not.toContainText(SIN_GUARDAR);
  await renglon(page, "Sobre mí").click();
  await expect(parte(page, "Sobre mí").getByRole("textbox")).toHaveValue("Seis años en salón y barra.");
});

test("si el guardado falla con la hoja cerrada, el renglón lo dice y lo escrito sigue", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  estado.error = "No se pudo";
  await guardarZonaYCerrar(page);
  f.soltar();
  await expect(renglon(page, "Zona")).toContainText("No se pudo guardar. Tocá para reintentar");
  estado.error = null;
  await renglon(page, "Zona").click();
  await expect(parte(page, "Zona").getByRole("radio", { name: "Palermo" })).toBeChecked();
  await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(renglon(page, "Zona")).toContainText("Palermo, CABA");
  await expect(renglon(page, "Zona")).not.toContainText("No se pudo");
});

test("si la subida del CV falla con la hoja cerrada, el renglón lo dice", async ({ page }) => {
  await abrir(page);
  const f = freno();
  await page.route("**/api/v1/uploads/sign-cv", async (r) => {
    await f.pasa;
    await r.fulfill(json({ detail: "No se pudo firmar" }, 500));
  });
  await renglon(page, "CV").click();
  await parte(page, "CV")
    .locator('input[type="file"]')
    .setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await parte(page, "CV").getByRole("button", { name: "Cerrar" }).click();
  await expect(parte(page, "CV")).toHaveCount(0);
  f.soltar();
  await expect(renglon(page, "CV")).toContainText("No se pudo subir el archivo. Tocá para reintentar");
  await renglon(page, "CV").click();
  await expect(parte(page, "CV").getByText("No se pudo subir el archivo", { exact: true })).toBeVisible();
});

test("sin perfil: «Disponible» no se puede tocar mientras viaja el primer guardado", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  const f = freno();
  estado.enCamino = f.pasa;
  await guardarZonaYCerrar(page);
  const interruptor = page.getByRole("switch", { name: "Disponible para tomar turnos" });
  await expect(interruptor).toBeDisabled();
  f.soltar();
  await expect.poll(() => estado.posts.length).toBe(1);
  await expect(interruptor).toBeEnabled();
  await expect(interruptor).toHaveAttribute("aria-checked", "true");
});

test("sin perfil: el primer guardado lo crea con «Disponible» como quedó y lo demás vacío", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  await page.getByRole("switch", { name: "Disponible para tomar turnos" }).click();
  expect(estado.posts).toHaveLength(0);
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => estado.posts.length).toBe(1);
  expect(estado.posts[0]).toEqual({
    city: "Palermo, CABA",
    latitude: expect.any(Number),
    longitude: expect.any(Number),
    bio: null,
    skills: [],
    years_experience: 0,
    languages: [],
    certifications: [],
    is_available: false,
    cv_file: null,
    cv_url: null,
    cv_filename: null,
    photo_url: null,
    birth_date: null,
  });
  expect(estado.puts).toHaveLength(0);
});

test("si «Disponible» no se puede guardar, vuelve a como estaba y lo dice", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  estado.error = "No se pudo cambiar";
  const interruptor = page.getByRole("switch", { name: "Disponible para tomar turnos" });
  await interruptor.click();
  await expect(interruptor).toHaveAttribute("aria-checked", "false");
  f.soltar();
  await expect(interruptor).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("alert").filter({ hasText: "No se pudo cambiar" })).toBeVisible();
});

const NUNCA = () => new Promise<void>(() => {});
const TARDO = "El servidor tardó demasiado en responder.";
const REINTENTAR = "No se pudo guardar. Tocá para reintentar";

test("con un guardado sin respuesta, al volver la pantalla carga igual y se pone al día cuando contesta", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  await guardarZonaYCerrar(page);
  await salir(page);
  await page.goBack();
  await expect(renglon(page, "Zona")).toContainText(SIN_GUARDAR, { timeout: 8_000 });
  await expect(renglon(page, "Zona")).toContainText("Retiro, CABA");
  f.soltar();
  await expect(renglon(page, "Zona")).toContainText("Palermo, CABA");
  await expect(renglon(page, "Zona")).not.toContainText(SIN_GUARDAR);
});

test("un guardado sin respuesta se corta y la hoja lo dice", async ({ page }) => {
  const estado = await abrir(page);
  estado.enCamino = NUNCA();
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(parte(page, "Zona").getByText(TARDO)).toBeVisible({ timeout: 16_000 });
});

test("sin perfil: si el alta se creó pero no llegó la respuesta, reintentar no crea otra", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  estado.enCamino = NUNCA();
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  const guardar = parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true });
  await guardar.click();
  await expect(parte(page, "Zona").getByText(TARDO)).toBeVisible({ timeout: 16_000 });
  estado.sinPerfil = false;
  estado.enCamino = null;
  await guardar.click();
  await expect(parte(page, "Zona")).toHaveCount(0);
  expect(estado.puts).toHaveLength(1);
  expect(estado.posts).toHaveLength(0);
});

test("un link pegado mientras viaja un guardado sin cambios no se descarta", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  await renglon(page, "CV").click();
  await parte(page, "CV").getByRole("button", { name: "Guardar", exact: true }).click();
  await parte(page, "CV").getByRole("textbox").fill("https://ejemplo.com/cv.pdf");
  f.soltar();
  await expect(parte(page, "CV")).toHaveCount(0);
  await expect(renglon(page, "CV")).toContainText(SIN_GUARDAR);
  await renglon(page, "CV").click();
  await expect(parte(page, "CV").getByRole("textbox")).toHaveValue("https://ejemplo.com/cv.pdf");
});

test("mientras viaja un guardado el renglón dice «Guardando…»", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  const f = freno();
  estado.enCamino = f.pasa;
  await guardarZonaYCerrar(page);
  await expect(renglon(page, "Zona")).toContainText("Guardando…");
  await expect(renglon(page, "Zona")).not.toContainText(SIN_GUARDAR);
  f.soltar();
  await expect(renglon(page, "Zona")).not.toContainText("Guardando…");
});

test("si se va y el guardado falla, al volver el renglón lo dice", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  estado.error = "No pudimos validar la zona.";
  await guardarZonaYCerrar(page);
  await salir(page);
  f.soltar();
  await page.goBack();
  await expect(renglon(page, "Zona")).toContainText(REINTENTAR);
  await renglon(page, "Zona").click();
  await expect(parte(page, "Zona").getByText("No pudimos validar la zona.")).toBeVisible();
});

test("el aviso de una falla se anuncia fuera del botón del renglón", async ({ page }) => {
  const estado = await abrir(page);
  const f = freno();
  estado.enCamino = f.pasa;
  estado.error = "No pudimos validar la zona.";
  await guardarZonaYCerrar(page);
  f.soltar();
  await expect(renglon(page, "Zona")).toContainText(REINTENTAR);
  await expect(page.locator("button [role=alert]")).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: `Zona: ${REINTENTAR}` })).toHaveCount(1);
});

test("sin perfil: un 409 en el alta sigue con lo que se cambió, sin quedar repitiéndolo", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  estado.yaExiste = true;
  await page.getByRole("switch").click();
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(parte(page, "Zona")).toHaveCount(0);
  expect(estado.puts).toHaveLength(1);
  expect(estado.puts[0]).toMatchObject({ city: "Palermo, CABA", is_available: false });
});

test("sin perfil: «Disponible» apagado después de un alta cortada no se pierde", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  estado.enCamino = NUNCA();
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  const guardar = parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true });
  await guardar.click();
  await expect(parte(page, "Zona").getByText(TARDO)).toBeVisible({ timeout: 16_000 });
  await parte(page, "Zona").getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("switch").click();
  // El alta que quedó en camino recién ahora crea el perfil, disponible.
  estado.sinPerfil = false;
  estado.enCamino = null;
  await renglon(page, "Zona").click();
  await guardar.click();
  await expect(parte(page, "Zona")).toHaveCount(0);
  expect(estado.puts[0]).toMatchObject({ is_available: false });
  await expect(page.getByRole("switch")).toHaveAttribute("aria-checked", "false");
});

test("un guardado cortado que sí llegó se da por guardado", async ({ page }) => {
  const estado = await abrir(page);
  estado.sinContestar = true;
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  await parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(parte(page, "Zona")).toHaveCount(0, { timeout: 16_000 });
  await expect(renglon(page, "Zona")).toContainText("Palermo, CABA");
  await expect(renglon(page, "Zona")).not.toContainText(SIN_GUARDAR);
  await expect(renglon(page, "Zona")).not.toContainText("No se pudo");
});

test("sin perfil: dos cortes seguidos no dan por guardado un «Disponible» que no llegó", async ({ page }) => {
  const estado = await abrir(page, {}, "light", (e) => void (e.sinPerfil = true));
  estado.enCamino = NUNCA();
  await renglon(page, "Zona").click();
  await elegirPalermo(page);
  const guardar = parte(page, "Zona").getByRole("button", { name: "Guardar", exact: true });
  await guardar.click();
  await expect(parte(page, "Zona").getByText(TARDO)).toBeVisible({ timeout: 16_000 });
  await parte(page, "Zona").getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("switch").click();
  // El alta creó el perfil, disponible y con esa zona; el PUT que sigue se corta sin aplicarse.
  estado.perfil = { ...estado.perfil, city: "Palermo, CABA", latitude: -34.5889, longitude: -58.4306 };
  estado.sinPerfil = false;
  await renglon(page, "Zona").click();
  const put = page.waitForRequest((q) => q.method() === "PUT");
  await guardar.click();
  const mandado = (await put).postDataJSON() as Cuerpo;
  // La zona leída es la mandada: sólo «Disponible» quedó distinto.
  estado.perfil = { ...estado.perfil, city: mandado.city, latitude: mandado.latitude, longitude: mandado.longitude };
  await expect(parte(page, "Zona").getByText(TARDO)).toBeVisible({ timeout: 16_000 });
  await expect(page.getByText("Perfil guardado")).toHaveCount(0);
});
