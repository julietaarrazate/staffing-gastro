import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import { blockExternalHosts, injectSession, pasarApertura, setTheme, skipSplash } from "./mocks";

/**
 * La landing (components/landing/pase/, «Pase» desde el 2026-12-13,
 * ADR-0037). Lo que se fija acá es lo que tiene que valer siempre: qué es y
 * para quién arriba de todo, que los botones lleven al alta correcta, que
 * los títulos no terminen en punto, que la comanda se imprima sola, que el
 * problema termine contando cómo funciona Oído de los dos lados, que las
 * tarjetas de los dos pasen con sólo bajar, que la landing no muestre ni
 * pida planes, que las preguntas frecuentes vayan también en datos
 * estructurados, que no haya scroll horizontal a 390px, que con "reducir
 * movimiento" esté todo a la vista y que sin JavaScript se pueda leer.
 */

async function sinSesion(page: Page) {
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve las rutas al revés (gana la última).
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
  );
}

/** Baja la página entera a pasos (como un dedo), para que cada bloque
 *  dispare su entrada. */
async function recorrer(page: Page) {
  const alto = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= alto; y += 400) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(20);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
}

test("arriba de todo dice qué es y para quién, con los dos caminos al alta", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontrá tu");
  const hero = page.locator("#hero-ctas");
  await expect(hero.getByRole("link", { name: "Necesito personal" })).toHaveAttribute(
    "href",
    "/register?rol=comercio"
  );
  await expect(hero.getByRole("link", { name: "Quiero trabajar" })).toHaveAttribute(
    "href",
    "/register?rol=trabajador"
  );
  // Una sola línea bajo el título: qué es y dónde, sin tiempos (Julieta,
  // 2026-12-12; hasta entonces el inicio iba sin bajada).
  const inicio = page.locator("#inicio");
  await expect(inicio.getByText("Personal gastronómico por turno en Buenos Aires.")).toBeVisible();
  await expect(inicio.locator(".pase-bajada")).toHaveCount(1);
  // Bajo los botones no hay más texto (Abril, 2026-12-21): que Oído abre barrio por barrio lo cuenta la primera pregunta.
  await expect(page.locator("[data-landing] .pase-aviso")).toHaveCount(0);
  await expect(inicio).not.toContainText("Abrimos barrio por barrio");
  await expect(page.locator("#cierre")).not.toContainText("Abrimos barrio por barrio");
  const landing = page.locator("[data-landing]");
  await expect(landing.getByText(/Abrimos primero en Palermo|Todavía no/)).toHaveCount(0);
  await expect(landing.getByText(/Así se ve en la app/i)).toHaveCount(0);
  // Nada promete en cuánto se cubre un turno (decisión del 2026-11-18). Los únicos minutos son los del mapa: lo que
  // tarda en llegar, caminando, quien ya se eligió (Julieta, 2026-12-23).
  await expect(landing.getByText(/\bminutos?\b|\bmin\b/i).and(page.locator(":not(.pase-mapa *)"))).toHaveCount(0);
  await expect(page.getByText(/Conseguí un reemplazo en minutos/)).toHaveCount(0);
  await expect(page.getByText(/Publicar tu primer turno es gratis/)).toHaveCount(0);
  // El Navbar de la app no se muestra en "/" sin sesión: la landing trae el
  // suyo, con «Ingresar» a la vista arriba de todo.
  const header = page.locator("header");
  await expect(header).toHaveCount(1);
  await expect(header.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
});

test("el menú del celular: las seis páginas públicas, crear cuenta e iniciar sesión; Esc lo cierra", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await pasarApertura(page);
  const abrir = page.getByRole("button", { name: "Abrir menú" });
  await expect(abrir).toHaveAttribute("aria-expanded", "false");
  await abrir.click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  // El menú lleva a las seis páginas públicas, no a las secciones de la portada.
  await expect(menu.getByRole("navigation").getByRole("link")).toHaveText(["Cómo funciona", "Para locales", "Para trabajar", "Precios", "Puestos", "Buenos Aires"]);
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
  // «Crear cuenta» abre el alta sin rol, que pregunta primero quién sos.
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
  await expect(menu.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
  // Con el menú abierto, lo de atrás no se toca ni recibe el foco.
  await expect(page.locator("#contenido")).toHaveAttribute("inert", "");
  await page.keyboard.press("Escape");
  await expect(page.locator("#contenido")).not.toHaveAttribute("inert", "");
  await expect(abrir).toBeFocused();
  // Un link del menú lleva a su página.
  await expect(menu.getByRole("navigation").getByRole("link", { name: "Precios" })).toHaveAttribute("href", "/precios");
  await page.locator("#preguntas").scrollIntoViewIfNeeded();
  // Pasado el inicio, «Crear cuenta» queda a mano en el encabezado.
  await expect(page.locator("header").getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
});

test("ningún título termina en punto", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const titulos = await page
    .locator("[data-landing] :is(h1, h2, h3)")
    .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
  // Siete desde el 2026-12-21: el del inicio, el problema, la comanda, los dos lados, las preguntas y el cierre.
  expect(titulos.length).toBeGreaterThanOrEqual(7);
  expect(titulos.filter((t) => t.endsWith("."))).toEqual([]);
  // Las tarjetas de ejemplo no suman títulos ni links a perfiles inventados.
  await expect(page.locator('[data-landing] a[href^="/workers/"], [data-landing] a[href^="/companies/"]')).toHaveCount(0);
});

test("el encabezado: «Ingresar» y «Crear cuenta», sin repetir los botones del inicio; sobre el tomate del pie, «Crear cuenta» en blanco", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const header = page.locator("header");
  // En la compu «Ingresar» y «Crear cuenta» están siempre a la vista;
  // «Necesito personal» y «Quiero trabajar» quedan en el inicio, una sola vez.
  await expect(header.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
  const crear = header.getByRole("link", { name: "Crear cuenta" });
  await expect(crear).toHaveAttribute("href", "/register");
  await expect(crear).toHaveCSS("background-color", "rgb(184, 50, 28)");
  await expect(header.getByRole("link", { name: /Necesito personal|Quiero trabajar/ })).toHaveCount(0);
  // Sobre el pie tomate «Crear cuenta» pasa a blanco para no perderse (pantalla baja: el pie llega hasta arriba).
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(crear).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("en la compu el menú entra por el costado: las páginas adentro, la página atrás y el velo lo cierra", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  await pasarApertura(page);
  const header = page.locator("header");
  // Arriba quedan el «oído», los dos enlaces y el botón del menú; las secciones no.
  await expect(header.getByRole("link", { name: "Cómo funciona" })).toHaveCount(0);
  const abrir = header.getByRole("button", { name: "Abrir menú" });
  await abrir.click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  // El menú lleva a las seis páginas públicas, no a las secciones de la portada.
  await expect(menu.getByRole("navigation").getByRole("link")).toHaveText(["Cómo funciona", "Para locales", "Para trabajar", "Precios", "Puestos", "Buenos Aires"]);
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
  // Es un panel pegado al borde derecho, no la pantalla entera.
  const panel = menu.locator("> div");
  await expect.poll(async () => Math.round((await panel.boundingBox())!.x + (await panel.boundingBox())!.width)).toBe(1280);
  expect((await panel.boundingBox())!.width).toBeLessThan(480);
  // Con el menú abierto los enlaces de arriba se guardan: están adentro del panel.
  await expect(header.getByRole("link", { name: "Ingresar" })).toBeHidden();
  await expect(page.locator("#contenido")).toHaveAttribute("inert", "");
  // Tocar el velo, fuera del panel, lo cierra.
  await page.mouse.click(300, 500);
  await expect(abrir).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#contenido")).not.toHaveAttribute("inert", "");
  await expect(header.getByRole("link", { name: "Ingresar" })).toBeVisible();
});

test("la comanda del inicio se escribe sola, se imprime y recibe el sello", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const figura = page.locator("#inicio figure");
  // Se explica solo, sin título; el pedido tiene los bordes y el margen del papel que lo imprime (Julieta, 2026-12-24).
  await expect(figura.locator("figcaption")).toHaveCount(0);
  const bordes = await figura.evaluate((el) => {
    const pedido = el.querySelector(".pase-comandera > p")!;
    const papel = el.querySelector(".pase-papel")!;
    const texto = (de: Element) => de.getBoundingClientRect().left + parseFloat(getComputedStyle(de).paddingLeft);
    const [a, b] = [pedido.getBoundingClientRect(), papel.getBoundingClientRect()];
    return [a.left - b.left, a.right - b.right, texto(pedido) - texto(papel)].map(Math.round);
  });
  expect(bordes).toEqual([0, 0, 0]);
  // Es un ejemplo que se mira, no un campo: se lee entero aunque se esté escribiendo.
  await expect(figura.getByRole("img", { name: "Ejemplo de pedido: Necesito un mozo hoy de 21 a 2, pago 70.000" })).toBeVisible();
  await expect(page.locator("[data-landing]").getByRole("textbox")).toHaveCount(0);
  // Sin hora (antes «Comanda · Tu bar · 20:46»).
  await expect(figura.locator(".pase-comanda-tope")).toHaveText("Comanda · Tu bar");
  await expect(figura.locator(".pase-papel")).toContainText("Mozo");
  await expect(figura.locator(".pase-papel")).toContainText("Hoy, de 21 a 2 h");
  await expect(figura.locator(".pase-papel")).toContainText("$70.000");
  await expect(figura.locator(".pase-sello")).toHaveText("¡Oído!");
  await expect(figura.locator(".pase-sello")).toHaveCSS("opacity", "1", { timeout: 15_000 });
});

/**
 * Medido adentro de la página: los segundos entre que termina la apertura, llega «bartender» y llega
 * «barista» (dos puestos después), y si «mozo» se armó letra por letra con el título ya a la vista.
 */
const ritmoDelTitulo = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ primero: number; dosMas: number; mozoSeArma: boolean }>((resolver) => {
        const titulo = document.querySelector("h1")!;
        const puesto = titulo.querySelector(".pase-mezcla-ancho")!;
        const letras = titulo.querySelector(".pase-mezcla")!;
        let abrio = 0;
        let bartender = 0;
        let mozoSeArma = false;
        const mirar = (ahora: number) => {
          const dice = puesto.getAttribute("data-texto");
          if (!abrio && !document.querySelector(".pase-apertura")) abrio = ahora;
          if (abrio && dice === "mozo" && letras.getAttribute("data-texto") !== "mozo" && Number(getComputedStyle(titulo).opacity) > 0.5) mozoSeArma = true;
          if (!bartender && dice === "bartender") bartender = ahora;
          if (dice === "barista") return resolver({ primero: (bartender - abrio) / 1000, dosMas: (ahora - bartender) / 1000, mozoSeArma });
          requestAnimationFrame(mirar);
        };
        requestAnimationFrame(mirar);
      })
  );

for (const [w, h] of [[390, 844], [844, 390]]) {
  test(`${w}x${h}, celular: el título cambia de puesto enseguida, sin esperar a la comanda ni ir al ritmo de la compu`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await sinSesion(page);
    await page.goto("/");
    await expect(page.locator("h1 .pase-mezcla-ancho")).toHaveAttribute("data-texto", "mozo");
    // Antes el título se leía como fijo y se seguía de largo (Abril, 2026-12-13; Julieta, 2026-12-23).
    // La comanda va más abajo: no hay nada que esperar. Son 2,3 s y 4,4 s; al ritmo de la compu, 3,3 s y 5,2 s.
    const { primero, dosMas, mozoSeArma } = await ritmoDelTitulo(page);
    expect(mozoSeArma).toBe(true);
    expect(primero).toBeLessThan(2.8);
    expect(dosMas).toBeLessThan(4.8);
    // Ni tan rápido que no se llegue a leer: las letras tardan 0,7 s en armarse.
    expect(dosMas).toBeGreaterThan(3);
  });
}

// En 800x600 la comanda tampoco se ve al entrar, pero no es un celular: al bajar acompaña al título.
for (const [w, h] of [[768, 1024], [800, 600], [1280, 800]]) {
  test(`${w}x${h}, tablet o compu: cada puesto del título dura lo de siempre`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await sinSesion(page);
    await page.goto("/");
    expect((await ritmoDelTitulo(page)).dosMas).toBeGreaterThan(4.8);
  });
}

test("en la compu, el título acompaña a la comanda de al lado: «mozo» cambia recién después del sello", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  // Qué pasa primero: ¿cae el sello o el título pasa al puesto siguiente?
  const primero = await page.evaluate(
    () =>
      new Promise<string>((resolver) => {
        const puesto = document.querySelector("h1 .pase-mezcla");
        const sello = document.querySelector("#inicio .pase-sello");
        const mirar = () => {
          if (!puesto || !sello) return resolver("falta una pieza");
          if (Number(getComputedStyle(sello).opacity) > 0) return resolver("sello");
          if (puesto.getAttribute("data-texto") === "bartender") return resolver("título");
          requestAnimationFrame(mirar);
        };
        mirar();
      })
  );
  expect(primero).toBe("sello");
  // Y después del sello sigue la vuelta.
  await expect(page.locator("h1 .pase-mezcla")).toHaveAttribute("data-texto", "bartender", { timeout: 6500 });
});

/** Dónde cae la cara de cada foto del fondo, sin contar lo que respira: sale de la medida y el corrimiento que calculó el navegador. */
const carasDelFondo = (page: Page) =>
  page.locator("[data-pase-fondo] img").evaluateAll((fotos) =>
    (fotos as HTMLImageElement[]).map((f) => {
      const e = getComputedStyle(f);
      const alto = parseFloat(e.height);
      const ancho = (alto * f.naturalWidth) / f.naturalHeight;
      const v = (n: string) => parseFloat(e.getPropertyValue(n));
      const corrida = parseFloat(e.objectPosition);
      const alta = f.naturalHeight > f.naturalWidth;
      return { foto: f.dataset.foto, x: corrida + v(alta ? "--alta-x" : "--ancha-x") * ancho, y: v("--alta-y") * alto, izquierda: corrida, derecha: corrida + ancho, alto };
    })
  );

for (const [w, h] of [[320, 568], [360, 640], [390, 664], [430, 932], [768, 1024], [844, 390], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
  test(`${w}x${h}: el título no tapa la cara de ninguna foto del inicio, y la foto cubre la pantalla`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    await expect.poll(() => page.locator("[data-pase-fondo] img").evaluateAll((f) => (f as HTMLImageElement[]).every((i) => i.naturalWidth > 0))).toBe(true);
    const titulo = (await page.locator("#inicio h1").boundingBox())!;
    const comanda = await page.locator("#inicio figure").boundingBox();
    const caras = await carasDelFondo(page);
    expect(caras).toHaveLength(6);
    for (const c of caras) {
      expect(c.izquierda, c.foto).toBeLessThanOrEqual(0.5);
      expect(c.derecha, c.foto).toBeGreaterThanOrEqual(w - 0.5);
      expect(c.alto, c.foto).toBeGreaterThanOrEqual(h - 0.5);
      if (w < 640) {
        // Celular: al medio y debajo del título.
        expect(Math.abs(c.x - w / 2), c.foto).toBeLessThan(w * 0.1);
        expect(c.y, c.foto).toBeGreaterThan(titulo.y + titulo.height + 20);
      } else {
        // A la derecha del título; con la comanda al lado, antes de ella.
        expect(c.x, c.foto).toBeGreaterThan(titulo.x + titulo.width + 20);
        if (w >= 1024) expect(c.x, c.foto).toBeLessThan(comanda!.x);
      }
    }
  });
}

/** Lo que le sobra a cada pieza a la izquierda y a la derecha de la página, por su texto o su dibujo: el área para el dedo es más grande. */
const costados = (page: Page) =>
  page.evaluate(() => {
    const ancho = document.documentElement.clientWidth;
    const lados = (r: DOMRect) => [r.left, ancho - r.right];
    const caja = (s: string) => lados(document.querySelector(s)!.getBoundingClientRect());
    const texto = (s: string) => {
      const letras = document.createRange();
      letras.selectNodeContents(document.querySelector(s)!);
      return lados(letras.getBoundingClientRect());
    };
    const fotos = [...document.querySelectorAll(".pase-mosaico-gente .pase-mosaico-tarjeta")].map((t) => t.getBoundingClientRect()).filter((r) => r.width);
    return {
      encabezado: caja("header nav"),
      inicio: { logo: caja("#inicio [data-pase-logo] svg"), titulo: caja("#inicio-titulo"), bajada: caja("#inicio .pase-bajada"), botones: caja("#hero-ctas"), comanda: caja("#inicio figure") },
      escena: { hora: texto(".pase-mosaico-hora"), mensaje: caja(".pase-mosaico-globo"), mosaico: [Math.min(...fotos.map((r) => r.left)), ancho - Math.max(...fotos.map((r) => r.right))], panel: caja(".pase-mapa-panel") },
      pie: { logo: caja("footer [data-pase-logo]"), rubro: texto("footer p"), derechos: texto("footer p + p"), redes: caja("footer li:last-child svg"), legales: texto("footer nav > :last-child") },
      gigante: caja(".pase-pie-gigante"),
      cierre: caja("#cierre-titulo"),
      desborde: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

// Julieta, 2026-12-24: en la compu, lo que enmarca se apoya en los mismos dos márgenes que el encabezado. El cierre sigue en el medio.
for (const [width, height, margen] of [[1024, 768, 40], [1280, 720, 40], [1536, 730, 46.1], [1920, 1080, 57.6], [2560, 1080, 64]]) {
  test(`en la compu, las piezas van a los márgenes del encabezado, a ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    const { encabezado, inicio, escena, pie, gigante, cierre, desborde } = await costados(page);
    for (const lado of encabezado) expect(Math.abs(lado - margen)).toBeLessThan(0.6);
    const [izquierda, derecha] = encabezado;
    for (const [que, x] of Object.entries({ ...inicio, comanda: null, hora: escena.hora, mensaje: escena.mensaje, mosaico: escena.mosaico, panel: escena.panel, "logo del pie": pie.logo, rubro: pie.rubro, derechos: pie.derechos }))
      if (x) expect(Math.abs(x[0] - izquierda), `${que}, contra el izquierdo`).toBeLessThan(1);
    for (const [que, x] of Object.entries({ comanda: inicio.comanda, mosaico: escena.mosaico, redes: pie.redes, legales: pie.legales })) expect(Math.abs(x[1] - derecha), `${que}, contra el derecho`).toBeLessThan(1);
    expect(gigante).toEqual([0, 0]);
    expect(Math.abs(cierre[0] - cierre[1])).toBeLessThan(2);
    expect(desborde).toBeLessThanOrEqual(0);
  });
}
for (const [width, height] of [[360, 640], [390, 844], [768, 1024]]) {
  test(`en el celular y la tablet, el inicio, el mensaje y el pie siguen centrados, a ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    const { encabezado, inicio, escena, pie, gigante, desborde } = await costados(page);
    expect(encabezado).toEqual(width < 640 ? [16, 16] : [24, 24]);
    const { comanda, ...arriba } = inicio;
    for (const [que, x] of Object.entries({ ...arriba, ...(width >= 640 && { comanda }), hora: escena.hora, mensaje: escena.mensaje, panel: escena.panel, "logo del pie": pie.logo, rubro: pie.rubro, derechos: pie.derechos }))
      expect(Math.abs(x[0] - x[1]), que).toBeLessThan(1.5);
    // El panel del mapa: con más margen, a 360 px el pedido se corta en dos renglones.
    if (width < 640) expect(escena.panel).toEqual([8, 8]);
    expect(gigante).toEqual([0, 0]);
    expect(desborde).toBeLessThanOrEqual(0);
  });
}

test("en la compu, la comanda acompaña al título: cada puesto sale con su pedido, su papel y su sello", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const titulo = page.locator("h1 .pase-mezcla-ancho");
  const figura = page.locator("#inicio figure");
  const papel = figura.locator(".pase-papel");
  for (const [puesto, impreso, cuando, pago] of [
    ["bartender", "Bartender", "Sábado, de 21 a 3 h", "$75.000"],
    ["bachero", "Bachero", "Sábado, de 19 a 24 h", "$65.000"],
  ]) {
    await expect(titulo).toHaveAttribute("data-texto", puesto, { timeout: 25_000 });
    // El pedido de arriba y el papel dicen lo mismo que el título, antes de que cambie de nuevo.
    await expect(figura.locator(".pase-comandera > p")).toContainText(puesto);
    await expect(papel).toContainText(impreso, { timeout: 1500 });
    await expect(papel).toContainText(cuando);
    await expect(papel).toContainText(pago);
    await expect(figura.locator(".pase-sello")).toHaveCSS("opacity", "1", { timeout: 2000 });
    await expect(titulo).toHaveAttribute("data-texto", puesto);
  }
});

/*
 * La comanda de papel (Julieta, 2026-12-24: «va sólo en escritorio»). Acá no hay placa de video, y sin ella queda la de
 * siempre: por eso las pruebas de arriba miran ésa. Para ver la de papel se le dice que hay una.
 */
const conPlaca = (page: Page) =>
  page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (que) {
      return que === 0x9246 || que === this.RENDERER ? "Una placa" : original.call(this, que);
    };
    // Lo que se le manda a imprimir, para compararlo con lo que se ve.
    const imprimir = WebGL2RenderingContext.prototype.texImage2D as (...a: unknown[]) => void;
    WebGL2RenderingContext.prototype.texImage2D = function (this: WebGL2RenderingContext, ...a: unknown[]) {
      const hoja = a.find((v) => v instanceof HTMLCanvasElement);
      if (hoja) Object.assign(window, { hoja });
      return imprimir.apply(this, a);
    } as typeof WebGL2RenderingContext.prototype.texImage2D;
  });
/**
 * Con el papel quieto: `tinta`, de lo impreso, cuánto se ve en su lugar en el peor pedazo de la hoja (de 0 a 1), y `papel`,
 * cuánto de lo que va sin tinta se ve claro. Las arrugas se comían los números: «20 a 1 h» se leía «10 a 1 h».
 */
const loQueSeLee = async (page: Page) =>
  page.evaluate(async (foto) => {
    const imagen = await createImageBitmap(new Blob([Uint8Array.from(atob(foto), (c) => c.charCodeAt(0))]));
    const { width: w, height: h } = imagen;
    const rojos = (de: CanvasImageSource) => {
      const c = new OffscreenCanvas(w, h).getContext("2d")!;
      c.fillStyle = "#fff";
      c.fillRect(0, 0, w, h);
      c.imageSmoothingQuality = "high";
      c.drawImage(de, 0, 0, w, h);
      const { data } = c.getImageData(0, 0, w, h);
      return Uint8Array.from({ length: w * h }, (_, i) => data[i * 4]);
    };
    const [impreso, seVe] = [rojos((window as unknown as { hoja: HTMLCanvasElement }).hoja), rojos(imagen)];
    const pedazos = new Map<number, [hay: number, estan: number]>();
    let [blanco, claro] = [0, 0];
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (impreso[i] > 220) [blanco, claro] = [blanco + 1, claro + Number(seVe[i] > 130)];
        if (impreso[i] >= 130) continue;
        // Se le perdonan dos píxeles.
        let esta = false;
        for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) esta ||= seVe[i + j * w + k] < 130;
        const cual = Math.floor(y / 24) * 100 + Math.floor(x / 24);
        const [hay, estan] = pedazos.get(cual) ?? [0, 0];
        pedazos.set(cual, [hay + 1, estan + Number(esta)]);
      }
    return { tinta: Math.min(...[...pedazos.values()].filter(([hay]) => hay >= 25).map(([hay, estan]) => estan / hay)), papel: claro / blanco };
  }, (await page.locator(".pase-comanda-lugar").screenshot()).toString("base64"));

for (const [width, height] of [[1536, 730], [1280, 577], [1024, 768]]) {
  test(`en la compu, la comanda es de papel: sale, recibe el sello, se hace un bollo y sale la que sigue, a ${width}x${height}`, async ({ page }) => {
    test.slow();
    const errores: string[] = [];
    page.on("pageerror", (e) => errores.push(e.message));
    await conPlaca(page);
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    const lienzo = page.locator(".pase-comanda-lienzo");
    const lugar = page.locator(".pase-comanda-lugar");
    const titulo = page.locator("h1 .pase-mezcla-ancho");
    await expect(lienzo).toHaveCount(1);
    // Todo lo que va haciendo, con el puesto que decía el título.
    await lienzo.evaluate((el) => {
      const van: string[] = [];
      new MutationObserver(() => {
        van.push(`${(el as HTMLElement).dataset.hace} ${document.querySelector("h1 .pase-mezcla-ancho")!.getAttribute("data-texto")}`);
        document.body.setAttribute("data-van", van.filter((v) => !v.startsWith(" ")).join(", "));
      }).observe(el, { attributes: true, attributeFilter: ["data-hace"] });
    });
    await expect(lienzo).toHaveAttribute("data-hace", "sellada", { timeout: 25_000 });
    await expect(titulo).toHaveAttribute("data-texto", "mozo");
    // Entra entera en la pantalla, con los bordes del pedido, y se ve el papel.
    const [papel, pedido] = [(await lugar.boundingBox())!, (await page.locator(".pase-comandera > p").boundingBox())!];
    expect([papel.x, papel.width].map(Math.round)).toEqual([pedido.x, pedido.width].map(Math.round));
    expect(papel.y + papel.height).toBeLessThanOrEqual(height);
    const seLee = async () => {
      const { tinta, papel: claro } = await loQueSeLee(page);
      expect(tinta).toBeGreaterThan(0.95);
      expect(claro).toBeGreaterThan(0.95);
    };
    await seLee();
    // Se dibuja encima de la de siempre, que queda para el lector de pantalla.
    await expect(lugar.locator(".pase-papel")).toContainText("Mozo");
    await expect(lugar.locator(".pase-papel-sale")).toHaveCSS("opacity", "0");
    // El título pasa a otro puesto: un bollo, se cae, y sale la que sigue con su sello antes de que cambie de nuevo.
    await expect(titulo).toHaveAttribute("data-texto", "bartender", { timeout: 15_000 });
    await expect(page.locator("body")).toHaveAttribute("data-van", /sellada bartender$/, { timeout: 15_000 });
    await expect(page.locator("body")).toHaveAttribute("data-van", "sale mozo, sella mozo, sellada mozo, arruga bartender, sale bartender, sella bartender, sellada bartender");
    await seLee();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errores).toEqual([]);
  });
}

test("con la comanda de papel, cada puesto del título dura lo que tarda en leerse", async ({ page }) => {
  await conPlaca(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator(".pase-comanda-lienzo")).toHaveCount(1);
  // 4,2 s cada uno; con la de siempre, 2,6.
  expect((await ritmoDelTitulo(page)).dosMas).toBeGreaterThan(8);
});

test("si la ventana se agranda con la vuelta empezada, la comanda pasa a ser de papel y también se llega a leer", async ({ page }) => {
  test.slow();
  await conPlaca(page);
  await page.setViewportSize({ width: 900, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const titulo = page.locator("h1 .pase-mezcla-ancho");
  const lienzo = page.locator(".pase-comanda-lienzo");
  await expect(titulo).toHaveAttribute("data-texto", "bartender", { timeout: 20_000 });
  await expect(lienzo).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(lienzo).toHaveCount(1);
  // El puesto que sigue ya dura lo de la de papel: se imprime, recibe el sello y queda un rato antes de que cambie.
  await expect(titulo).toHaveAttribute("data-texto", "bachero", { timeout: 10_000 });
  await expect(lienzo).toHaveAttribute("data-hace", "sellada", { timeout: 6000 });
  await expect(titulo).toHaveAttribute("data-texto", "bachero");
  expect((await loQueSeLee(page)).tinta).toBeGreaterThan(0.95);
});

/** Los archivos que traen el papel, reconocidos por lo que llevan adentro; `alLlegar` decide qué se hace con ellos. */
const conElPapel = (page: Page, alLlegar: (route: Route) => Promise<void>) =>
  page.route("**/_next/static/chunks/*.js", async (route) => {
    const respuesta = await route.fetch();
    if ((await respuesta.text()).includes("llvmpipe")) return alLlegar(route);
    return route.fulfill({ response: respuesta });
  });

test("si el papel no se puede bajar, la landing sigue con la comanda de siempre", async ({ page }) => {
  test.slow();
  let pedidos = 0;
  await conPlaca(page);
  await sinSesion(page);
  await conElPapel(page, (route) => {
    pedidos += 1;
    return route.abort();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect.poll(() => pedidos, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(page.locator(".pase-sello")).toHaveCSS("opacity", "1", { timeout: 20_000 });
  await expect(page.locator(".pase-papel-sale")).toHaveCSS("opacity", "1");
  await expect(page.locator(".pase-comanda-lienzo")).toHaveCount(0);
  await expect(page.locator("h1")).toBeVisible();
});

test("la comanda de papel va sólo en la compu, y si no se puede dibujar queda la de siempre", async ({ page }) => {
  test.slow();
  await conPlaca(page);
  await sinSesion(page);
  const lienzo = page.locator(".pase-comanda-lienzo");
  const papel = page.locator(".pase-papel-sale");
  let bajados = 0;
  await conElPapel(page, (route) => {
    bajados += 1;
    return route.continue();
  });
  for (const [width, height] of [[390, 844], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await pasarApertura(page);
    await expect(lienzo).toHaveCount(0);
  }
  // Ni se baja.
  expect(bajados).toBe(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".pase-sello")).toHaveCSS("opacity", "1");
  await expect(lienzo).toHaveCount(0);
  await expect(papel).toHaveCSS("opacity", "1");
  // La placa de video se la saca el sistema en el medio: vuelve la de siempre, con el pedido que iba.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(lienzo).toHaveCount(1);
  await expect(papel).toHaveCSS("opacity", "0");
  await lienzo.evaluate((el) => el.dispatchEvent(new Event("webglcontextlost")));
  await expect(lienzo).toHaveCount(0);
  await expect(papel).toHaveCSS("opacity", "1");
  await expect(page.locator(".pase-papel")).toContainText("Mozo");
});

// Julieta, 2026-12-24: la comanda repetía el primer paso del mapa, «Pedís». Queda sólo donde acompaña al título.
test("en el celular no hay comanda: el pedido se ve en el mapa, y de las tarjetas se pasa a las preguntas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator("#inicio figure")).toBeHidden();
  await expect(page.locator(".pase-comandera")).toHaveCount(1);
  await expect(page.getByText("Pedilo como lo dirías")).toHaveCount(0);
  const [terminan, empiezan] = await page.evaluate(() => {
    const caja = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    return [caja("[data-pase-lados]").bottom, caja("#preguntas").top];
  });
  expect(Math.abs(empiezan - terminan)).toBeLessThanOrEqual(1);
});

/** Los momentos de la escena del problema, en pantallas desde que llega: son los de `Problema.tsx`, un poco después de cada uno. */
const ARMADO = 1.15;
const PASA = 2.23;
const ABIERTO = 2.8;
/** Con el mapa abierto: a la mitad de lo que queda fijo, y justo antes de soltarse. */
const MEDIO = 3.5;
const FINAL = 4.3;
/**
 * Baja hasta `cuanto` pantallas adentro del problema y espera a que la escena llegue: sigue al scroll con una inercia corta.
 * Antes de tocar algo va con `paso`, y espera a que la escena esté ahí: si el primer toque no entra, Playwright corre la
 * página para reintentar y la escena, que la mueve el scroll, ya no vuelve.
 */
const bajarEnElProblema = async (page: Page, cuanto: number, paso?: "pregunta" | "mapa") => {
  await page.evaluate(async (cuanto) => {
    const antes = window.scrollY;
    const y = document.querySelector("#problema")!.getBoundingClientRect().top + antes;
    window.scrollTo({ top: Math.ceil(y + window.innerHeight * cuanto), behavior: "instant" });
    // Cada cuadro acorta un 16 % lo que falta, y a 0,0005 pantallas ya llegó.
    const falta = Math.abs(window.scrollY - antes) / window.innerHeight;
    const cuadros = 3 + Math.max(0, Math.ceil(Math.log(falta / 0.0005) / -Math.log(0.84)));
    for (let i = 0; i < cuadros; i++) await new Promise((listo) => requestAnimationFrame(listo));
  }, cuanto);
  if (!paso) return;
  await pasarApertura(page);
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", paso);
};

// El mosaico (Julieta, 2026-12-23, con el efecto de Square): el mensaje ocupa la pantalla y se achica hasta ser una tarjeta.
test("el problema va antes de la solución: el mensaje llega como un chat, ocupa la pantalla y al bajar se achica entre la gente que está libre", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const problema = page.locator("#problema");
  const escena = problema.locator(".pase-mosaico-escena");
  const mensaje = problema.locator(".pase-mosaico-mensaje");
  const dicho = mensaje.locator(".pase-mosaico-dicho p");
  const pregunta = problema.locator("#problema-titulo");
  const caja = () => mensaje.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, ancho: r.width, alto: r.height }; });
  await expect(problema.getByRole("heading", { level: 2 }).first()).toHaveText("¿Y ahora a quién llamás?");
  await expect(mensaje.locator(".pase-mosaico-hora")).toHaveText("Viernes, 20:46");
  await expect(dicho).toHaveText("Martín, mozo Perdón, hoy no llego");
  // Entre el inicio y los dos lados.
  const orden = await page.evaluate(() => {
    const y = (s: string) => document.querySelector(s)!.getBoundingClientRect().top + window.scrollY;
    return [y("#inicio"), y("#problema"), y("[data-pase-lados]")];
  });
  expect(orden[0]).toBeLessThan(orden[1]);
  expect(orden[1]).toBeLessThan(orden[2]);
  // Antes de llegar espera, con el lugar ya tomado. Al llegar, Martín escribe y entra el mensaje, de borde a borde.
  await expect(mensaje).toHaveAttribute("data-chat", "espera");
  await expect(dicho).toHaveCSS("opacity", "0");
  const alto = await problema.evaluate((el) => (el as HTMLElement).offsetHeight);
  expect(alto).toBe(4280);
  await bajarEnElProblema(page, 0);
  await expect(mensaje).toHaveAttribute("data-chat", "corre");
  await expect(dicho).toHaveCSS("opacity", "1");
  await expect(mensaje.locator(".pase-mosaico-puntos")).toHaveCSS("opacity", "0");
  expect(await caja()).toEqual({ x: 0, y: 0, ancho: 1280, alto: 800 });
  await expect(pregunta).toHaveCSS("opacity", "0");
  // Se queda quieto un rato, para leerlo.
  await bajarEnElProblema(page, 0.38);
  expect(await caja()).toEqual({ x: 0, y: 0, ancho: 1280, alto: 800 });
  // A mitad de camino ya es una tarjeta grande, y la gente está entrando.
  await bajarEnElProblema(page, 0.7);
  await expect.poll(async () => (await caja()).ancho).toBeLessThan(1000);
  expect((await caja()).ancho).toBeGreaterThan(300);
  await expect(pregunta).toHaveCSS("opacity", "0");
  // Armado: el mensaje quedó del tamaño de las otras tarjetas, con el nombre tachado encima, y se lee la pregunta.
  await bajarEnElProblema(page, ARMADO);
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await expect(pregunta).toHaveCSS("opacity", "1");
  const ausente = problema.locator(".pase-mosaico-ausente");
  await expect(ausente).toHaveCSS("opacity", "1");
  const [final, lugar] = [await caja(), (await ausente.boundingBox())!];
  for (const [a, b] of [[final.x, lugar.x], [final.y, lugar.y], [final.ancho, lugar.width], [final.alto, lugar.height]]) expect(Math.abs(a - b)).toBeLessThan(1);
  await expect(mensaje.locator(".pase-mosaico-dicho")).toHaveCSS("opacity", "0");
  // Subiendo se deshace, y la página nunca cambió de alto.
  await bajarEnElProblema(page, 0);
  await expect(escena).toHaveAttribute("data-paso", "mensaje");
  await expect.poll(async () => (await caja()).ancho).toBe(1280);
  await expect(pregunta).toHaveCSS("opacity", "0");
  expect(await problema.evaluate((el) => (el as HTMLElement).offsetHeight)).toBe(alto);
});

/*
 * El tiempo de estas pruebas: adelantar el reloj dibuja el mapa cuadro por cuadro, y sin placa de video cinco
 * segundos del relato tardan unos cuatro (ocho, con dos pruebas a la vez). Las que cuentan la historia entera van
 * con `test.slow()`, y las que no miran el dibujo, con `sinDibujo`.
 */
/** En `MapaEnVivo`: los minutos que le faltan a quien viene, y el sello que cae cuando llega. */
const minutos = (page: Page) => page.locator("[data-minutos] b");
const sello = (page: Page) => page.locator(".pase-mapa-sello i");
/** Desde que se toca a alguien hasta que llega pasan unos cinco segundos y medio. */
const LLEGADA = { timeout: 10_000 };
const selector = (page: Page, nombre: string) => page.locator("[data-pase-selector]").getByRole("button", { name: nombre });
const centro = async (que: Locator) => {
  const c = (await que.boundingBox())!;
  return [c.x + c.width / 2, c.y + c.height / 2];
};
/** Desde acá el reloj de la página se mueve sólo con `runFor`: la historia no se adelanta mientras se la mira. */
const parar = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
/** Espera a que termine lo que se está moviendo: si no, la herramienta corre la página para buscar el botón, y la escena se cierra. */
const quieto = (page: Page) =>
  page.waitForFunction(() =>
    document
      .querySelector(".pase-mapa")!
      .getAnimations({ subtree: true })
      .every((a) => a.playState !== "running" || a.effect!.getTiming().iterations === Infinity)
  );
const lejos = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Julieta, 2026-12-23: la tarjeta de Martín crece hasta ser la pantalla donde se cuenta cómo funciona Oído, un mapa. Con sólo
// bajar; y una vez abierta, «que no se tenga que scrollear para ver toda la animación» (2026-12-24).
test("cómo funciona: la tarjeta de Martín crece como un rectángulo hasta ser el mapa, y los tres pasos se cuentan solos", async ({ page }) => {
  test.slow();
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const escena = page.locator(".pase-mosaico-escena");
  const pregunta = page.locator("#problema-titulo");
  const mapa = page.locator(".pase-mapa");
  const encima = mapa.locator(".pase-mapa-encima");
  const campo = mapa.locator(".pase-mapa-campo");
  await bajarEnElProblema(page, ARMADO);
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await expect(encima).toHaveCSS("opacity", "0");
  await bajarEnElProblema(page, PASA);
  await expect(escena).toHaveAttribute("data-paso", "pasa");
  expect(await mapa.locator(".pase-mapa-fondo").evaluate((el) => getComputedStyle(el).clipPath)).toMatch(/^inset\(.+ round .+\)$/);
  // El panel espera a que el mapa casi termine de crecer.
  await expect(encima).toHaveCSS("opacity", "0");
  // Hasta que se abre no se escribe nada.
  await page.clock.runFor(2_000);
  await expect(campo).toHaveText("");
  // Abierta ocupa la pantalla entera, en blanco, y el encabezado va en negro.
  await bajarEnElProblema(page, ABIERTO);
  await expect(escena).toHaveAttribute("data-paso", "mapa");
  await parar(page);
  await expect(encima).toHaveCSS("opacity", "1");
  const caja = (await mapa.locator(".pase-mapa-lienzo").boundingBox())!;
  expect([caja.x, caja.y, caja.width, caja.height].map(Math.round)).toEqual([0, 0, 1280, 800]);
  await expect(mapa.locator(".pase-mapa-fondo")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("header").getByRole("button", { name: "Abrir menú" })).toHaveCSS("color", "rgb(0, 0, 0)");
  // Desde acá no se baja más: los tres pasos pasan solos. Pedís: se escribe el pedido, corto y con lo que se paga.
  const quieta = await page.evaluate(() => window.scrollY);
  const lucia = mapa.getByRole("button", { name: /^Elegir a Lucía/ });
  const paso = (nombre: string) => mapa.getByRole("button", { name: nombre, exact: true });
  /** Deja pasar el tiempo de a poco hasta que llega ese paso, y dice cuánto tardó. */
  const hasta = async (nombre: string) => {
    let ms = 0;
    while ((await paso(nombre).getAttribute("aria-current")) !== "step" && ms < 6_000) {
      await page.clock.runFor(100);
      ms += 100;
    }
    await expect(paso(nombre)).toHaveAttribute("aria-current", "step");
    return ms;
  };
  await expect(paso("Pedís")).toHaveAttribute("aria-current", "step");
  await expect(lucia.locator("span")).toHaveCSS("opacity", "0");
  await hasta("Elegís");
  await expect(campo).toHaveText("Un mozo hoy de 21 a 2, pago 70.000");
  // Elegís: se ven los tres, con tiempo para elegir; si nadie toca, a los tres segundos se elige a Lucía y cae el aviso.
  await expect(lucia.locator("span")).toHaveText("6 min");
  await page.clock.runFor(2_400);
  await expect(lucia.locator("span")).toHaveCSS("opacity", "1");
  await expect(mapa.locator('.pase-mapa-cara[aria-pressed="true"]')).toHaveCount(0);
  await page.clock.runFor(900);
  await expect(lucia).toHaveAttribute("aria-pressed", "true");
  await expect(mapa.locator(".pase-mapa-aviso")).toHaveCSS("opacity", "1");
  await expect(mapa.locator(".pase-mapa-aviso")).toContainText("Lucía dijo ¡Oído!Viene hoy. Llega 20:54");
  const pin = mapa.locator(".pase-mapa-del-local .pase-mapa-pin");
  const antes = lejos(await centro(lucia), await centro(pin));
  // Llega: el aviso se alcanza a leer y recién ahí sale. Camina hasta tu bar en tres segundos.
  const aviso = await hasta("Llega");
  expect(aviso).toBeGreaterThanOrEqual(1_300);
  expect(aviso).toBeLessThanOrEqual(1_800);
  await page.clock.runFor(1_500);
  await expect(sello(page)).toHaveCount(0);
  await page.clock.runFor(1_900);
  await expect(sello(page)).toHaveText("¡Oído!");
  await expect(minutos(page)).toHaveCount(0);
  await expect(mapa.locator(".pase-mapa-cuento[data-ve]")).toContainText("Ya llegó");
  expect(lejos(await centro(lucia), await centro(pin))).toBeLessThan(antes);
  expect(await page.evaluate(() => window.scrollY)).toBe(quieta);
  // Lo que se cuenta solo no interrumpe al lector de pantalla.
  await expect(mapa.locator("[aria-live]")).toHaveText("");
  // Con el mapa abierto, bajar y subir no la vuelve a empezar ni la hace retroceder.
  await page.clock.resume();
  for (const donde of [MEDIO, FINAL, ABIERTO]) {
    await bajarEnElProblema(page, donde);
    await expect(mapa).toHaveAttribute("data-paso-mapa", "2");
    await expect(sello(page)).toHaveText("¡Oído!");
  }
  // Subiendo más, se cierra y vuelve a ser la tarjeta de Martín.
  await bajarEnElProblema(page, ARMADO);
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await expect(encima).toHaveCSS("opacity", "0");
  await expect(pregunta).toHaveCSS("opacity", "1");
  await expect(page.locator(".pase-mosaico-ausente")).toHaveCSS("opacity", "1");
});

test("quien viene baja los minutos de a uno mientras se acerca", async ({ page }) => {
  await page.clock.install();
  await sinDibujo(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, ABIERTO, "mapa");
  await parar(page);
  const mapa = page.locator(".pase-mapa");
  const lucia = mapa.getByRole("button", { name: /^Elegir a Lucía/ });
  const pin = mapa.locator(".pase-mapa-del-local .pase-mapa-pin");
  await mapa.getByRole("button", { name: "Llega", exact: true }).click();
  await page.clock.runFor(200);
  await expect(minutos(page)).toHaveText("6");
  const antes = lejos(await centro(lucia), await centro(pin));
  await page.clock.runFor(1_800);
  await expect(minutos(page)).toHaveText(/^[23]$/);
  await expect(lucia.locator("span")).toHaveText(`${await minutos(page).textContent()} min`);
  expect(lejos(await centro(lucia), await centro(pin))).toBeLessThan(antes);
  expect(await sello(page).count()).toBe(0);
  await page.clock.runFor(1_400);
  await expect(sello(page)).toHaveText("¡Oído!");
});

// Julieta, 2026-12-24: «si alguien toca una cara, un paso o usa el teclado, manda esa persona».
test("el scroll no le deshace lo que eligió a quien toca, ni al bajar ni al subir", async ({ page }) => {
  test.slow();
  await page.clock.install();
  await sinDibujo(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, ABIERTO, "mapa");
  const mapa = page.locator(".pase-mapa");
  const cuento = mapa.locator(".pase-mapa-cuento[data-ve]");
  const diego = page.getByRole("button", { name: /^Elegir a Diego/ });
  await quieto(page);
  await diego.click();
  await expect(cuento).toContainText("Ya llegó", LLEGADA);
  // Diego ya llegó: ni bajar ni subir vuelve a «Elegís» o trae a Lucía.
  for (const donde of [MEDIO, FINAL, ABIERTO]) {
    await bajarEnElProblema(page, donde);
    await expect(mapa).toHaveAttribute("data-paso-mapa", "2");
    await expect(cuento).toContainText("Diego, 20:52");
    await expect(diego).toHaveAttribute("aria-pressed", "true");
  }
  // Un paso tocado queda ahí: no lo mueven el scroll ni el tiempo.
  await mapa.getByRole("button", { name: "Pedís" }).click();
  for (const donde of [FINAL, MEDIO]) {
    await bajarEnElProblema(page, donde);
    await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
  }
  await parar(page);
  await page.clock.runFor(9_000);
  await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
  await page.clock.resume();
  // Cambiar de lado cuenta los tres de corrido, y subir en el medio no los corta.
  await quieto(page);
  await selector(page, "Quiero trabajar").click();
  await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
  await expect(mapa).toHaveAttribute("data-paso-mapa", "1", { timeout: 6_000 });
  await bajarEnElProblema(page, ABIERTO);
  await expect(mapa).toHaveAttribute("data-paso-mapa", "1");
  await expect(cuento).toContainText("Llegaste", { timeout: 12_000 });
});

// Julieta, 2026-12-24, desde el teléfono: los pasos «no pueden ir como flash». El gesto que abre el mapa suele llegar hasta el final.
test("bajar de un tirón no apura los pasos: el pedido se lee, hay tiempo para elegir y se ve llegar", async ({ page }) => {
  test.slow();
  await page.clock.install();
  await sinDibujo(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, PASA);
  await pasarApertura(page);
  const mapa = page.locator(".pase-mapa");
  /** Cuánto dura cada paso, de a 100 ms, durante ese tiempo. */
  const pasan = async (ms: number) => {
    const van: [string, number][] = [];
    for (let i = 0; i < ms; i += 100) {
      const paso = (await mapa.getAttribute("data-paso-mapa"))!;
      if (van.at(-1)?.[0] !== paso) van.push([paso, 0]);
      van.at(-1)![1] += 100;
      await page.clock.runFor(100);
    }
    return van;
  };
  await bajarEnElProblema(page, FINAL, "mapa");
  await parar(page);
  const seguidos = await pasan(8_600);
  expect(seguidos.map(([paso]) => paso)).toEqual(["0", "1", "2"]);
  await expect(mapa.locator(".pase-mapa-campo")).toHaveText("Un mozo hoy de 21 a 2, pago 70.000");
  // «Elegís», casi cinco segundos: los mismos que sin bajar.
  expect(seguidos[1][1]).toBeGreaterThanOrEqual(4_700);
  expect(seguidos[1][1]).toBeLessThanOrEqual(5_100);
  await page.clock.runFor(3_200);
  await expect(sello(page)).toHaveText("¡Oído!");
  // Subir enseguida de cambiar de lado tampoco los corta ni los adelanta.
  await page.clock.resume();
  await quieto(page);
  await selector(page, "Quiero trabajar").click();
  await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
  await bajarEnElProblema(page, ABIERTO);
  await parar(page);
  await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
  const delOtro = await pasan(9_000);
  expect(delOtro.map(([paso]) => paso)).toEqual(["0", "1", "2"]);
  expect(delOtro[1][1]).toBeGreaterThanOrEqual(4_200);
});

test("en un teléfono trabado, que abre el mapa y llega al final en el mismo cuadro, también empieza por «Pedís»", async ({ page }) => {
  await sinDibujo(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, PASA);
  await pasarApertura(page);
  const mapa = page.locator(".pase-mapa");
  await mapa.evaluate((el, cuanto) => {
    const van: string[] = [];
    const anotar = () => {
      const paso = document.querySelector(".pase-mosaico-escena")!.getAttribute("data-paso") === "mapa" && el.getAttribute("data-paso-mapa");
      if (paso && van.at(-1) !== paso) van.push(paso);
      el.setAttribute("data-van", van.join(" "));
    };
    new MutationObserver(anotar).observe(document.querySelector(".pase-mosaico-escena")!, { subtree: true, attributes: true, attributeFilter: ["data-paso", "data-paso-mapa"] });
    window.scrollTo({ top: document.querySelector("#problema")!.getBoundingClientRect().top + window.scrollY + window.innerHeight * cuanto, behavior: "instant" });
    // Un cuadro que tarda un segundo y medio: la escena llega de un salto.
    requestAnimationFrame(() => {
      const hasta = performance.now() + 1_500;
      while (performance.now() < hasta);
    });
  }, FINAL);
  await expect(sello(page)).toHaveText("¡Oído!", { timeout: 16_000 });
  await expect(mapa).toHaveAttribute("data-van", "0 1 2");
});

for (const [width, height, letra] of [[320, 568, 16], [390, 844, 16], [390, 844, 22], [844, 390, 16], [1280, 720, 16]]) {
  test(`el pedido de «Pedís» entra en dos renglones, a ${width}x${height} con la letra en ${letra}`, async ({ page }) => {
    await sinDibujo(page);
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    if (letra !== 16) await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: letra } });
    await page.goto("/");
    await bajarEnElProblema(page, ABIERTO, "mapa");
    const campo = page.locator(".pase-mapa-campo");
    await expect(campo).toHaveText("Un mozo hoy de 21 a 2, pago 70.000");
    const renglones = await campo.locator("span").evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
    expect(Math.round(renglones * 10) / 10).toBe(2);
  });
}

// Julieta, 2026-12-24: que cada mensaje se llegue a leer antes de que empiece el efecto que sigue.
for (const [width, height] of [[360, 640], [390, 844], [768, 1024], [1280, 720], [1536, 730], [1920, 1080]]) {
  test(`cada mensaje se llega a leer: el de Martín, la pregunta hasta que la tapa el mapa y «Llega», a ${width}x${height}`, async ({ page }) => {
    test.slow();
    await sinDibujo(page);
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    await pasarApertura(page);
    /** La escena mientras se baja: si la pregunta está entera, sin que la tarjeta le pase por encima. */
    const mirar = () =>
      page.evaluate(() => {
        const titulo = document.querySelector("#problema-titulo")!;
        const texto = document.createRange();
        texto.selectNodeContents(titulo);
        const [t, c] = [texto.getBoundingClientRect(), document.querySelector(".pase-mosaico-mensaje")!.getBoundingClientRect()];
        const escena = document.querySelector<HTMLElement>(".pase-mosaico-escena")!;
        return {
          paso: escena.dataset.paso,
          arriba: Math.round(escena.getBoundingClientRect().top),
          ancho: c.width,
          entera: getComputedStyle(titulo).opacity === "1" && !(c.left < t.right && c.right > t.left && c.top < t.bottom && c.bottom > t.top),
          opacidad: getComputedStyle(titulo).opacity,
          asienta: escena.style.getPropertyValue("--asienta"),
          desborde: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
    // El mensaje de Martín no se mueve en las primeras 0,4 pantallas.
    await bajarEnElProblema(page, 0.38);
    expect((await mirar()).ancho).toBe(width);
    await bajarEnElProblema(page, ARMADO);
    await expect(page.locator("#problema-titulo")).toHaveCSS("opacity", "1");
    const enteras: number[] = [];
    for (let donde = 1.05; donde < 2.05; donde += 0.05) {
      await bajarEnElProblema(page, donde);
      const m = await mirar();
      if (m.entera) enteras.push(donde);
      expect(m.desborde).toBeLessThanOrEqual(0);
    }
    expect(enteras.at(-1)! - enteras[0]).toBeGreaterThanOrEqual(0.8);
    // La tarjeta ya crece y la pregunta sigue ahí: la tapa el mapa. Las fotos ya terminaron de acomodarse.
    await bajarEnElProblema(page, PASA);
    const pasa = await mirar();
    expect([pasa.paso, pasa.opacidad, Number(pasa.asienta)]).toEqual(["pasa", "1", 1]);
    expect(pasa.ancho).toBeGreaterThan(width * 0.3);
    // El mapa sigue fijo una pantalla y media, y ahí se ve llegar a Lucía.
    for (const donde of [ABIERTO, MEDIO, FINAL]) {
      await bajarEnElProblema(page, donde);
      const m = await mirar();
      expect([m.paso, m.arriba, m.desborde], `${donde}`).toEqual(["mapa", 0, 0]);
    }
    await expect(sello(page)).toHaveText("¡Oído!", { timeout: 16_000 });
    await bajarEnElProblema(page, 4.6);
    expect((await mirar()).arriba).toBeLessThan(0);
  });
}

/*
 * En un celular, al bajar se esconde la barra del navegador: la pantalla crece y `100svh` sigue valiendo lo de antes. Acá no
 * hay barra, así que se la imita: la hoja de estilos llega con `svh` ya resuelto contra una pantalla más baja. Con el mapa
 * midiendo eso, quedaba una franja negra abajo (Julieta, 2026-12-24: «que quede correcta, no cortada»).
 */
for (const [width, height, barra] of [[390, 844, 90], [360, 740, 100], [412, 892, 56], [844, 390, 60]]) {
  test(`con la barra del navegador escondida la escena llega al borde de abajo, y el panel se ve entero, a ${width}x${height}`, async ({ page }) => {
    await page.route(/\.css(\?|$)/, async (route) => {
      const hoja = await route.fetch();
      await route.fulfill({ response: hoja, body: (await hoja.text()).replace(/([\d.]+)svh/g, (_, n) => `${(Number(n) * (height - barra)) / 100}px`) });
    });
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    await pasarApertura(page);
    const ir = async (cuanto: number) => {
      await page.evaluate((y) => window.scrollTo({ top: document.querySelector("#problema")!.getBoundingClientRect().top + window.scrollY + y, behavior: "instant" }), cuanto * (height - barra));
      await page.waitForTimeout(900);
    };
    const abajoDe = (que: string) => page.locator(que).evaluate((el) => Math.round(el.getBoundingClientRect().bottom));
    await ir(0.2);
    expect(await abajoDe(".pase-mosaico-mensaje")).toBe(height);
    // Desde que se abre hasta que se suelta: el dibujo hasta el borde y nada tapando el panel.
    for (const cuanto of [ABIERTO, FINAL]) {
      await ir(cuanto);
      await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mapa");
      expect(await abajoDe(".pase-mapa-lienzo"), `${cuanto}`).toBe(height);
      const panel = await abajoDe(".pase-mapa-panel");
      expect(panel, `${cuanto}`).toBeLessThanOrEqual(height - 7);
      // Parado va abajo, apoyado en el borde; acostado, a un costado.
      if (height > width) expect(panel, `${cuanto}`).toBeGreaterThanOrEqual(height - 9);
      expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".pase-mapa"), [width / 2, height - 2]), `${cuanto}`).toBe(true);
    }
    // Al soltarse sale entera: la sección que sigue empieza justo debajo.
    await ir(4.5);
    const [termina, empieza] = [await abajoDe(".pase-mapa-lienzo"), await page.locator("[data-pase-lados]").evaluate((el) => Math.round(el.getBoundingClientRect().top))];
    expect(termina).toBeLessThan(height);
    expect(Math.abs(termina - empieza)).toBeLessThanOrEqual(1);
  });
}

test("cómo funciona, del otro lado: «Quiero trabajar» pasa a negro, y al subir vuelve a empezar por el local", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, ABIERTO);
  const mapa = page.locator(".pase-mapa");
  await expect(selector(page, "Necesito personal")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mapa");
  const antes = await page.evaluate(() => window.scrollY);
  await parar(page);
  await selector(page, "Quiero trabajar").click();
  await expect(selector(page, "Quiero trabajar")).toHaveAttribute("aria-pressed", "true");
  await expect(selector(page, "Necesito personal")).toHaveAttribute("aria-pressed", "false");
  // De blanco a negro: el tomate queda para los acentos (Julieta, 2026-12-23).
  await expect(mapa.locator(".pase-mapa-fondo")).toHaveCSS("background-color", "rgb(18, 19, 22)");
  // El mapa de día se achica como una tarjeta, no como un círculo, hasta que no queda nada.
  const recorte = () => mapa.evaluate((el) => (el as HTMLElement).style.getPropertyValue("--tarjeta"));
  await page.clock.runFor(500);
  expect(await recorte()).toMatch(/^inset\([\d.]+px [\d.]+px [\d.]+px [\d.]+px round [\d.]+px\)$/);
  await page.clock.runFor(600);
  expect(await recorte()).toBe("inset(50%)");
  await expect(page.locator("header").getByRole("button", { name: "Abrir menú" })).toHaveCSS("color", "rgb(255, 255, 255)");
  expect(await page.evaluate(() => window.scrollY)).toBe(antes);
  await expect(mapa.locator(".pase-mapa-turno")).toHaveText(["$70.000", "$62.000", "$65.000"]);
  // Al tocar un turno se elige ése: se postula, el bar confirma y camina quien trabaja.
  const mozo = mapa.getByRole("button", { name: "Postularme: Mozo/a en Bodegón El Remanso, $62.000, a 5 minutos" });
  await mozo.click();
  await expect(mozo).toHaveAttribute("aria-pressed", "true");
  await expect(mapa.locator(".pase-mapa-cuento[data-ve]")).toContainText("Bodegón El Remanso. Hoy, de 21 a 1 h");
  await page.clock.runFor(1_600);
  await expect(mapa.getByRole("button", { name: "Te confirmaron" })).toBeVisible();
  await expect(mapa.locator("[aria-live]")).toHaveText("Te confirmaron en Bodegón El Remanso y vas para allá.");
  await page.clock.runFor(1_600);
  await expect(minutos(page)).toHaveText("5");
  await expect(mozo).toHaveText("Bodegón El Remanso");
  await page.clock.runFor(9_000);
  await expect(sello(page)).toHaveText("¡Oído!");
  await expect(mapa.locator("[aria-live]")).toHaveText("Llegaste a Bodegón El Remanso.");
  // Las tarjetas que siguen arrancan por el lado elegido.
  await expect(page.locator("[data-pase-lados]")).toHaveAttribute("data-pase-lados", "trabajo");
  // Las caras del otro lado no quedan atrás, sueltas, para el teclado ni para el lector de pantalla.
  await expect(mapa.locator(".pase-mapa-del-local")).toHaveAttribute("inert", "");
  // A la vuelta, el mapa de día crece de nuevo hasta taparlo todo.
  await selector(page, "Necesito personal").click();
  await page.clock.runFor(1_100);
  expect(await recorte()).toBe("");
  await selector(page, "Quiero trabajar").click();
  await page.clock.resume();
  await bajarEnElProblema(page, ARMADO);
  await expect(mapa).toHaveAttribute("data-lado", "local");
  await bajarEnElProblema(page, ABIERTO);
  await expect(mapa.getByRole("button", { name: "Pedís" })).toHaveAttribute("aria-current", "step");
});

test("el mapa se dibuja de verdad: blanco de un lado, negro del otro, con su crédito a la vista, y sin él la historia se cuenta igual", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  /** De cada cien puntos del mapa, cuántos son del fondo y cuántos distintos hay. */
  const dibujo = () =>
    page.locator(".pase-mapa-lienzo").evaluate((el) => {
      const lienzo = el as HTMLCanvasElement;
      const { data } = lienzo.getContext("2d")!.getImageData(0, 0, lienzo.width, lienzo.height);
      const cuenta = new Map<string, number>();
      for (let i = 0; i < data.length; i += 4 * 97) {
        const c = `${data[i]},${data[i + 1]},${data[i + 2]}`;
        cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
      }
      const [[fondo, veces]] = [...cuenta].sort((a, b) => b[1] - a[1]);
      return { fondo, parte: veces / [...cuenta.values()].reduce((a, b) => a + b), distintos: cuenta.size };
    });
  await page.goto("/");
  await bajarEnElProblema(page, ABIERTO);
  await expect(async () => {
    await page.clock.runFor(200);
    const { fondo, parte, distintos } = await dibujo();
    expect(fondo).toBe("255,255,255");
    expect(parte).toBeLessThan(0.85);
    expect(distintos).toBeGreaterThan(20);
  }).toPass();
  const credito = page.locator(".pase-mapa-credito");
  await expect(credito).toHaveText("Mapa © OpenStreetMap, OpenMapTiles");
  await expect(credito.getByRole("link", { name: "OpenStreetMap" })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  await selector(page, "Quiero trabajar").click();
  await page.clock.runFor(1_200);
  expect((await dibujo()).fondo).toBe("18,19,22");

  // Un navegador que no da el `canvas`: las caras, los pines y el panel cuentan lo mismo sobre el fondo liso.
  await sinDibujo(page);
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.goto("/");
  await bajarEnElProblema(page, ABIERTO, "mapa");
  await page.locator(".pase-mapa").getByRole("button", { name: /^Elegir a Diego/ }).click();
  await page.clock.runFor(2_600);
  await expect(minutos(page)).toHaveText("4");
  await page.clock.runFor(8_000);
  await expect(sello(page)).toHaveText("¡Oído!");
  expect(errores).toEqual([]);
});

test("al tocar una cara del mosaico, la página baja sola hasta «cómo funciona» y es esa persona la que viene", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, ARMADO, "pregunta");
  const mapa = page.locator(".pase-mapa");
  const caras = page.locator(".pase-mosaico-gente").getByRole("button");
  await expect(caras).toHaveCount(3);
  await page.locator("#problema").getByRole("button", { name: "Diego, 4,7 de puntaje, a 4 minutos. Ver cómo llega" }).click();
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mapa", { timeout: 8_000 });
  await expect(page.getByRole("button", { name: "Elegir a Diego, 4,7 de puntaje, a 4 minutos" })).toHaveAttribute("aria-pressed", "true");
  await expect(mapa.locator("[aria-live]")).toHaveText("Diego dijo ¡Oído! y viene para tu bar.");
  await expect(mapa.locator(".pase-mapa-cuento[data-ve]")).toContainText(/^Ya llegó.*Diego, 20:52/, LLEGADA);
  // Volviendo un paso están las tres, y otra cara la reemplaza. También desde el panel.
  await mapa.getByRole("button", { name: "Elegís" }).click();
  await expect(page.locator('.pase-mapa-cara[aria-pressed="true"]')).toHaveCount(0);
  await quieto(page);
  await mapa.locator(".pase-mapa-cuento[data-ve]").getByRole("button", { name: /^Julián/ }).click();
  await expect(page.getByRole("button", { name: /^Elegir a Julián/ })).toHaveAttribute("aria-pressed", "true");
  await expect(mapa.locator(".pase-mapa-cuento[data-ve]")).toContainText(/^Ya llegó.*Julián, 20:53/, LLEGADA);
  await expect(page.locator('.pase-mapa-cara[aria-pressed="true"]')).toHaveCount(1);
  // Y los pasos también mandan.
  await mapa.getByRole("button", { name: "Pedís" }).click();
  await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
  await expect(mapa.locator(".pase-mapa-cuento[data-ve]")).toContainText("Un mozo hoy de 21 a 2, pago 70.000");
  await expect(page.locator('.pase-mapa-cara[aria-pressed="true"]')).toHaveCount(0);
});

test("con el teclado se llega a todo: la página va hasta donde se ve lo que tiene el foco", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, 0);
  // Con la página ya arrancada: antes, el foco no mueve nada.
  await pasarApertura(page);
  const escena = page.locator(".pase-mosaico-escena");
  const caras = page.locator(".pase-mosaico-gente").getByRole("button");
  const primera = caras.first();
  await page.evaluate(() => document.querySelector<HTMLElement>("#hero-ctas a:last-of-type")!.focus({ preventScroll: true }));
  for (let i = 0; i < 12 && !(await primera.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(primera).toBeFocused();
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await expect(primera).toHaveCSS("opacity", "1");
  await expect(primera).toHaveCSS("outline-style", "solid");
  // Pasar de una cara a la otra no corre la página: la escena la mueve el scroll. Tampoco en el celular, con la letra agrandada.
  for (const [width, height, letra] of [[1280, 720, 16], [390, 844, 24], [320, 568, 16]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((letra) => (document.documentElement.style.fontSize = `${letra}px`), letra);
    await bajarEnElProblema(page, ARMADO);
    // Con la escena ya repintada: hasta entonces el primer foco todavía acomoda la página, y con razón.
    await expect(escena).toHaveAttribute("data-paso", "pregunta");
    const quieta = await page.evaluate(() => window.scrollY);
    for (const cara of await caras.all()) await cara.focus();
    expect(await page.evaluate(() => window.scrollY), `${width}x${height}`).toBe(quieta);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  await page.setViewportSize({ width: 1280, height: 720 });
  await bajarEnElProblema(page, ARMADO);
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await primera.focus();
  // Enter: lleva a «cómo funciona» sin perder el foco, que sigue en la misma persona.
  await page.keyboard.press("Enter");
  await expect(escena).toHaveAttribute("data-paso", "mapa");
  const lucia = page.getByRole("button", { name: /^Elegir a Lucía/ });
  await expect(lucia).toBeFocused();
  await expect(lucia).toHaveAttribute("aria-pressed", "true");
  // Adentro, el foco no mueve la página.
  const donde = () => page.evaluate(() => window.scrollY);
  const antes = await donde();
  await selector(page, "Necesito personal").focus();
  for (let i = 0; i < 9; i++) await page.keyboard.press("Tab");
  expect(await donde()).toBe(antes);
  // Lo que se elige con el teclado en el panel, que después se va, le deja el foco a la misma persona en el mapa.
  await page.locator(".pase-mapa").getByRole("button", { name: "Elegís" }).press("Enter");
  await page.locator(".pase-mapa-cuento[data-ve]").getByRole("button", { name: /^Julián/ }).press("Enter");
  await expect(page.getByRole("button", { name: /^Elegir a Julián/ })).toBeFocused();
  expect(await donde()).toBe(antes);
  // Llegando con Tab desde la última cara del mosaico, se abre.
  await caras.last().focus();
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await page.keyboard.press("Tab");
  await expect(selector(page, "Necesito personal")).toBeFocused();
  await expect(escena).toHaveAttribute("data-paso", "mapa");
  // Y para atrás, desde los botones que quedan debajo de las tarjetas: nunca queda el foco en algo que no se ve.
  await page.locator("[data-pase-lados] a").first().focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => page.evaluate(() => !!document.activeElement!.closest(".pase-mapa")), { message: `${i}` }).toBe(true);
    await expect(escena).toHaveAttribute("data-paso", "mapa");
    await expect(page.locator(".pase-mapa-encima")).toHaveCSS("opacity", "1");
  }
});

test("con el teclado, la historia espera: no cambia lo que se está por elegir", async ({ page }) => {
  test.slow();
  await page.clock.install();
  await sinDibujo(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, MEDIO);
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mapa");
  const mapa = page.locator(".pase-mapa");
  await expect(mapa).toHaveAttribute("data-paso-mapa", "1");
  await mapa.getByRole("button", { name: "Llega", exact: true }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const julian = mapa.locator(".pase-mapa-cuento[data-ve]").getByRole("button", { name: /^Julián/ });
  await expect(julian).toBeFocused();
  // Ni aunque se siga bajando.
  await bajarEnElProblema(page, FINAL);
  await parar(page);
  await page.clock.runFor(9_000);
  await expect(mapa).toHaveAttribute("data-paso-mapa", "1");
  await expect(julian).toBeFocused();
  await expect(page.locator('.pase-mapa-cara[aria-pressed="true"]')).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /^Elegir a Julián/ })).toBeFocused();
  await page.clock.runFor(2_600);
  await expect(minutos(page)).toHaveText("5");
  // Con el mouse no se frena nada: del otro lado se vuelve a contar sola.
  await selector(page, "Quiero trabajar").click();
  await page.clock.runFor(9_500);
  await expect(mapa).toHaveAttribute("data-paso-mapa", "2");
  // Entrando por el lado de quien trabaja, el pedido todavía no se escribió nunca: si el foco llega antes, se escribe igual.
  await page.clock.resume();
  await page.goto("about:blank");
  await page.goto("/#trabajar");
  await expect(mapa).toHaveAttribute("data-lado", "trabajo");
  await bajarEnElProblema(page, ABIERTO);
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mapa");
  await parar(page);
  await selector(page, "Necesito personal").press("Enter");
  await page.keyboard.press("Tab");
  await page.clock.runFor(3_000);
  await expect(mapa.locator(".pase-mapa-campo")).toHaveText("Un mozo hoy de 21 a 2, pago 70.000");
  await expect(mapa).toHaveAttribute("data-paso-mapa", "0");
});

test("la página no se mueve sola al volver de otra ventana", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, ARMADO);
  // La página ya arrancó y vio el primer foco: si no, la vuelta parece la primera vez.
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "pregunta");
  const donde = () => page.evaluate(() => Math.round(window.scrollY));
  const dosCuadros = () => page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
  const diego = page.locator(".pase-mosaico-gente").getByRole("button", { name: /^Diego/ });
  await diego.focus();
  // Dos cuadros después de recibir el foco, la escena se vuelve a acomodar (`alEnfocar`): eso todavía es del toque, no de la vuelta.
  await dosCuadros();
  // Arriba de todo, vuelve de otra ventana: el navegador le devuelve el foco a la cara que tocó.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await diego.evaluate((el) => {
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  await dosCuadros();
  expect(await donde()).toBe(0);
});

/** Sin el dibujo de las calles: las piezas caen en los mismos lugares, y medir tarda mucho menos. */
const sinDibujo = (page: Page) => page.addInitScript(() => (HTMLCanvasElement.prototype.getContext = () => null));

/** `MapaEnVivo` en cada pantalla y en cada momento de los dos lados: nada se sale, nada se pisa y todo se puede tocar. */
const medirMapa = async (page: Page, pantallas: number[][], letra = 16) => {
  if (letra !== 16) await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: letra } });
  for (const [width, height] of pantallas) {
    await page.setViewportSize({ width, height });
    await page.clock.resume();
    await page.goto("/");
    const mapa = page.locator(".pase-mapa");
    const fija = await page.locator(".pase-mosaico-escena").evaluate((el) => getComputedStyle(el).position === "sticky");
    if (fija) {
      await bajarEnElProblema(page, ABIERTO);
      await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mapa");
    } else await mapa.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
    /** Deja pasar ese rato del relato y espera a que termine lo que se está moviendo. */
    const pasa = async (ms: number) => {
      await page.clock.runFor(ms);
      await page.waitForTimeout(60);
      await quieto(page);
    };
    const mirar = async (momento: string) => {
      const mal = await mapa.evaluate((caja) => {
        const marco = caja.getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const seVe = (el: Element) => {
          for (let x: Element | null = el; x && x !== caja.parentElement; x = x.parentElement) {
            const e = getComputedStyle(x);
            if (e.visibility === "hidden" || +e.opacity < 0.2) return false;
          }
          // Lo del local, cuando se mira el otro lado, está recortado entero.
          return !el.closest(".pase-mapa-del-local[inert]");
        };
        const letras = (el: Element) => {
          const texto = document.createRange();
          texto.selectNodeContents(el);
          return texto.getBoundingClientRect();
        };
        const piezas: { que: string; r: DOMRect }[] = [];
        const sumar = (que: string, busca: string) =>
          caja.querySelectorAll(busca).forEach((el, i) => {
            const r = el.getBoundingClientRect();
            // Las otras personas y los otros turnos, ya apagados, pueden irse de la pantalla.
            if (r.width > 1 && seVe(el) && !el.closest('[data-elegida="no"]')) piezas.push({ que: `${que} ${i}`, r });
          });
        sumar("panel", ".pase-mapa-panel");
        sumar("aviso", ".pase-mapa-aviso");
        sumar("crédito", ".pase-mapa-credito");
        sumar("cara", ".pase-mapa-cara");
        sumar("minutos", ".pase-mapa-cara > span");
        sumar("sello", ".pase-mapa-sello i");
        sumar("pin", ".pase-mapa-pin svg");
        sumar("nombre", ":is(.pase-mapa-pin, .pase-mapa-vos) > span");
        sumar("pago", ".pase-mapa-turno b");
        const mal = piezas
          .filter(({ r }) => r.left < 2 || r.right > window.innerWidth - 2 || r.top < marco.top + 4 * rem - 1 || r.bottom > marco.bottom)
          .map(({ que, r }) => `${que} se sale: ${[r.left, r.top - marco.top, r.right, r.bottom - marco.top].map(Math.round)}`);
        const pisa = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        // Cada pin con su nombre y cada cara con sus minutos van juntos; el sello cae encima de quien llegó.
        const juntos = [["cara", "minutos"], ["pin", "nombre"], ["sello", "cara"], ["sello", "minutos"]];
        const van = (a: string, b: string) => juntos.some((j) => j.every((k) => a.startsWith(k) || b.startsWith(k)));
        piezas.forEach((a, i) => piezas.slice(i + 1).forEach((b) => !van(a.que, b.que) && pisa(a.r, b.r) && mal.push(`${a.que} pisa ${b.que}`)));
        // En el panel: cada cosa adentro de su lugar, y ningún texto encima de otro.
        const panel = caja.querySelector(".pase-mapa-panel")!.getBoundingClientRect();
        const cuento = caja.querySelector(".pase-mapa-cuento[data-ve]")!;
        const marcoCuento = cuento.getBoundingClientRect();
        const textos = [...cuento.querySelectorAll("b, strong, span, p, button")]
          .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && !el.querySelector("b, strong") && el.getBoundingClientRect().width)
          .map((el) => ({ que: el.textContent!, r: letras(el), el }));
        for (const { que, r } of textos) if (r.left < marcoCuento.left - 1 || r.right > marcoCuento.right + 1 || r.top < marcoCuento.top - 1 || r.bottom > marcoCuento.bottom + 1) mal.push(`«${que}» se sale de su lugar`);
        textos.forEach((a, i) => textos.slice(i + 1).forEach((b) => !a.el.contains(b.el) && !b.el.contains(a.el) && pisa(a.r, b.r) && mal.push(`«${a.que}» pisa «${b.que}»`)));
        cuento.querySelectorAll("button, .pase-mapa-turno-elegido").forEach((el) => {
          if (letras(el).width > el.getBoundingClientRect().width - 4) mal.push(`«${el.textContent}» no entra`);
        });
        caja.querySelectorAll(".pase-mapa-selector button, .pase-mapa-pasos[data-ver] button").forEach((el) => {
          const [t, r] = [letras(el), el.getBoundingClientRect()];
          if (t.width > r.width + 1 || r.left < panel.left || r.right > panel.right) mal.push(`«${el.textContent}» no entra`);
          if (r.height < 43.9) mal.push(`«${el.textContent}» es chico para el dedo`);
        });
        if (document.documentElement.scrollWidth > window.innerWidth) mal.push("la página se corre para el costado");
        return mal;
      });
      expect(mal, `${momento}, a ${width}x${height} con la letra en ${letra}`).toEqual([]);
    };
    /** Para el dedo. */
    const seToca = async (que: Locator, cual: string) => {
      await expect.poll(() => que.boundingBox().then((c) => Math.min(c!.width, c!.height)), { message: `${cual}, a ${width}x${height}` }).toBeGreaterThanOrEqual(43.9);
    };
    await parar(page);
    await pasa(60);
    const pasos = mapa.locator(".pase-mapa-pasos[data-ver] button");
    for (const [lado, cual] of [["Necesito personal", ".pase-mapa-cara"], ["Quiero trabajar", ".pase-mapa-turno"]]) {
      const local = cual === ".pase-mapa-cara";
      await selector(page, lado).click();
      await pasa(1_500);
      for (let i = 0; i < 3; i++) {
        // Donde están los tres: del local, el segundo paso; de quien trabaja, el primero.
        await pasos.nth(local ? 1 : 0).click();
        await pasa(1_600);
        if (!i) {
          await mirar(`${lado}, los tres`);
          await pasos.nth(local ? 0 : 1).click();
          await pasa(2_400);
          await mirar(`${lado}, el otro paso`);
          await pasos.nth(local ? 1 : 0).click();
          await pasa(1_600);
        }
        const cosa = mapa.locator(cual).nth(i);
        await seToca(cosa, `${lado}, ${i}`);
        await cosa.click();
        await pasa(1_550);
        await mirar(`${lado}, ${i} confirma`);
        // Recién sale, y a mitad de camino.
        await pasa(local ? 1_050 : 1_650);
        await mirar(`${lado}, ${i} sale`);
        await pasa(550);
        await mirar(`${lado}, ${i} en camino`);
        await pasa(3_000);
        await expect(sello(page)).toHaveText("¡Oído!");
        await mirar(`${lado}, ${i} llegó`);
      }
    }
  }
};
for (const [cuales, pantallas, letra] of [
  ["celulares chicos", [[320, 568], [360, 640]], 16],
  ["celulares", [[390, 664], [390, 844]], 16],
  ["el celular acostado", [[667, 375], [844, 390], [640, 336]], 16],
  ["ventanas bajas", [[375, 553], [320, 512], [390, 480]], 16],
  ["tablets", [[768, 1024], [1024, 768]], 16],
  ["compus", [[1280, 577], [1440, 900], [1920, 1080]], 16],
  ["la letra del navegador al doble", [[390, 844], [768, 1024], [1440, 900]], 32],
] as [string, number[][], number][]) {
  // Una prueba por pantalla: recorrer todos los momentos de tres juntas no entra en el tiempo de la máquina de GitHub.
  for (const [width, height] of pantallas) {
    test(`cómo funciona entra entero, de los dos lados y en cada momento: ${cuales}, ${width}x${height}`, async ({ page }) => {
      test.slow();
      await page.clock.install();
      await sinDibujo(page);
      await sinSesion(page);
      await medirMapa(page, [[width, height]], letra);
    });
  }
}

test("la letra tiza respira: lejos de lo que tiene arriba, y con los renglones separados", async ({ page }) => {
  await sinSesion(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[320, 568], [384, 701], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const m = await page.evaluate(() => {
      const caja = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const renglon = (s: string) => {
        const e = getComputedStyle(document.querySelector(s)!);
        return parseFloat(e.lineHeight) / parseFloat(e.fontSize);
      };
      return {
        titulo: caja("#inicio-titulo").top - caja("#inicio [data-pase-logo]").bottom,
        renglones: ["#inicio-titulo", "#problema-titulo", "#cierre-titulo"].map(renglon),
        botones: caja("#hero-ctas").bottom + window.scrollY,
      };
    });
    const donde = `a ${width}x${height}: ${JSON.stringify(m)}`;
    expect(m.titulo, donde).toBeGreaterThanOrEqual(32);
    expect(Math.min(...m.renglones), donde).toBeGreaterThan(1.1);
    // El aire no se lo sacan a los botones: siguen enteros en la primera pantalla.
    expect(m.botones, donde).toBeLessThanOrEqual(height);
  }
});

test("el problema nunca queda escondido: con la letra muy grande va quieto y entero, y si al cargar ya se ve no se borra", async ({ page }) => {
  await sinSesion(page);
  const mensaje = page.locator(".pase-mosaico-mensaje");
  const dicho = mensaje.locator(".pase-mosaico-dicho p");
  const pregunta = page.locator("#problema-titulo");
  // Zoom al 400 %: no entra nada fijo. Van uno debajo del otro, con las caras de un tamaño que se puede tocar.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = "200%")));
  await page.goto("/");
  await expect(page.locator(".pase-mosaico-escena")).toHaveCSS("position", "relative");
  const caras = page.locator(".pase-mosaico-gente").getByRole("button");
  await caras.first().scrollIntoViewIfNeeded();
  await expect(dicho).toHaveCSS("opacity", "1");
  await expect(pregunta).toHaveCSS("opacity", "1");
  for (const cara of await caras.all()) expect((await cara.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  // Tocar una cara lleva a «cómo funciona», que va debajo, con esa persona.
  await caras.last().click();
  await expect(page.getByRole("button", { name: /^Elegir a Diego/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".pase-mapa-cuento[data-ve]")).toContainText(/^Ya llegó.*Diego, 20:52/, LLEGADA);
  await expect.poll(() => page.locator(".pase-mapa").evaluate((el) => Math.abs(Math.round(el.getBoundingClientRect().top)))).toBeLessThanOrEqual(2);

  // Quien llega subiendo encuentra el mosaico armado, no un hueco.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(mensaje).toHaveAttribute("data-chat", "espera");
  await bajarEnElProblema(page, ABIERTO);
  await expect(page.locator(".pase-mapa-encima")).toHaveCSS("opacity", "1");
  await bajarEnElProblema(page, 1.3);
  await expect(pregunta).toHaveCSS("opacity", "1");
  await expect(caras.first()).toHaveCSS("opacity", "1");

  // Cargar con el mensaje ya a la vista: queda como lo mandó el servidor, sin esperar ni volver a escribirse.
  await page.goto("/#problema");
  await page.reload();
  await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", /si|no/);
  await expect(mensaje).not.toHaveAttribute("data-chat");
  await expect(dicho).toHaveCSS("opacity", "1");
});

test("una idea por pantalla: el mensaje de Martín y el cierre la ocupan entera, sin nada cortado", async ({ page }) => {
  await sinSesion(page);
  // Sin animaciones, para medir el lugar final y no una pieza a mitad de su entrada.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[1920, 1080], [1280, 720], [768, 1024], [390, 844], [320, 640], [844, 390], [667, 375]]) {
    const medida = `${width} x ${height}`;
    await page.setViewportSize({ width, height });
    await page.goto("/");
    for (const selector of [".pase-mosaico-mensaje", "#cierre"]) {
      const m = await page.locator(selector).evaluate((el) => {
        const caja = el.getBoundingClientRect();
        const piezas = [...el.querySelectorAll("h2, p, a")].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 0);
        const arriba = Math.min(...piezas.map((r) => r.top)) - caja.top;
        const abajo = caja.bottom - Math.max(...piezas.map((r) => r.bottom));
        return { alto: caja.height / window.innerHeight, arriba, abajo, costado: Math.min(...piezas.map((r) => Math.min(r.left, window.innerWidth - r.right))) };
      });
      expect(m.alto, `${selector} en ${medida}: ocupa la pantalla`).toBeGreaterThanOrEqual(0.999);
      expect(m.alto, `${selector} en ${medida}: no se pasa de la pantalla`).toBeLessThanOrEqual(1.001);
      expect(m.arriba, `${selector} en ${medida}: no queda bajo el encabezado`).toBeGreaterThanOrEqual(64);
      expect(m.abajo, `${selector} en ${medida}: aire abajo`).toBeGreaterThanOrEqual(24);
      // El mensaje va centrado en lo que deja el encabezado, con la hora arriba de todo.
      if (height > 500 && selector === "#cierre") expect(Math.abs(m.arriba - m.abajo), `${selector} en ${medida}: centrado`).toBeLessThanOrEqual(4);
      expect(m.costado, `${selector} en ${medida}: margen a los costados`).toBeGreaterThanOrEqual(15);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), medida).toBeLessThanOrEqual(0);
  }

  // Con la letra del teléfono al doble, el mensaje y la pregunta tampoco se cortan a los costados.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const derecha = await page.locator("#problema").evaluate((el) => Math.max(...[...el.querySelectorAll(".pase-mosaico-dicho p, h2:not(.sr-only)")].map((x) => {
      const texto = document.createRange();
      texto.selectNodeContents(x);
      return Math.max(x.getBoundingClientRect().left, texto.getBoundingClientRect().right);
    })));
  expect(derecha, "letra al doble en 320 px").toBeLessThanOrEqual(320 - 15);
});

// La hora va en blanco sobre la foto, que tiene un azulejo blanco con flash; el mensaje, oscuro en su viñeta: que los dos se lean.
const leerElMensaje = async (page: Page, pantallas: number[][], letra: number) => {
  if (letra !== 16) await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: letra } });
  for (const [width, height] of pantallas) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await bajarEnElProblema(page, 0);
    // Al bajar, la apertura se desvanece arriba de todo: con su velo todavía puesto, el fondo se mide más claro.
    await pasarApertura(page);
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>(".pase-mosaico-foto img")!.naturalWidth > 0);
    await expect(page.locator(".pase-mosaico-dicho p")).toHaveCSS("opacity", "1");
    await expect(page.locator(".pase-mosaico-puntos")).toHaveCSS("opacity", "0");
    const [hora, dicho] = [(await page.locator(".pase-mosaico-hora").boundingBox())!, (await page.locator(".pase-mosaico-dicho p").boundingBox())!];
    expect(dicho.y - hora.y - hora.height, `${width} x ${height}, letra de ${letra}: la hora no pisa el nombre`).toBeGreaterThanOrEqual(0);
    // El color de cada letra, y después sin las letras, para mirar sólo lo que tienen atrás.
    const tintas = await page.evaluate((cuales) => cuales.map((s) => getComputedStyle(document.querySelector(s)!).color.match(/[\d.]+/g)!.map(Number)), [".pase-mosaico-dicho p", ".pase-mosaico-dicho b", ".pase-mosaico-hora"]);
    await page.addStyleTag({ content: ".pase-mosaico-dicho p, .pase-mosaico-dicho b, .pase-mosaico-hora { color: transparent !important; animation: none !important; }" });
    // Si la ventana es muy baja la escena no queda fija: bajando, el mensaje se va por detrás del encabezado.
    const fija = await page.locator(".pase-mosaico-escena").evaluate((el) => getComputedStyle(el).position === "sticky");
    for (const cuanto of fija ? [0, 0.65] : [0]) {
      await bajarEnElProblema(page, cuanto);
      await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
      const renglones = await page.evaluate((cuales) => {
        return cuales.flatMap((s, tinta) => {
          const el = document.querySelector(s)!;
          if (+getComputedStyle(el).opacity < 0.5) return [];
          const texto = document.createRange();
          texto.selectNodeContents(el);
          return [...texto.getClientRects()].filter((r) => r.width > 4).map((r) => ({ tinta, clip: { x: r.left, y: r.top, width: r.width, height: r.height } }));
        });
      }, [".pase-mosaico-dicho p", ".pase-mosaico-dicho b", ".pase-mosaico-hora"]);
      for (const { tinta, clip } of renglones) {
        const foto = (await page.screenshot({ clip })).toString("base64");
        const contraste = await page.evaluate(async ([foto, tinta]) => {
          const imagen = new Image();
          imagen.src = `data:image/png;base64,${foto}`;
          await imagen.decode();
          const lienzo = Object.assign(document.createElement("canvas"), { width: imagen.width, height: imagen.height });
          const c = lienzo.getContext("2d")!;
          c.drawImage(imagen, 0, 0);
          const { data } = c.getImageData(0, 0, imagen.width, imagen.height);
          const lineal = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
          const luz: number[] = [];
          for (let i = 0; i < data.length; i += 4) luz.push(0.2126 * lineal(data[i]) + 0.7152 * lineal(data[i + 1]) + 0.0722 * lineal(data[i + 2]));
          luz.sort((a, b) => a - b);
          const letra = 0.2126 * lineal(tinta[0]) + 0.7152 * lineal(tinta[1]) + 0.0722 * lineal(tinta[2]);
          // Contra lo más claro y lo más oscuro que tiene atrás: vale para letra blanca y para letra negra.
          return Math.min(...[0.02, 0.98].map((parte) => luz[Math.floor(luz.length * parte)]).map((fondo) => (Math.max(fondo, letra) + 0.05) / (Math.min(fondo, letra) + 0.05)));
        }, [foto, tintas[tinta]] as [string, number[]]);
        expect(contraste, `${width} x ${height}, letra de ${letra}, bajando ${cuanto}: ${JSON.stringify(clip)}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
};
for (const letra of [16, 24, 32]) {
  test(`el mensaje de Martín se lee sobre la foto del delantal, entero y mientras se achica, con la letra en ${letra} px`, async ({ page }) => {
    test.slow();
    await sinSesion(page);
    await leerElMensaje(page, [[320, 480], [320, 568], [390, 664], [390, 844], [768, 1024], [480, 480], [600, 600], [640, 600], [844, 390], [1280, 577], [1440, 900]], letra);
  });
}

/** El mosaico armado, en cada pantalla: `letra` es el tamaño de fuente por defecto del navegador. */
const medirElMosaico = async (page: Page, pantallas: number[][], letra = 16) => {
  if (letra !== 16) await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: letra } });
  for (const [width, height] of pantallas) {
    const medida = `${width} x ${height}, letra de ${letra}`;
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const gente = page.locator(".pase-mosaico-gente");
    const fija = await page.locator(".pase-mosaico-escena").evaluate((el) => getComputedStyle(el).position === "sticky");
    if (fija) {
      await bajarEnElProblema(page, ARMADO);
      await expect(page.locator("#problema-titulo")).toHaveCSS("opacity", "1");
    } else await gente.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
    const medir = () =>
      gente.evaluate((el) => {
        const caja = el.getBoundingClientRect();
        const tarjetas = [...el.querySelectorAll(".pase-mosaico-tarjeta")].map((x) => ({ r: x.getBoundingClientRect(), cara: x.tagName === "BUTTON" })).filter((t) => t.r.width > 0);
        const letras = el.querySelector("#problema-titulo")!.firstChild!;
        const palabras = [...letras.textContent!.matchAll(/\S+/g)].map((m) => {
          const palabra = document.createRange();
          palabra.setStart(letras, m.index);
          palabra.setEnd(letras, m.index + m[0].length);
          return palabra.getBoundingClientRect();
        });
        const seCruzan = (a: DOMRect, b: DOMRect, aire: number) => a.left < b.right + aire && b.left < a.right + aire && a.top < b.bottom + aire && b.top < a.bottom + aire;
        const caras = tarjetas.filter((t) => t.cara).map((t) => t.r);
        return {
          palabras: palabras.length,
          pisan: tarjetas.filter((t) => palabras.some((p) => seCruzan(t.r, p, 8))).length,
          chocan: tarjetas.filter((t, i) => tarjetas.some((o, j) => j > i && seCruzan(t.r, o.r, 4))).length,
          costadoDeLasPalabras: Math.min(...palabras.map((p) => Math.min(p.left, window.innerWidth - p.right))),
          bajoElEncabezado: Math.min(...tarjetas.map((t) => t.r.top)) - caja.top - 64,
          abajo: caja.bottom - Math.max(...tarjetas.map((t) => t.r.bottom)),
          costadoDeLasCaras: Math.min(...caras.map((r) => Math.min(r.left, window.innerWidth - r.right))),
          caras: caras.length,
          lado: caras[0].width,
          desborde: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
    const m = await medir();
    const donde = `${medida}: ${JSON.stringify(m)}`;
    expect(m.palabras, donde).toBe(5);
    expect(m.pisan, donde).toBe(0);
    expect(m.chocan, donde).toBe(0);
    expect(m.costadoDeLasPalabras, donde).toBeGreaterThanOrEqual(12);
    expect(m.bajoElEncabezado, donde).toBeGreaterThanOrEqual(4);
    expect(m.abajo, donde).toBeGreaterThanOrEqual(4);
    expect(m.costadoDeLasCaras, donde).toBeGreaterThanOrEqual(12);
    expect(m.lado, donde).toBeGreaterThanOrEqual(44);
    // Las tres que después vienen. Con el celular acostado hay dos filas y queda la del centro.
    if (letra === 16 && width >= 480) expect(m.caras, donde).toBe(width > height && height < 500 ? 1 : 3);
    expect(m.desborde, donde).toBeLessThanOrEqual(0);
    for (const cara of await gente.getByRole("button").all()) if (await cara.isVisible()) await cara.click({ trial: true });
  }
};
const PANTALLAS = [[320, 568], [344, 882], [390, 664], [390, 844], [768, 1024], [568, 320], [640, 600], [667, 375], [844, 390], [1024, 768], [1280, 577], [1440, 900], [1920, 1080], [2560, 1080]];

for (const [como, reducedMotion] of [["fijo", "no-preference"], ["quieto", "reduce"]] as const) {
  test(`el mosaico ${como} entra entero en cualquier pantalla: nada pisa la pregunta, y las caras se pueden tocar`, async ({ page }) => {
    test.slow();
    await sinSesion(page);
    await page.emulateMedia({ reducedMotion });
    await medirElMosaico(page, [...PANTALLAS, [320, 300], [400, 360]]);
  });
}

for (const letra of [24, 32]) {
  test(`el mosaico entra entero con la letra del navegador en ${letra} px`, async ({ page }) => {
    test.slow();
    await sinSesion(page);
    await medirElMosaico(page, [[360, 801], [390, 844], [768, 1024], [844, 390], [1280, 800], [1280, 1080], [1920, 1080]], letra);
  });
}

// El final de Square (Julieta, 2026-12-22): en la compu y en el celular son dos animaciones distintas.
test("el cierre en la compu: una tarjeta grande apagada que cambia, un rastro que sigue al mouse y se apaga", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await sinSesion(page);
  await page.goto("/");
  const cierre = page.locator("#cierre");
  const tarjetas = cierre.locator(".pase-cierre-tarjetas img");
  await expect(tarjetas).toHaveCount(14);
  expect(await tarjetas.evaluateAll((fotos) => fotos.every((f) => f.getAttribute("alt") === ""))).toBe(true);
  // Bajar recién cuando la página arrancó. Que los avisos del navegador lleguen juntos lo cuida `avisosJuntos.test.tsx`.
  await expect(cierre.locator(".pase-cierre-titulo")).toHaveAttribute("data-reveal", "pending");
  await page.evaluate(() => window.scrollTo(0, document.querySelector("#cierre")!.getBoundingClientRect().top + window.scrollY));
  await expect(cierre.locator(".pase-cierre-titulo")).toHaveAttribute("data-reveal", "shown");
  await expect(cierre).not.toHaveAttribute("data-aro");
  /** Las que se ven: cuál es, cuánto mide y cuánto brilla. */
  const vistas = () =>
    tarjetas.evaluateAll((fotos) =>
      fotos
        .map((f) => ({ src: f.getAttribute("src"), lado: Math.round(f.getBoundingClientRect().width), brillo: +getComputedStyle(f).opacity }))
        .filter((f) => f.brillo > 0.02)
    );
  // Quieto: una sola, grande y apagada. Y va cambiando.
  await expect.poll(async () => (await vistas()).map((v) => [v.lado, +v.brillo.toFixed(2)])).toEqual([[480, 0.3]]);
  const primera = (await vistas())[0].src;
  await expect.poll(async () => (await vistas()).some((v) => v.src !== primera), { timeout: 6000 }).toBe(true);
  // Al mover: varias chicas y ninguna grande.
  await page.mouse.move(300, 200);
  let masALaVez = 0;
  for (let i = 0; i <= 40; i++) {
    await page.mouse.move(300 + i * 20, 200 + Math.sin(i / 6) * 120);
    if (i % 8 === 0) masALaVez = Math.max(masALaVez, (await vistas()).filter((v) => v.lado <= 161).length);
  }
  await expect.poll(async () => (masALaVez = Math.max(masALaVez, (await vistas()).filter((v) => v.lado <= 161).length))).toBeGreaterThanOrEqual(3);
  expect((await vistas()).filter((v) => v.lado > 200 && v.brillo > 0.29)).toEqual([]);
  // Al parar se apagan todas y queda negro; al rato vuelve la grande.
  await expect.poll(vistas, { intervals: [50] }).toEqual([]);
  await expect.poll(async () => (await vistas()).map((v) => v.lado), { timeout: 6000 }).toEqual([480]);
  // Las tarjetas nunca se llevan el clic.
  await expect(cierre.getByRole("link", { name: "Necesito personal" })).toHaveAttribute("href", /register/);
  await cierre.getByRole("link", { name: "Necesito personal" }).click({ trial: true });
});

test.describe("el cierre en el celular", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024]]) {
    test(`las tarjetas forman un aro que gira al bajar y no pisa el título ni los botones, a ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await sinSesion(page);
      await page.goto("/");
      const cierre = page.locator("#cierre");
      await expect(cierre).toHaveAttribute("data-aro", "");
      // Primero entran el título y los botones: suben 20 px al aparecer, y a mitad de camino el roce daba distinto según qué tan rápido cargara la página.
      for (const parte of ["[data-cierre-titulo]", "[data-cierre-botones]"]) {
        await cierre.locator(parte).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect
          .poll(() => cierre.locator(`[data-reveal]:has(${parte})`).evaluate((el) => el.dataset.reveal === "shown" && el.getAnimations().length === 0))
          .toBe(true);
      }
      const en = (parte: number) =>
        page.evaluate(async (f) => {
          const c = document.querySelector<HTMLElement>("#cierre")!;
          const arriba = c.getBoundingClientRect().top + window.scrollY;
          window.scrollTo({ top: arriba - window.innerHeight * (1 - f), behavior: "instant" });
          // Hasta que el giro alcanza al scroll.
          const fotos = [...document.querySelectorAll<HTMLElement>(".pase-cierre-tarjetas img")];
          let antes = "";
          for (let i = 0; i < 90; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            const ahora = fotos.map((x) => x.style.transform).join();
            if (ahora === antes && i > 3) break;
            antes = ahora;
          }
          const texto = [...c.querySelectorAll("h2 span, a")].map((x) => x.getBoundingClientRect());
          let roce = 0;
          for (const foto of fotos) {
            const a = foto.getBoundingClientRect();
            for (const b of texto) roce = Math.max(roce, Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)));
          }
          return { lugares: antes, roce, desborde: document.documentElement.scrollWidth - window.innerWidth };
        }, parte);
      const momentos = [await en(0.6), await en(0.8), await en(1), await en(1.2)];
      expect(new Set(momentos.map((m) => m.lugares)).size, "gira con el scroll").toBe(4);
      for (const m of momentos) {
        expect(m.roce, "apenas roza").toBeLessThanOrEqual(8);
        expect(m.desborde).toBeLessThanOrEqual(0);
      }
      // Unas prendidas y otras apagadas.
      const brillo = await cierre.locator(".pase-cierre-tarjetas img").evaluateAll((fotos) => fotos.map((f) => +(f as HTMLElement).style.opacity));
      expect(Math.max(...brillo)).toBe(1);
      expect(Math.min(...brillo)).toBe(0);
    });
  }

  test("con «reducir movimiento» el aro queda quieto y el título, a la vista", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    const lugares = () => page.locator(".pase-cierre-tarjetas img").evaluateAll((fotos) => fotos.map((f) => (f as HTMLElement).style.transform).join());
    await page.evaluate(() => window.scrollTo(0, document.querySelector("#cierre")!.getBoundingClientRect().top + window.scrollY - 200));
    await expect.poll(lugares).toContain("translate3d");
    const antes = await lugares();
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(300);
    expect(await lugares()).toBe(antes);
    await expect(page.locator("#cierre-titulo span").last()).toHaveCSS("opacity", "1");
  });
});

/** Elige un lado en `MapaEnVivo`: las tarjetas arrancan por ése. */
const elegirElLado = async (page: Page, nombre: string) => {
  await bajarEnElProblema(page, ABIERTO, "mapa");
  await selector(page, nombre).click();
  await expect(selector(page, nombre)).toHaveAttribute("aria-pressed", "true");
};

// El efecto de la portada de antiwebslop.com (Julieta, 2026-12-22): primero la frase; después entran, pasan y se van todas las tarjetas.
for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
  test(`los dos lados: la frase llega sola, las tarjetas la rodean y al final quedan los botones, a ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    const lados = page.locator("[data-pase-lados]");
    await expect(lados.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    // Queda fija lo que tardan en pasar las dos filas.
    await expect(lados.locator(".pase-pasada-fijo")).toHaveCSS("position", "sticky");
    await expect(lados.locator(".pase-lugar")).toHaveCount(14);
    /** Baja hasta esa parte del tramo fijo (0, recién fija; 1, a punto de soltarse) y mide dos cuadros después. */
    const en = (parte: number) =>
      page.evaluate(async (f) => {
        const p = document.querySelector<HTMLElement>(".pase-pasada")!;
        window.scrollTo(0, p.getBoundingClientRect().top + window.scrollY + (p.offsetHeight - window.innerHeight) * f);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const lado = document.querySelector<HTMLElement>("[data-pase-lados]")!.dataset.paseLados!;
        // La frase, medida por su texto y no por su caja.
        const texto = document.createRange();
        texto.selectNodeContents(document.querySelector(`[data-lado="${lado}"] .pase-pasada-frase h2`)!);
        const frase = texto.getBoundingClientRect();
        const renglones = [...texto.getClientRects()];
        const botones = [...document.querySelectorAll(".pase-pasada-boton a")].map((el) => el.getBoundingClientRect());
        const cajas = [...document.querySelectorAll(".pase-cuerpo")].map((el) => el.getBoundingClientRect()).filter((r) => r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight);
        const pisa = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const medio = window.innerWidth / 2;
        const porElCentro = cajas.filter((r) => r.left < medio && r.right > medio);
        return {
          lado,
          frase: Math.round((frase.top + frase.bottom) / 2),
          enPantalla: frase.top > 0 && frase.bottom < window.innerHeight,
          izquierda: Math.min(...cajas.map((r) => r.left)),
          tarjetas: cajas.length,
          // Las que se ven, por su número, y dónde está cada una.
          seVen: [...document.querySelectorAll(".pase-cuerpo")].flatMap((el, i) => {
            const r = el.getBoundingClientRect();
            return r.right > 0 && r.left < window.innerWidth ? [{ n: i, x: r.left }] : [];
          }),
          alCentro: [...document.querySelectorAll(".pase-cuerpo")].flatMap((el, i) => {
            const r = el.getBoundingClientRect();
            return r.left < medio && r.right > medio ? [i] : [];
          }),
          arriba: cajas.filter((r) => r.bottom <= frase.top).length,
          abajo: cajas.filter((r) => r.top >= frase.bottom).length,
          pisan: cajas.filter((r) => botones.some((b) => pisa(r, b))).length,
          // Cuánto se mete una tarjeta por detrás de un renglón.
          roce: Math.max(0, ...cajas.flatMap((r) => renglones.map((l) => Math.min(r.right - l.left, l.right - r.left, r.bottom - l.top, l.bottom - r.top)))),
          seTocan: cajas.filter((a, i) => cajas.some((b, k) => k > i && pisa(a, b))).length,
          crece: Math.max(0, ...porElCentro.map((r) => r.width)) / document.querySelector<HTMLElement>(".pase-lugar")!.offsetWidth,
          boton: Math.round(Math.min(...botones.map((b) => b.top)) - frase.bottom),
          botonEnPantalla: botones.every((b) => b.bottom <= window.innerHeight),
          loQueSigue: Math.round(document.querySelector("#preguntas")!.getBoundingClientRect().top - window.innerHeight),
        };
      }, parte);
    for (const [boton, primero, segundo] of [["Necesito personal", "local", "trabajo"], ["Quiero trabajar", "trabajo", "local"]]) {
      await elegirElLado(page, boton);
      // La frase ya se lee, camino a su lugar, y todavía no hay ninguna tarjeta.
      const llegada = await en(-0.09);
      expect(llegada.enPantalla).toBe(true);
      expect(llegada.tarjetas).toBe(0);
      // Cuando queda fija entra la primera, por la derecha.
      const fija = await en(0);
      expect(fija.tarjetas).toBeGreaterThanOrEqual(1);
      expect(fija.izquierda).toBeGreaterThan(width / 2);
      // En todo el recorrido la frase no se mueve, las tarjetas apenas rozan las palabras (como en la referencia), nunca los botones ni otra tarjeta, y pasan las catorce por el centro: primero las del lado elegido.
      const pasaron: number[] = [];
      const seVio: string[] = [];
      let crece = 0;
      let antes = fija.seVen;
      for (let i = 1; i < 60; i++) {
        const m = await en(i / 60);
        const donde = `${boton}, a ${i} de 60`;
        crece = Math.max(crece, m.crece);
        // Nunca se ven tarjetas de un lado con la frase del otro. Las primeras se van hacia la izquierda; las segundas vuelven hacia la derecha (Julieta, 2026-12-24).
        expect(m.seVen.filter(({ n }) => (n < 7 ? "local" : "trabajo") !== m.lado), donde).toEqual([]);
        for (const { n, x } of m.seVen) {
          const venia = antes.find((t) => t.n === n);
          if (venia) expect(Math.sign(x - venia.x), `${donde}, la ${n}`).toBe(m.lado === primero ? -1 : 1);
        }
        antes = m.seVen;
        expect(m.pisan, donde).toBe(0);
        expect(m.roce, donde).toBeLessThanOrEqual(11);
        expect(m.seTocan, donde).toBe(0);
        expect(Math.abs(m.frase - fija.frase), donde).toBeLessThanOrEqual(1);
        m.alCentro.forEach((n) => pasaron.includes(n) || pasaron.push(n));
        if (m.lado !== seVio[seVio.length - 1]) seVio.push(m.lado);
      }
      const [local, trabajo] = [[0, 1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12, 13]];
      expect(pasaron, boton).toEqual(primero === "local" ? [...local, ...trabajo] : [...trabajo, ...local]);
      expect(seVio, boton).toEqual([primero, segundo]);
      expect(crece, boton).toBeGreaterThan(1.25);
      // En cada mitad hay arriba y abajo.
      for (const parte of [0.22, 0.7]) {
        const m = await en(parte);
        expect(m.arriba, `${boton}, a ${parte}`).toBeGreaterThanOrEqual(1);
        expect(m.abajo, `${boton}, a ${parte}`).toBeGreaterThanOrEqual(1);
      }
      // Al final se fueron todas: quedan la frase y los dos botones, y lo que sigue todavía no asoma.
      const final = await en(1);
      expect(final.tarjetas).toBe(0);
      // Con un píxel de redondeo: justo ahí se suelta.
      expect(Math.abs(final.frase - fija.frase)).toBeLessThanOrEqual(1);
      expect(Math.abs(final.boton - 28)).toBeLessThanOrEqual(1);
      expect(final.botonEnPantalla).toBe(true);
      expect(final.loQueSigue).toBeGreaterThanOrEqual(0);
    }
  });
}

// Una notebook con la ventana baja (Julieta, 2026-12-22: medía 115 px): el borde vacío de la tarjeta pasa por detrás del encabezado o del borde de abajo; el contenido, nunca.
test("los dos lados, en una compu de poca altura: la tarjeta del centro crece y su contenido se ve entero, a 1280x577", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 577 });
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
  const m = await page.evaluate(async () => {
    const pista = document.querySelector<HTMLElement>(".pase-pasada")!;
    const desde = pista.getBoundingClientRect().top + window.scrollY;
    const largo = pista.offsetHeight - window.innerHeight;
    const toca = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const peor = { centro: new Array<number>(14).fill(0), tocanUnBoton: 0, seTocan: 0, arriba: Infinity, abajo: Infinity };
    for (let i = 0; i <= 160; i++) {
      window.scrollTo(0, desde + (largo * i) / 160);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const encabezado = document.querySelector("header")!.getBoundingClientRect().bottom;
      const botones = [...document.querySelectorAll(".pase-pasada-boton a")].map((el) => el.getBoundingClientRect());
      const cajas = [...document.querySelectorAll(".pase-cuerpo")].map((el, n) => ({ n, el, r: el.getBoundingClientRect() })).filter(({ r }) => r.right > 0 && r.left < window.innerWidth);
      cajas.forEach(({ n, el, r }, k) => {
        if (r.left < window.innerWidth / 2 && r.right > window.innerWidth / 2) peor.centro[n] = Math.max(peor.centro[n], r.width);
        if (botones.some((b) => toca(r, b))) peor.tocanUnBoton++;
        if (cajas.some((otra, j) => j > k && toca(r, otra.r))) peor.seTocan++;
        const contenido = el.querySelector(".pase-mini")!.getBoundingClientRect();
        peor.arriba = Math.min(peor.arriba, contenido.top - encabezado);
        peor.abajo = Math.min(peor.abajo, window.innerHeight - contenido.bottom);
      });
    }
    return { ...peor, centro: Math.min(...peor.centro) };
  });
  // Las catorce, no sólo la más grande.
  expect(m.centro).toBeGreaterThanOrEqual(180);
  expect(m.tocanUnBoton).toBe(0);
  expect(m.seTocan).toBe(0);
  expect(m.arriba, "el contenido, debajo del encabezado").toBeGreaterThanOrEqual(0);
  expect(m.abajo, "el contenido, dentro de la pantalla").toBeGreaterThanOrEqual(0);
});

test("los dos lados, en una ventana angosta y apaisada: los botones del final entran cuando la última tarjeta ya se corrió", async ({ page }) => {
  await sinSesion(page);
  test.slow();
  // Las peores medidas: la pisaba 29 y 15 px; y en una tablet acostada, 42 y 29.
  for (const [width, height] of [[861, 670], [900, 660], [1024, 820], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const pasada = page.locator(".pase-pasada");
    await expect(pasada).toHaveAttribute("data-recorrido", /si|no/);
    await expect(pasada).toHaveAttribute("data-recorrido", "si");
    const m = await page.evaluate(async () => {
      const pista = document.querySelector<HTMLElement>(".pase-pasada")!;
      const desde = pista.getBoundingClientRect().top + window.scrollY;
      const largo = pista.offsetHeight - window.innerHeight;
      let tocan = 0;
      let seVio = false;
      for (let y = Math.round(largo * 0.75); y <= largo; y += 4) {
        window.scrollTo(0, desde + y);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        for (const boton of document.querySelectorAll(".pase-pasada-boton a")) {
          const b = boton.getBoundingClientRect();
          if (b.top >= window.innerHeight) continue;
          seVio = true;
          for (const t of document.querySelectorAll(".pase-cuerpo")) {
            const r = t.getBoundingClientRect();
            if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) tocan++;
          }
        }
      }
      return { tocan, seVio };
    });
    expect(m, `${width}x${height}`).toEqual({ tocan: 0, seVio: true });
  }
});

for (const [ancho, alto] of [
  [1440, 900],
  [390, 844],
]) {
  test(`los dos lados: las fotos de las tarjetas no se piden al abrir la página, y sí antes de llegar (${ancho}x${alto})`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.goto("/");
    const pista = page.locator(".pase-pasada");
    await expect(pista).toHaveAttribute("data-recorrido", "si");
    const pedidas = () =>
      pista.locator("img").evaluateAll((els) => {
        const n = (els as HTMLImageElement[]).filter((el) => el.loading === "eager").length;
        return n === 0 ? "ninguna" : n === els.length ? "todas" : "algunas";
      });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    expect(await pedidas()).toBe("ninguna");
    await pista.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 1.5 * window.innerHeight, behavior: "instant" }));
    await expect.poll(pedidas).toBe("todas");
  });
}

test("los dos lados se ven sin tocar nada: quienes se postulan a tu turno y, después, los turnos publicados", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const lados = page.locator("[data-pase-lados]");
  const como = page.locator("#como");
  const trabajar = page.locator("#trabajar");
  // Sin pastilla: el lado se elige en «cómo funciona» (Julieta, 2026-12-23).
  await expect(lados.getByRole("button")).toHaveCount(0);
  await expect(como.getByRole("heading", { level: 2 })).toHaveText("Personal gastronómico verificado, cerca de tu local");
  await expect(trabajar.getByRole("heading", { level: 2 })).toHaveText("Encontrá trabajo en gastronomía, por turno y cerca tuyo");
  // La frase va sola: sin renglón gris debajo (Abril, 2026-12-21).
  await expect(lados.locator(".pase-pasada-frase p")).toHaveCount(0);
  // Lo que muestran las tarjetas está escrito como lista, para el lector de pantalla. Las dos, sin importar cuál se ve.
  await expect(como.getByRole("listitem")).toHaveCount(6);
  await expect(como.getByRole("listitem").first()).toHaveText("Pedís «Necesito un mozo hoy de 21 a 2» y se postulan 3 personas");
  await expect(como.getByRole("listitem").nth(1)).toHaveText("Lucía M., moza, a 4 cuadras, 4,9 en 23 turnos");
  await expect(como.locator(".pase-lugar").nth(2)).toContainText("Lucía M.");
  await expect(trabajar.getByRole("listitem")).toHaveCount(7);
  await expect(trabajar.getByRole("listitem").first()).toHaveText("Bartender en Bar La Vasca. Hoy, de 21 a 2 h, $70.000, a 4 cuadras");
  await expect(trabajar.locator(".pase-lugar").first()).toContainText("$70.000");
  // Los dos caminos al alta, con los mismos botones del inicio, y sin renglones chicos alrededor (Abril, 2026-12-21).
  await expect(lados.getByRole("link", { name: "Necesito personal" })).toHaveAttribute("href", "/register?rol=comercio");
  await expect(lados.getByRole("link", { name: "Quiero trabajar" })).toHaveAttribute("href", "/register?rol=trabajador");
  await expect(lados).not.toContainText("de ejemplo");
  // Sobre una foto el puesto va en un renglón: el segundo caía donde la foto ya no está apagada y no se leía.
  const renglones = await lados.locator(".pase-mini-llena b").evaluateAll((els) =>
    els.map((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    })
  );
  expect(renglones).toEqual([1, 1, 1, 1, 1]);
  // Las fotos ya están pedidas al llegar: no esperan a que cada tarjeta asome por el costado.
  await lados.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect.poll(() => lados.locator(".pase-pasada-fila img").evaluateAll((els) => (els as HTMLImageElement[]).every((el) => el.loading === "eager"))).toBe(true);
  // Sin reloj ni minutos: en la landing se leen como una promesa.
  await expect(lados).not.toContainText(/\d min|\d{2}:\d{2}/);
  // Sin cinta de puestos en ningún ancho (2026-12-21).
  await expect(page.locator(".pase-cinta")).toHaveCount(0);
});

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`los dos lados: el color y la frase cambian una sola vez, cuando ya pasaron las tarjetas del primero, a ${width}x${height}`, async ({ page }) => {
    // Pedidos de Julieta, 2026-12-23: blanco para el local y negro para quien trabaja, igual que en «cómo funciona».
    const NEGRO = "rgb(10, 10, 10)";
    const BLANCO = "rgb(255, 255, 255)";
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    const lados = page.locator("[data-pase-lados]");
    const menu = page.locator("header").getByRole("button", { name: "Abrir menú" });
    await expect(lados.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    const irA = (parte: number) =>
      page.evaluate((f) => {
        const p = document.querySelector<HTMLElement>(".pase-pasada")!;
        window.scrollTo(0, p.getBoundingClientRect().top + window.scrollY + (p.offsetHeight - window.innerHeight) * f);
      }, parte);
    const seVe = async (lado: "local" | "trabajo") => {
      await expect(lados).toHaveAttribute("data-pase-lados", lado);
      await expect(lados).toHaveCSS("background-color", lado === "local" ? BLANCO : NEGRO);
      await expect(page.locator('[data-lado="local"] .pase-pasada-frase')).toHaveCSS("opacity", lado === "local" ? "1" : "0");
      await expect(page.locator('[data-lado="trabajo"] .pase-pasada-frase')).toHaveCSS("opacity", lado === "local" ? "0" : "1");
      await expect(menu).toHaveCSS("color", lado === "local" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)");
    };
    /** Al cambiar, en el centro no hay ninguna tarjeta: la última de un lado ya salió y la primera del otro todavía no llegó. */
    const alCambiar = () =>
      page.evaluate(async () => {
        const p = document.querySelector<HTMLElement>(".pase-pasada")!;
        const raiz = document.querySelector<HTMLElement>("[data-pase-lados]")!;
        const desde = p.getBoundingClientRect().top + window.scrollY;
        const largo = p.offsetHeight - window.innerHeight;
        const cambios: { parte: number; enElCentro: number }[] = [];
        let antes = raiz.dataset.paseLados;
        for (let i = 0; i <= 200; i++) {
          window.scrollTo(0, desde + (largo * i) / 200);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          if (i && raiz.dataset.paseLados !== antes) {
            const medio = window.innerWidth / 2;
            cambios.push({
              parte: i / 200,
              enElCentro: [...document.querySelectorAll(".pase-mini")].map((el) => el.getBoundingClientRect()).filter((r) => r.left < medio && r.right > medio).length,
            });
          }
          antes = raiz.dataset.paseLados;
        }
        return cambios;
      });
    await irA(0);
    await seVe("local");
    await irA(1);
    await seVe("trabajo");
    // Subiendo, vuelve.
    await irA(0.1);
    await seVe("local");
    const cambios = await alCambiar();
    expect(cambios).toHaveLength(1);
    expect(cambios[0].enElCentro).toBe(0);
    expect(cambios[0].parte).toBeGreaterThan(0.35);
    expect(cambios[0].parte).toBeLessThan(0.6);
    // Quien eligió «Quiero trabajar» en «cómo funciona» sigue en lo suyo, y después ve el otro.
    await elegirElLado(page, "Quiero trabajar");
    await irA(0);
    await seVe("trabajo");
    await irA(1);
    await seVe("local");
  });
}

test("los dos lados, sin recorrido: con «reducir movimiento» o con el celular acostado, la frase y debajo las tarjetas quietas", async ({ page }) => {
  await sinSesion(page);
  const comprobar = async () => {
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", /si|no/);
    await expect(page.locator(".pase-pasada-fijo")).not.toHaveCSS("position", "sticky");
    // Los dos, uno debajo del otro y cada uno en su color; al final, los botones.
    const y = await page.evaluate(() =>
      ["#como .pase-pasada-frase", "#como .pase-pasada-fila", "#trabajar .pase-pasada-frase", "#trabajar .pase-pasada-fila", ".pase-pasada-boton"].flatMap((s) => {
        const r = document.querySelector(s)!.getBoundingClientRect();
        return [r.top, r.bottom];
      })
    );
    expect([...y].sort((a, b) => a - b)).toEqual(y);
    await expect(page.locator("#como")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.locator("#trabajar")).toHaveCSS("background-color", "rgb(10, 10, 10)");
    for (const lado of ["#como", "#trabajar"]) {
      await expect(page.locator(`${lado} .pase-pasada-frase`)).toHaveCSS("opacity", "1");
      await expect(page.locator(`${lado} .pase-lugar`)).toHaveCount(7);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  };
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  await comprobar();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await comprobar();
});

test("los dos lados, con la letra del navegador muy grande: si el recorrido no entra queda quieto, y los botones se ven enteros", async ({ page }) => {
  await sinSesion(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  for (const [width, height] of [[320, 568], [390, 740], [390, 844], [1366, 560], [1366, 625]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", /si|no/);
    await expect(page.locator(".pase-pasada-boton a")).toHaveCount(2);
    for (const boton of await page.locator(".pase-pasada-boton a").all()) {
      await boton.focus();
      await boton.scrollIntoViewIfNeeded();
      // Entero y sin nada encima: ni recortado por la sección ni tapado por una tarjeta.
      await expect(boton).toBeInViewport({ ratio: 1 });
      await boton.click({ trial: true });
    }
  }
  // Quieta y con la página abajo: achicar la ventana no la hace saltar, y agrandar sólo el alto trae el recorrido sin recargar.
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/");
  const pista = page.locator(".pase-pasada");
  await expect(pista).toHaveAttribute("data-recorrido", "no");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const falta = () => page.evaluate(() => Math.round(document.documentElement.scrollHeight - window.innerHeight - window.scrollY));
  await expect.poll(falta).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 389, height: 740 });
  await page.waitForTimeout(300);
  expect(await falta()).toBeLessThanOrEqual(60);
  await page.setViewportSize({ width: 1366, height: 560 });
  await expect(pista).toHaveAttribute("data-recorrido", "no");
  await page.setViewportSize({ width: 1366, height: 1000 });
  await expect(pista).toHaveAttribute("data-recorrido", "si");
});

test("/#preguntas cae en las preguntas, y recargar más abajo deja la página donde estaba", async ({ page }) => {
  // La sección de las tarjetas toma su lugar desde el HTML: si creciera al cargar, correría todo lo de abajo.
  await sinSesion(page);
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    // Desde una página en blanco, como quien abre el link: recargar justo después de cambiar el ancla puede ganarle al salto.
    await page.goto("about:blank");
    await page.goto("/#preguntas");
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    const arriba = () => page.evaluate(() => Math.round(document.querySelector("#preguntas")!.getBoundingClientRect().top));
    await expect.poll(async () => Math.abs(await arriba())).toBeLessThanOrEqual(2);
    await page.evaluate(() => window.scrollBy(0, 300));
    const antes = await arriba();
    await page.reload();
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    await expect.poll(async () => Math.abs((await arriba()) - antes)).toBeLessThanOrEqual(2);
  }
});

test("/#trabajar abre el lado de quien trabaja, y /#como el del local", async ({ page }) => {
  await sinSesion(page);
  for (const [ancla, lado] of [["#trabajar", "trabajo"], ["#como", "local"]]) {
    await page.goto("about:blank");
    await page.goto(`/${ancla}`);
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    await expect(page.locator("[data-pase-lados]")).toHaveAttribute("data-pase-lados", lado);
    await expect.poll(() => page.locator(".pase-pasada").evaluate((el) => Math.abs(Math.round(el.getBoundingClientRect().top)))).toBeLessThanOrEqual(2);
    await expect(page.locator(ancla).getByRole("heading", { level: 2 })).toBeInViewport();
    await expect(page.locator(`${ancla} .pase-pasada-frase`)).toHaveCSS("opacity", "1");
  }
});

test("las preguntas frecuentes también van como datos estructurados", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const datos = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((els) => els.map((el) => JSON.parse(el.textContent ?? "null")).flat());
  const faq = datos.find((d) => d?.["@type"] === "FAQPage");
  const visibles = await page.locator("#preguntas summary").allTextContents();
  expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(visibles.map((t) => t.trim()));
  const marca = datos.find((d) => d?.["@type"] === "Organization");
  // Las cuentas oficiales van declaradas para los buscadores; son las
  // mismas del pie (`lib/redes.ts`).
  expect(marca.sameAs).toEqual([
    "https://www.instagram.com/oidoapp/",
    "https://www.tiktok.com/@oidoapp",
    "https://x.com/oidoapp",
    "https://www.linkedin.com/company/oidoapp/",
  ]);
  // Se abre sin JavaScript (details/summary).
  await page.getByText("¿Qué pasa si la persona no viene?").click();
  await expect(page.getByText(/elige a otra persona entre quienes se postularon/)).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /oido\.com\.ar\/?$/);
  // Debajo, cómo escribirle a Oído: WhatsApp o mail (Julieta, 2026-12-13);
  // las redes están en el pie.
  const contacto = page.locator("#preguntas .pase-contacto");
  await expect(contacto.getByRole("link", { name: "Escribinos por WhatsApp" })).toHaveAttribute("href", "https://wa.me/5491172995804");
  await expect(contacto.getByRole("link", { name: "hola@oido.com.ar" })).toHaveAttribute("href", "mailto:hola@oido.com.ar");
});

test("se recorre entera sin errores ni scroll horizontal a 390px", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(String(e)));
  await sinSesion(page);
  await page.goto("/");
  await page.waitForTimeout(600);
  await recorrer(page);
  await expect(page.locator("[data-landing] footer")).toBeVisible();
  const { ancho, scroll } = await page.evaluate(() => ({
    ancho: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(ancho);
  expect(errores).toEqual([]);
});

test("la landing no tiene sección de precios ni pide los planes: lo que se sabe va en «¿Cuánto cuesta?»", async ({ page }) => {
  // Decisión de Julieta, 2026-12-12: los planes para comercios se anuncian
  // más adelante. Desde el 2026-12-21 (pedido de Abril) no hay una sección
  // con «Pronto» como precio: queda lo definido, en una pregunta, y la
  // página `/precios` en el menú.
  await sinSesion(page);
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/subscription/plans")) pedidos.push(r.url());
  });
  await page.goto("/");
  await expect(page.locator("#precios")).toHaveCount(0);
  const preguntas = page.locator("#preguntas");
  await preguntas.getByText("¿Cuánto cuesta?").click();
  await expect(preguntas.getByText(/Para quien trabaja, es gratis\. Al local no le cobramos comisión por turno/)).toBeVisible();
  await expect(preguntas.getByText(/Durante la beta no se cobra; después va a haber planes mensuales\./)).toBeVisible();
  // Ningún monto de plan.
  await expect(preguntas).not.toContainText("por mes");
  expect(pedidos).toEqual([]);
});

test("el resultado de Google: título y descripción propios", async ({ page }) => {
  // Pedido de Julieta, 2026-12-11: Google mostraba «oído — Personal
  // gastronómico, ya.» y armaba la descripción con la carta («Inicial$9.900
  // por mes…»), con las palabras pegadas.
  await sinSesion(page);
  await page.goto("/");
  // 2026-12-17 (auditoría de SEO y GEO): la búsqueda de los dos públicos y
  // dónde, y la descripción dentro de los ~155 caracteres que muestra Google.
  await expect(page).toHaveTitle("Oído app: personal gastronómico y trabajo por turno en CABA");
  const descripcion = page.locator('meta[name="description"]');
  await expect(descripcion).toHaveAttribute("content", /^Oído conecta locales gastronómicos de CABA con mozos, bartenders, cocineros y más para cubrir turnos\./);
  expect(((await descripcion.getAttribute("content")) ?? "").length).toBeLessThanOrEqual(160);
  // La tarjeta para compartir dice lo mismo y no pierde la imagen.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Oído app: personal gastronómico y trabajo por turno en CABA");
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /\/og\/oido\.jpg/);
});

test("las preguntas cuentan el arranque en positivo y por toda la Ciudad", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const preguntas = page.locator("#preguntas");
  await expect(preguntas.locator("summary").first()).toHaveText("¿Oído ya está disponible?");
  await preguntas.getByText("¿Oído ya está disponible?").click();
  await expect(preguntas.getByText(/Abrimos barrio por barrio en la Ciudad de Buenos Aires.+te avisamos el día que arranca la tuya\./)).toBeVisible();
  // Julieta, 2026-12-13: sin «todavía no» y sin un barrio primero.
  await expect(preguntas.getByText(/Todavía no|Abrimos primero en Palermo/)).toHaveCount(0);
});

for (const [ancho, alto] of [[390, 844], [1440, 900]] as const) {
  test(`las preguntas van sin título a la vista, en una columna, y la abierta se pinta de gris, a ${ancho}x${alto}`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    const seccion = page.locator("#preguntas");
    await seccion.scrollIntoViewIfNeeded();
    // Julieta, 2026-12-23: «ya se sobreentiende». El título queda para los lectores de pantalla.
    const titulo = await seccion.getByRole("heading", { name: "Preguntas frecuentes" }).boundingBox();
    expect(titulo!.width).toBeLessThanOrEqual(1);
    const filas = seccion.locator("details");
    const cajas = await filas.evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), ancho: Math.round(r.width), arriba: r.top, abajo: r.bottom })),
    );
    // Todas del mismo ancho, centradas y una debajo de la otra.
    expect(new Set(cajas.map((c) => `${c.x}/${c.ancho}`)).size).toBe(1);
    expect(Math.abs(cajas[0].x * 2 + cajas[0].ancho - ancho)).toBeLessThanOrEqual(1);
    for (let i = 1; i < cajas.length; i++) expect(cajas[i].arriba).toBeGreaterThanOrEqual(cajas[i - 1].abajo - 1);
    // El renglón se toca en todo su ancho, también en la punta.
    const sinPintar = "rgba(0, 0, 0, 0)";
    const segunda = filas.nth(1);
    await expect(segunda).toHaveCSS("background-color", sinPintar);
    await segunda.locator("summary").click({ position: { x: cajas[1].ancho - 4, y: 36 } });
    await expect(segunda).toHaveAttribute("open", "");
    await page.mouse.move(1, 1);
    await expect(segunda).not.toHaveCSS("background-color", sinPintar);
    await expect(filas.nth(2)).toHaveCSS("background-color", sinPintar);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

// Hay versiones de Safari que dibujan el `<summary>` como un bloque común aunque se le pida `flex`: el «+» caía abajo de la pregunta (lo vio el diseñador, 2026-12-23).
for (const ruta of ["/", "/como-funciona"]) {
  test(`el «+» de las preguntas queda al costado aunque el navegador no le respete «flex» al renglón, en ${ruta}`, async ({ page }) => {
    await sinSesion(page);
    for (const [width, height] of [[320, 640], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto(ruta);
      await page.addStyleTag({ content: "summary { display: block !important; }" });
      const renglones = await page.locator("details > summary").evaluateAll((els) =>
        els.map((s) => {
          const caja = s.getBoundingClientRect();
          const mas = [...s.querySelectorAll("svg, [aria-hidden]")].pop()!.getBoundingClientRect();
          return { corrido: Math.abs(mas.y + mas.height / 2 - caja.y - caja.height / 2), alBorde: caja.right - mas.right };
        })
      );
      expect(renglones.length).toBeGreaterThan(3);
      for (const r of renglones) {
        expect(r.corrido, `a ${width}: centrado en el renglón`).toBeLessThanOrEqual(3);
        expect(r.alBorde, `a ${width}: contra el borde derecho`).toBeLessThanOrEqual(26);
      }
    }
  });
}

test("las preguntas con el teclado: el borde de la elegida lleva la misma curva que el gris", async ({ page }) => {
  await sinSesion(page);
  for (const [width, height, curva] of [[390, 844, "16px"], [1280, 800, "24px"]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const filas = page.locator("#preguntas details");
    await filas.first().locator("summary").focus();
    await page.keyboard.press("Tab");
    const elegida = filas.nth(1).locator("summary");
    await expect(elegida).toBeFocused();
    await expect(elegida).toHaveCSS("outline-style", "solid");
    await expect(elegida).toHaveCSS("border-radius", curva);
    await expect(filas.nth(1)).toHaveCSS("border-radius", curva);
  }
});

test("con la letra del navegador muy grande, el botón del menú se ve entero y abre, y los pasos para instalar no se salen del gris", async ({ page }) => {
  await sinSesion(page);
  const cdp = await page.context().newCDPSession(page);
  for (const [width, letra] of [[320, 24], [320, 32], [360, 24], [390, 32]]) {
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: 13 } });
    await page.setViewportSize({ width, height: 740 });
    const donde = `${width} con la letra a ${letra}`;
    // Arriba de todo va con «Ingresar»; más abajo, con «Crear cuenta», que es más largo.
    for (const lugar of ["/", "/#preguntas"]) {
      await page.goto("about:blank");
      await page.goto(lugar);
      await pasarApertura(page);
      const boton = page.getByRole("button", { name: "Abrir menú" });
      await expect(boton).toBeVisible();
      const caja = (await boton.boundingBox())!;
      expect(caja.width, `${donde}, ${lugar}`).toBeGreaterThanOrEqual(44);
      expect(caja.x + caja.width, `${donde}, ${lugar}`).toBeLessThanOrEqual(width);
      await boton.click();
      // Lo que se guardó arriba está adentro del menú.
      const menu = page.locator("#pase-menu");
      await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
      await expect(menu.getByRole("link", { name: "Ingresar" }).or(menu.getByRole("link", { name: "Iniciar sesión" }))).toBeVisible();
      await page.keyboard.press("Escape");
    }
    const instalar = page.locator("#instalar");
    await instalar.evaluate((e: HTMLDetailsElement) => { e.open = true; });
    const seSale = await instalar.evaluate((e) => {
      const borde = e.getBoundingClientRect().right;
      return Math.max(...[...e.querySelectorAll("dl > div, dd, dd strong")].map((x) => x.getBoundingClientRect().right - borde));
    });
    expect(seSale, donde).toBeLessThanOrEqual(0);
  }
});

test("el pie tiene «Compartir»: abre el menú del teléfono con el link, o WhatsApp si no hay", async ({ page }) => {
  // Con menú de compartir (celular): recibe el texto y el link por separado.
  await page.addInitScript(() => {
    const w = window as unknown as { __compartido?: unknown };
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (datos: unknown) => {
        w.__compartido = datos;
        return Promise.resolve();
      },
    });
  });
  await sinSesion(page);
  await page.goto("/");
  // Recién cargada, el botón todavía no responde: 1 de cada 8 toques se perdía.
  await pasarApertura(page);
  const compartir = page.locator("[data-landing] footer").getByRole("button", { name: "Compartir Oído" });
  await expect(compartir).toHaveText("Compartir");
  await compartir.click();
  const datos = await page.evaluate(() => (window as unknown as { __compartido?: { url: string; text: string } }).__compartido);
  // Con código: las cuentas que lleguen por acá quedan con origen «compartir».
  expect(datos?.url).toBe("https://www.oido.com.ar/?ref=compartir");
  expect(datos?.text).toContain("Oído");
  expect(datos?.text).not.toContain("http");
  // Sin menú de compartir (compu): abre WhatsApp con el texto y el link.
  await page.evaluate(() => {
    delete (navigator as unknown as { share?: unknown }).share;
    const w = window as unknown as { __abierto?: string };
    window.open = (url) => {
      w.__abierto = String(url);
      return null;
    };
  });
  // Que de verdad no quede el menú: si no, este tramo probaría el de arriba.
  expect(await page.evaluate(() => "share" in navigator)).toBe(false);
  await compartir.click();
  const abierto = await page.evaluate(() => (window as unknown as { __abierto?: string }).__abierto);
  expect(abierto).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(abierto ?? "")).toMatch(/ https:\/\/www\.oido\.com\.ar\/\?ref=compartir$/);
});

test("el pie tiene las cuatro redes de Oído, con nombre para el lector y 44 px para el dedo", async ({ page }) => {
  // Julieta, 2026-12-13: íconos chicos de un solo color debajo del ©. Son
  // las mismas direcciones que los datos estructurados (`lib/redes.ts`).
  await sinSesion(page);
  await page.goto("/");
  const redes = page.getByRole("list", { name: "Oído en redes" });
  await redes.scrollIntoViewIfNeeded();
  const links = redes.getByRole("link");
  await expect(links).toHaveCount(4);
  const esperadas = [
    ["Oído en Instagram", "https://www.instagram.com/oidoapp/"],
    ["Oído en TikTok", "https://www.tiktok.com/@oidoapp"],
    ["Oído en X", "https://x.com/oidoapp"],
    ["Oído en LinkedIn", "https://www.linkedin.com/company/oidoapp/"],
  ];
  for (const [i, [nombre, url]] of esperadas.entries()) {
    const link = links.nth(i);
    await expect(link).toHaveAccessibleName(nombre);
    await expect(link).toHaveAttribute("href", url);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    const caja = await link.boundingBox();
    expect(caja!.width).toBeGreaterThanOrEqual(44);
    expect(caja!.height).toBeGreaterThanOrEqual(44);
  }
});

test("con el tema oscuro elegido, la landing mantiene su paleta propia", async ({ page }) => {
  await setTheme(page, "dark");
  await sinSesion(page);
  await page.goto("/");
  // La app sí se oscurece (data-theme="dark" en <html>); la landing fija la
  // suya: negro en el inicio, blanco en «cómo funciona» y en los dos lados, que arrancan por el local (Julieta,
  // 2026-12-23), y el papel en las preguntas (ADR-0037).
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(page.locator(".pase-mapa-fondo")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("[data-pase-lados]")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("#preguntas")).toHaveCSS("background-color", "rgb(240, 237, 237)");
  // Las piezas que comparte con la app (los pasos para instalar) se leen
  // sobre la sección clara: su texto no pasa a claro con el tema.
  await page.locator("#instalar summary").click();
  const rotulo = await page.locator("#instalar dt").first().evaluate((el) => getComputedStyle(el).color);
  const [r, g, b] = rotulo.match(/\d+/g)!.map(Number);
  expect(Math.max(r, g, b)).toBeLessThan(110);
});

test("landing «Pase»: negra, con el título en tiza, el isotipo arriba y en el pie y la barra del celular en negro", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator("[data-landing]")).toHaveAttribute("data-palette", "pase");
  // Al entrar hay un solo logotipo: el grande del inicio. El de la barra aparece cuando ese ya no se ve.
  await expect(page.locator("[data-pase-logo]").first().getByRole("img", { name: "Oído" })).toBeVisible();
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeHidden();
  await page.locator("#preguntas").scrollIntoViewIfNeeded();
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeVisible();
  // Al final pasa lo mismo: con el logotipo blanco del pie a la vista, la barra guarda el suyo.
  await page.locator("[data-landing] footer [data-pase-logo]").scrollIntoViewIfNeeded();
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeHidden();
  await expect(page.locator("[data-landing] footer").getByRole("img", { name: "Oído" })).toHaveCount(1);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0a0a0a");
  const letra = await page.getByRole("heading", { level: 1 }).evaluate((el) => getComputedStyle(el).fontFamily);
  expect(letra).toMatch(/Covered.By.Your.Grace/i);
  // El título dice la lista de puestos una vez; la palabra que cambia es
  // sólo para la vista.
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Encontrá tu mozo, bartender, bachero, barista o cocinero");
  // El texto del título (lo que lee un buscador) no repite la palabra que rota.
  expect((await page.getByRole("heading", { level: 1 }).textContent())?.replace(/\s+/g, " ").trim()).toBe("Encontrá tu mozo, bartender, bachero, barista o cocinero");
  // El fondo del inicio: una foto por oficio, decorativas; se ve una sola, la del puesto del título. La del riel ya no está.
  await expect(page.locator('[data-landing] img[src^="/landing/pase/riel-"]')).toHaveCount(0);
  const fondo = page.locator("[data-landing] [data-pase-fondo]");
  await expect(fondo.locator("img")).toHaveCount(6);
  // En el celular van las verticales.
  expect(await fondo.locator("img").evaluateAll((fotos) => fotos.map((f) => new URL((f as HTMLImageElement).currentSrc).pathname))).toEqual(
    ["mozo", "bartender", "bachero", "barista", "cocinero", "moza"].map((o) => `/landing/pase/oficios/${o}-alta.webp`)
  );
  expect(await fondo.locator("img").evaluateAll((fotos) => fotos.every((f) => f.getAttribute("alt") === ""))).toBe(true);
  await expect(fondo).toHaveAttribute("data-oficio", "mozo");
  await expect(fondo.locator('img[data-foto="mozo"]')).toHaveCSS("opacity", "1");
  await expect(fondo.locator('img[data-foto="bartender"]')).toHaveCSS("opacity", "0");
  // Cuando el título pasa a «bartender», la foto lo acompaña.
  await expect(fondo).toHaveAttribute("data-oficio", "bartender", { timeout: 25000 });
  await expect(fondo.locator('img[data-foto="bartender"]')).toHaveCSS("opacity", "1");
  await expect(fondo.locator('img[data-foto="mozo"]')).toHaveCSS("opacity", "0");
  // El cierre tapa el fondo: es negro, con sus propias tarjetas.
  await expect(page.locator("#cierre")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  // La azul «tinta» no se descarga: ni su encabezado ni su rueda de fotos.
  await expect(page.locator(".landing-hero, .landing-isotipo-cab")).toHaveCount(0);
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36";

test.describe("instalar en iPhone", () => {
  test.use({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 }, hasTouch: true });

  test("un renglón por celular, primero iPhone: Safari, Compartir y Agregar a inicio", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    const instalar = page.locator("#instalar");
    await instalar.locator("summary").click();
    await expect(instalar.locator("dt")).toHaveText(["iPhone", "Android"]);
    await expect(instalar.locator("dd").first()).toContainText("En Safari, tocá Compartir y elegí Agregar a inicio.");
    await expect(instalar.locator("dd").nth(1)).toContainText("En Chrome, tocá y elegí Instalar app.");
    await expect(instalar).toContainText("¡Listo! Ya tenés Oído en tu celular.");
    // Corto: sin el párrafo de arriba (2026-12-13).
    await expect(instalar).not.toContainText("sin pasar por ninguna tienda");
  });
});

test.describe("instalar en Android", () => {
  test.use({ userAgent: ANDROID_UA, viewport: { width: 390, height: 844 }, hasTouch: true });

  test("con el aviso del navegador, el botón instala directo", async ({ page }) => {
    await sinSesion(page);
    // El navegador avisa que se puede instalar (lo simulamos antes de cargar).
    await page.addInitScript(() => {
      window.addEventListener("load", () => {
        const e = new Event("beforeinstallprompt") as Event & Record<string, unknown>;
        e.prompt = async () => {
          (window as unknown as { __prompted: boolean }).__prompted = true;
        };
        e.userChoice = Promise.resolve({ outcome: "accepted" });
        window.dispatchEvent(e);
      });
    });
    await page.goto("/");
    const instalar = page.locator("#instalar");
    await instalar.locator("summary").click();
    await instalar.getByRole("button", { name: "Instalar Oído" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true);
    // Instalada, la pregunta lo dice en vez de mostrar pasos.
    await expect(instalar).toContainText("Ya tenés Oído instalada");
  });
});

test("abierta desde el ícono instalado y sin sesión, muestra la landing con «Ingresar» y los dos caminos al alta", async ({ page }) => {
  await sinSesion(page);
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (q: string) =>
      q === "(display-mode: standalone)" ? ({ ...original(q), matches: true } as MediaQueryList) : original(q);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontrá tu");
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("header").getByRole("link", { name: "Ingresar" })).toBeVisible();
  // Crear la cuenta: los dos botones del inicio.
  await expect(page.locator("#hero-ctas").getByRole("link")).toHaveText(["Necesito personal", "Quiero trabajar"]);
});

test.describe("con reducir movimiento", () => {
  test.use({ reducedMotion: "reduce" });

  test("a quien se elige antes de que el mapa llegue a la mitad de la pantalla, no lo borra seguir bajando", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await sinSesion(page);
    await page.goto("/");
    // Con la página ya arrancada: antes, el toque se pierde.
    await pasarApertura(page);
    const mapa = page.locator(".pase-mapa");
    const poner = (parte: number) =>
      mapa.evaluate((el, parte) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - window.innerHeight * parte, behavior: "instant" }), parte);
    await poner(0.6);
    const diego = page.getByRole("button", { name: /^Elegir a Diego/ });
    await diego.click();
    await expect(diego).toHaveAttribute("aria-pressed", "true");
    await poner(0);
    await expect(minutos(page)).toHaveText("2");
    await expect(diego).toHaveAttribute("aria-pressed", "true");
    await expect(mapa.locator("[aria-live]")).toHaveText("Diego dijo ¡Oído! y viene para tu bar.");
  });

  test("todo está a la vista desde el principio, sin nada fijado al scroll", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    // Sin telón de apertura.
    await expect(page.locator(".pase-apertura")).toBeHidden();
    // La comanda ya impresa, con su sello: al lado del título, desde una tablet.
    const antes = page.viewportSize()!;
    await page.setViewportSize({ width: 1280, height: 800 });
    const figura = page.locator("#inicio figure");
    await expect(figura.locator(".pase-sello")).toHaveCSS("opacity", "1");
    await expect(figura.locator(".pase-comanda-tope")).toHaveText("Comanda · Tu bar");
    await page.setViewportSize(antes);
    // El problema, armado entero de entrada.
    await expect(page.locator(".pase-mosaico-escena")).toHaveCSS("position", "relative");
    await expect(page.locator(".pase-mosaico-dicho p")).toHaveCSS("opacity", "1");
    await expect(page.locator("#problema-titulo")).toHaveCSS("opacity", "1");
    await expect(page.locator(".pase-mosaico-gente").getByRole("button").first()).toHaveCSS("opacity", "1");
    // Cómo funciona: debajo, con Lucía a mitad de camino y sin que nada avance solo.
    await page.locator(".pase-mapa").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
    const lucia = page.getByRole("button", { name: /^Elegir a Lucía/ });
    await expect(minutos(page)).toHaveText("3");
    const ahi = await lucia.boundingBox();
    await page.waitForTimeout(1_500);
    await expect(minutos(page)).toHaveText("3");
    expect(await lucia.boundingBox()).toEqual(ahi);
    await selector(page, "Quiero trabajar").click();
    await expect(page.locator(".pase-mapa")).toHaveAttribute("data-lado", "trabajo");
    await expect(minutos(page)).toHaveText("3");
    // Desde el mosaico se elige a una persona, no a un turno: vuelve al lado del local con ella.
    await page.locator(".pase-mosaico-gente").getByRole("button", { name: /^Julián/ }).click();
    await expect(page.locator(".pase-mapa")).toHaveAttribute("data-lado", "local");
    await expect(page.getByRole("button", { name: /^Elegir a Julián/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".pase-mapa [aria-live]")).toHaveText("Julián dijo ¡Oído! y viene para tu bar.");
    // Los dos lados: la frase y, debajo, las tarjetas quietas en grilla. Nada pasa ni queda fijo.
    const lados = page.locator("[data-pase-lados]");
    await lados.locator("#como h2").scrollIntoViewIfNeeded();
    await expect(lados.locator(".pase-pasada-fijo")).toHaveCSS("position", "static");
    for (const cuerpo of await lados.locator(".pase-cuerpo").all()) await expect(cuerpo).toHaveCSS("transform", "none");
    await expect(lados.locator(".pase-lugar")).toHaveCount(14);
    await expect(lados.locator(".pase-lugar").first()).toBeVisible();
    // Sin reloj ni minutos: en la landing se leen como una promesa.
    await expect(lados).not.toContainText(/\d min|\d{2}:\d{2}/);
    // La palabra del título no cambia.
    await page.waitForTimeout(600);
    await expect(page.locator("#inicio h1")).toContainText("mozo");
    // Ningún bloque queda esperando su entrada.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
    // Ninguna sección queda fijada (el único `sticky` es el encabezado).
    const sticky = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll("[data-landing] :is(section, [data-pase-lados]) *")).filter(
          (el) => getComputedStyle(el).position === "sticky"
        ).length
    );
    expect(sticky).toBe(0);
  });
});

test("la historia de un turno sigue en /historia, fuera de los buscadores", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(String(e)));
  await sinSesion(page);
  await page.goto("/historia");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Personal gastronómico,\s*ya\./);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.waitForTimeout(600);
  await recorrer(page);
  await expect(page.getByText("¡Oído!").first()).toBeAttached();
  expect(errores).toEqual([]);
});

test("a 320 px, las frases y los botones de los dos lados entran en la pantalla", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await sinSesion(page);
  await page.goto("/");
  await page.locator("[data-pase-lados]").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  for (const pieza of [page.locator("#como h2"), page.locator("#trabajar h2"), ...(await page.locator(".pase-pasada-boton a").all())]) {
    const caja = (await pieza.boundingBox())!;
    expect(caja.x).toBeGreaterThanOrEqual(0);
    expect(caja.x + caja.width).toBeLessThanOrEqual(320);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("la apertura se ve una vez por visita y termina siendo la portada", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const telon = page.locator(".pase-apertura");
  await expect(telon).toHaveAttribute("data-estado", "abriendo");
  await expect(telon.locator("img")).toHaveCount(4);
  await expect(telon).toHaveCount(0, { timeout: 6_000 });
  // La foto que creció es el fondo del inicio, sin recorte ni corrimiento.
  const fondo = page.locator("[data-pase-fondo]");
  await expect(fondo).toHaveCSS("clip-path", "none");
  await expect(fondo).toHaveCSS("transform", "none");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Al recargar no vuelve a taparse.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-sin-apertura", "");
  await expect(telon).toBeHidden();
});

test("un link a una sección no pasa por la apertura", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/#trabajar");
  await expect(page.locator("html")).toHaveAttribute("data-sin-apertura", "");
  await expect(page.locator(".pase-apertura")).toBeHidden();
});

test("la apertura no hace esperar: con el teclado termina ahí", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator(".pase-apertura")).toHaveAttribute("data-estado", "abriendo");
  await page.keyboard.press("Tab");
  // Entera dura 2,1 s: si no se cortara, seguiría ahí.
  await expect(page.locator(".pase-apertura")).toHaveCount(0, { timeout: 700 });
  await expect(page.locator("html")).not.toHaveAttribute("data-pase-abriendo", "");
  await expect(page.locator("[data-pase-fondo]")).toHaveCSS("clip-path", "none");
  // Y el texto ya está: no entra con sus esperas de siempre.
  await expect(page.locator(".pase-entra:has(#hero-ctas)")).toHaveCSS("opacity", "1", { timeout: 600 });
});

test.describe("la apertura, con el dedo", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  for (const estado of ["telon", "abriendo"]) {
    test(`un toque en «${estado}» la saca y no aprieta el botón que está tapado`, async ({ page }) => {
      await sinSesion(page);
      if (estado === "telon") await page.route("**/landing/pase/apertura/*.webp", () => {});
      await page.addInitScript(() => {
        // Si la apertura frena el toque (en `window`), acá no llega.
        document.addEventListener("click", (e) => {
          if ((e.target as Element).closest("a, button")) document.documentElement.dataset.apretado = "";
        }, true);
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const telon = page.locator(".pase-apertura");
      await expect(telon).toHaveAttribute("data-estado", estado);
      await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", /si|no/);
      const boton = (await page.locator("#hero-ctas a").first().boundingBox())!;
      const punto = { x: boton.x + boton.width / 2, y: boton.y + boton.height / 2 };
      // Un dedo de verdad queda apoyado un momento: el clic llega cuando ya se cortó.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punto] });
      await page.waitForTimeout(150);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      // El texto entra ya, sin esperar su turno: si no, el toque siguiente aprieta un botón que no se ve.
      await expect(page.locator(".pase-entra:has(#hero-ctas)")).toHaveCSS("opacity", "1", { timeout: 350 });
      await expect(telon).toHaveCount(0, { timeout: 1_000 });
      await page.waitForTimeout(350);
      await expect(page.locator("html")).not.toHaveAttribute("data-apretado", "");
      await expect(page).toHaveURL(/\/$/);
      // El siguiente toque ya anda.
      await page.locator("#hero-ctas a").first().tap();
      await expect(page).toHaveURL(/\/register/);
    });
  }

  test("quien toca durante la apertura ve armarse a «mozo» con el título, no un rato después", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    await expect(page.locator(".pase-apertura")).toHaveAttribute("data-estado", "abriendo");
    // Que termine el armado que tapa la apertura (0,7 s): si no, se empalma con el que se tiene que ver. Ella dura 2,1 s.
    await page.waitForTimeout(900);
    // Cuadros, con el título a la vista: cuántos se mezcló y cuántos estuvo «mozo» quieto antes de volver a mezclarse.
    const mozo = page.evaluate(
      () =>
        new Promise<{ mezclado: number; quietoAntes: number }>((resolver) => {
          const titulo = document.querySelector("h1")!;
          const letras = titulo.querySelector(".pase-mezcla")!;
          let desde = 0;
          let quieto = 0;
          let mezclado = 0;
          let quietoAntes = 0;
          const mirar = (ahora: number) => {
            if (Number(getComputedStyle(titulo).opacity) > 0.5) {
              desde ||= ahora;
              if (letras.getAttribute("data-texto") === "mozo") quieto += 1;
              else {
                mezclado += 1;
                quietoAntes = Math.max(quietoAntes, quieto);
                quieto = 0;
              }
              if (ahora - desde > 1_500) return resolver({ mezclado, quietoAntes });
            }
            requestAnimationFrame(mirar);
          };
          requestAnimationFrame(mirar);
        })
    );
    await page.touchscreen.tap(195, 500);
    const { mezclado, quietoAntes } = await mozo;
    expect(mezclado).toBeGreaterThan(3);
    // No es cero: una letra al azar puede acertar y formar «mozo» por un cuadro.
    expect(quietoAntes).toBeLessThan(4);
  });
});

test.describe("sin JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("el telón de la apertura se va solo y la página se lee entera", async ({ page }) => {
    await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
    await page.goto("/");
    await expect(page.locator(".pase-apertura")).toBeHidden({ timeout: 8_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontrá tu");
    await expect(page.locator("#hero-ctas").getByRole("link")).toHaveCount(2);
    // Los dos lados van uno debajo del otro, los dos a la vista y con sus tarjetas.
    for (const lado of ["#como", "#trabajar"]) {
      await expect(page.locator(`${lado} h2`)).toBeVisible();
      await expect(page.locator(`${lado} .pase-pasada-frase`)).toHaveCSS("opacity", "1");
      await expect(page.locator(`${lado} .pase-lugar`)).toHaveCount(7);
      await expect(page.locator(`${lado} .pase-lugar`).last()).toBeVisible();
    }
    // Cómo funciona: los tres pasos de cada lado, escritos, y sin el interruptor, que no haría nada.
    await expect(page.locator("[data-pase-selector]")).toBeHidden();
    await expect(page.locator(".pase-mapa-pasos")).toHaveCount(2);
    for (const texto of await page.locator(".pase-mapa-pasos li p").all()) {
      await expect(texto).toBeVisible();
      expect((await texto.boundingBox())!.height).toBeGreaterThan(16);
    }
    await expect(page.locator(".pase-mapa-pasos li p")).toHaveCount(6);
    // El problema se lee entero, sin esperar.
    await expect(page.locator(".pase-mosaico-escena")).toHaveCSS("position", "relative");
    await expect(page.locator(".pase-mosaico-dicho p")).toContainText("Perdón, hoy no llego");
    await expect(page.locator(".pase-mosaico-dicho p")).toHaveCSS("opacity", "1");
    await expect(page.locator("#problema-titulo")).toHaveCSS("opacity", "1");
    await expect(page.locator(".pase-mosaico-gente").getByRole("button").first()).toHaveCSS("opacity", "1");
    await expect(page.locator("#trabajar li")).toHaveCount(7);
    // Las preguntas se abren igual (details/summary) y nada espera su entrada.
    await expect(page.locator("#preguntas summary")).toHaveCount(5);
    await page.getByText("¿Cuánto cuesta?").click();
    await expect(page.getByText(/el turno se lo paga directo a quien trabajó/)).toBeVisible();
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
  });
});

test("con una sesión guardada, mientras se verifica no se ve la landing de visitante", async ({ page }) => {
  // Hasta el 2026-12-13 la pantalla de bienvenida tapaba esta espera; sin
  // ella, quien ya tiene cuenta veía «Ingresar» hasta que contestaba el
  // servidor (con Render dormido, varios segundos).
  await blockExternalHosts(page);
  await injectSession(page);
  let soltar!: () => void;
  const contesta = new Promise<void>((r) => (soltar = r));
  await page.route("**/api/v1/auth/me", async (route) => {
    await contesta;
    await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
  });
  await page.route("**/api/v1/auth/refresh", async (route) => {
    await contesta;
    await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
  });
  await page.goto("/");
  await expect(page.getByText("Abriendo tu cuenta…")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ingresar" })).toHaveCount(0);
  soltar();
});
