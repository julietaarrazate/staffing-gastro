import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, setTheme, skipSplash } from "./mocks";

/**
 * La landing (components/landing/, "cielo" desde el 2026-10-18). Lo que se
 * fija acá es lo que tiene que valer siempre: qué es y para quién arriba de
 * todo, que los botones lleven al alta correcta, que los títulos no terminen
 * en punto, que la comanda lea un pedido escrito como se habla, que la
 * carta de precios no muestre montos, que las preguntas frecuentes
 * vayan también en datos estructurados, que no haya scroll horizontal a
 * 390px y que con "reducir movimiento" esté todo a la vista.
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
  const inicio = page.locator(".landing-hero");
  await expect(inicio.getByText("Personal gastronómico por turno en Buenos Aires.")).toBeVisible();
  await expect(inicio.locator(".landing-bajada")).toHaveCount(1);
  // Sin el aviso de la apertura ni el rótulo «Así se ve en la app» (Julieta,
  // 2026-12-13: redundantes, «muy IA»); la apertura queda en las preguntas.
  const landing = page.locator("[data-landing]");
  await expect(landing.getByText(/Abrimos primero en Palermo\./)).toHaveCount(0);
  await expect(landing.getByText(/Así se ve en la app/i)).toHaveCount(0);
  // Nada promete tiempos (decisión del 2026-11-18).
  await expect(page.locator("[data-landing]").getByText(/\bminutos?\b|\bmin\b/i)).toHaveCount(0);
  await expect(page.getByText(/Conseguí un reemplazo en minutos/)).toHaveCount(0);
  await expect(page.getByText(/Publicar tu primer turno es gratis/)).toHaveCount(0);
  // El Navbar de la app no se muestra en "/" sin sesión: la landing trae el
  // suyo, con "Ingresar" y "Crear cuenta" siempre a la vista.
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "Ingresar" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
});

test("ningún título termina en punto", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const titulos = await page
    .locator("[data-landing] :is(h1, h2, h3)")
    .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
  expect(titulos.length).toBeGreaterThan(6);
  expect(titulos.filter((t) => t.endsWith("."))).toEqual([]);
  // Las tarjetas de ejemplo no suman títulos ni links a perfiles inventados.
  await expect(page.locator('[data-landing] a[href^="/workers/"], [data-landing] a[href^="/companies/"]')).toHaveCount(0);
});

test("el encabezado lleva a la sección de quien trabaja y muestra el botón al pasar el hero", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const pedir = page.locator("header").getByRole("link", { name: "Necesito personal" });
  await expect(pedir).toHaveCount(0); // escondido: fuera del árbol accesible
  await page.locator("header").getByRole("link", { name: "Para trabajar" }).click();
  await expect(page).toHaveURL(/#trabajar$/);
  await expect(page.getByRole("heading", { level: 2, name: /Turnos cerca tuyo/ })).toBeInViewport();
  await expect(page.locator("header").getByRole("link", { name: "Necesito personal" })).toHaveAttribute(
    "href",
    "/register?rol=comercio"
  );
  await expect(page.locator("#trabajar").getByRole("link", { name: "Crear mi perfil gratis" })).toHaveAttribute(
    "href",
    "/register?rol=trabajador"
  );
});

test("la comanda lee el pedido escrito como se habla", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const comanda = page.locator("#como");
  await comanda.scrollIntoViewIfNeeded();
  const campo = comanda.getByLabel("Tu pedido");
  await campo.click();
  await campo.fill("dos bartenders el sábado de 20 a 3, 80 mil");
  await comanda.getByRole("button", { name: "Pedir" }).click();
  await expect(comanda.locator("dd")).toHaveText(["2 × Bartender", "Sábado · 20:00 – 03:00", "$80.000"]);
  // Sin puesto no imprime: pide que lo diga.
  await campo.fill("hola, necesito alguien");
  await campo.press("Enter");
  await expect(comanda.getByRole("status")).toContainText("Decí qué puesto necesitás");
  await expect(comanda.locator("dd").first()).toHaveText("2 × Bartender");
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
  await page.getByText("¿Qué pasa si no viene?").click();
  await expect(page.getByText(/elegís a otra persona de las que se postularon/)).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /oido\.com\.ar\/?$/);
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

test("la carta no muestra montos: planes que se anuncian pronto y el botón al alta de comercio", async ({ page }) => {
  // Decisión de Julieta, 2026-12-12: los planes para comercios se anuncian
  // más adelante. Queda lo definido: sin comisión por turno y gratis para
  // quien trabaja. Los planes ya no se piden a la API desde la landing.
  await sinSesion(page);
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/subscription/plans")) pedidos.push(r.url());
  });
  await page.goto("/#precios");
  const precios = page.locator("#precios");
  await expect(precios.getByRole("heading", { level: 2 })).toHaveText("Sin comisión por turno");
  await expect(precios).toContainText("Comisión por turno");
  await expect(precios).toContainText("Gratis");
  await expect(precios).toContainText("Planes para el local");
  await expect(precios.locator(".landing-pizarra")).toContainText("se anuncian pronto");
  await expect(precios.locator(".landing-pizarra")).toContainText("comisión por turno: $0");
  // Ningún monto de plan, ni platos para elegir.
  await expect(precios).not.toContainText(/\$\s?\d{1,3}\.\d{3}/);
  await expect(precios).not.toContainText("por mes");
  await expect(precios.getByRole("button")).toHaveCount(0);
  // Un solo camino: el alta de comercio, sin plan.
  const alta = precios.getByRole("link");
  await expect(alta).toHaveCount(1);
  await expect(alta).toHaveAccessibleName("Crear la cuenta de mi local");
  await expect(alta).toHaveAttribute("href", "/register?rol=comercio");
  await expect(precios).toContainText("Te avisamos cuando abran los planes.");
  // El óvalo a mano marca el renglón de los planes, y sólo ése.
  await expect(precios.locator(".landing-plato[data-destacado]")).toHaveCount(1);
  await expect(precios.locator(".landing-plato[data-destacado]")).toContainText("Planes para el local");
  expect(pedidos).toEqual([]);
});

test("el resultado de Google: título y descripción propios, y la carta fuera del recorte", async ({ page }) => {
  // Pedido de Julieta, 2026-12-11: Google mostraba «oído — Personal
  // gastronómico, ya.» y armaba la descripción con la carta («Inicial$9.900
  // por mes…»), con las palabras pegadas.
  await sinSesion(page);
  await page.goto("/");
  await expect(page).toHaveTitle("Oído: pedí un mozo, bartender o cocinero online");
  const descripcion = page.locator('meta[name="description"]');
  await expect(descripcion).toHaveAttribute("content", /^Oído es una plataforma argentina que conecta locales gastronómicos con mozos, bartenders, cocineros, bacheros y baristas\./);
  // La tarjeta para compartir dice lo mismo y no pierde la imagen.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Oído: pedí un mozo, bartender o cocinero online");
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /\/og\/oido\.jpg/);
  // Google no usa la sección de precios para el recorte, pero la sigue viendo.
  const precios = page.locator("#precios");
  await expect(precios).toHaveAttribute("data-nosnippet", "");
  // Como texto, nombre, precio y detalle van separados.
  const platos = await precios.locator(".landing-plato").allTextContents();
  expect(platos[0]).toMatch(/^Comisión por turno: \$0\. A quien/);
  expect(platos[2]).toMatch(/^Planes para el local: Pronto\. Creá/);
});

/** Las cajas de cada plato de la carta. El nombre se mide por su texto. */
function medirPlatos(platos: Element[]) {
  const caja = (r: DOMRect) => ({
    izq: Math.round(r.left),
    der: Math.round(r.right),
    arriba: Math.round(r.top),
    abajo: Math.round(r.bottom),
    alto: Math.round(r.height),
  });
  return platos.map((plato) => {
    const texto = document.createRange();
    texto.selectNodeContents(plato.querySelector(".landing-plato-nombre")!.firstChild!);
    return {
      plato: caja(plato.getBoundingClientRect()),
      nombre: caja(texto.getBoundingClientRect()),
      precio: caja(plato.querySelector(".landing-plato-precio")!.getBoundingClientRect()),
      detalle: caja(plato.querySelector(".landing-plato-detalle")!.getBoundingClientRect()),
    };
  });
}

// En ningún ancho el nombre en brocha pisa lo que cuesta, nada se sale del
// plato y el detalle va debajo (crítica de la landing, 2026-12-12).
for (const ancho of [320, 360, 380, 381, 390, 430, 599, 600, 768, 1024, 1440]) {
  test(`a ${ancho} px los platos de la carta no se pisan`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await sinSesion(page);
    await page.goto("/#precios");
    const cajas = await page.locator("#precios .landing-plato").evaluateAll(medirPlatos);
    expect(cajas.length).toBe(3);
    for (const { plato, nombre, precio, detalle } of cajas) {
      expect(nombre.alto).toBeGreaterThan(0);
      expect(nombre.izq).toBeGreaterThanOrEqual(plato.izq);
      expect(nombre.der).toBeLessThanOrEqual(plato.der);
      expect(precio.der).toBeLessThanOrEqual(plato.der + 1);
      expect(nombre.der <= precio.izq || precio.arriba >= nombre.abajo - 1).toBe(true);
      expect(detalle.arriba).toBeGreaterThanOrEqual(precio.abajo - 2);
    }
  });
}

for (const [ancho, alto] of [
  [390, 844],
  [1440, 900],
] as const) {
  test(`a ${ancho} px: botones de 44 px, ningún texto de menos de 12 px y «Para trabajar» con tres caras y tres turnos`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await sinSesion(page);
    await page.goto("/");
    await page.waitForTimeout(400);
    await recorrer(page);
    const medidas = await page.evaluate(() => {
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      };
      const altos = [...document.querySelectorAll("header nav a, [data-landing] footer nav a, [data-landing] footer nav button")]
        .filter(visible)
        .map((el) => ({ texto: el.textContent!.trim(), alto: Math.round(el.getBoundingClientRect().height) }));
      const chicos: string[] = [];
      const nodos = document.createTreeWalker(document.querySelector("[data-landing]")!, NodeFilter.SHOW_TEXT);
      while (nodos.nextNode()) {
        const el = nodos.currentNode.parentElement!;
        if (!nodos.currentNode.textContent!.trim() || el.closest(".sr-only") || !visible(el)) continue;
        const px = parseFloat(getComputedStyle(el).fontSize);
        if (px < 12) chicos.push(`${px}px «${nodos.currentNode.textContent!.trim().slice(0, 30)}»`);
      }
      return { altos, chicos };
    });
    expect(medidas.altos.length).toBeGreaterThanOrEqual(5);
    for (const a of medidas.altos) expect(a.alto, a.texto).toBeGreaterThanOrEqual(44);
    expect(medidas.chicos).toEqual([]);
    // «Para trabajar» (2026-12-13): tres caras en abanico y tres turnos con
    // el pago a la vista, en un local de ejemplo (no «Tu bar»).
    const trabajar = page.locator("#trabajar");
    await expect(trabajar.locator(".landing-cara")).toHaveCount(3);
    await expect(trabajar.locator(".landing-turnos li")).toHaveCount(3);
    await expect(trabajar.locator(".landing-turno-pago")).toHaveText(["$70.000", "$62.000", "$65.000"]);
    await expect(trabajar).toContainText("Bar La Vasca · Hoy, de 21 a 2 h");
    await expect(trabajar).not.toContainText("Tu bar");
    // La pizarra ya no lleva la cuenta de turnos en palitos.
    await expect(page.locator("#precios .landing-pizarra svg")).toHaveCount(0);
  });
}

test("las preguntas cuentan el arranque en positivo y por toda la Ciudad", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const preguntas = page.locator("#preguntas");
  await expect(preguntas.locator("summary").first()).toHaveText("¿Ya funciona?");
  await preguntas.getByText("¿Ya funciona?").click();
  await expect(preguntas.getByText("Ya podés crear tu cuenta y dejar tu perfil listo. Te avisamos el día del arranque.")).toBeVisible();
  await preguntas.getByText("¿En qué barrios va a estar?").click();
  await expect(preguntas.getByText(/En toda la Ciudad de Buenos Aires\. Abrimos barrio por barrio/)).toBeVisible();
  // Julieta, 2026-12-13: sin «todavía no» y sin un barrio primero.
  await expect(preguntas.getByText(/Todavía no|Abrimos primero en Palermo/)).toHaveCount(0);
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
  const compartir = page.locator("[data-landing] footer").getByRole("button", { name: "Compartir Oído" });
  await expect(compartir).toHaveText("Compartir");
  await compartir.click();
  const datos = await page.evaluate(() => (window as unknown as { __compartido?: { url: string; text: string } }).__compartido);
  expect(datos?.url).toBe("https://www.oido.com.ar");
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
  expect(decodeURIComponent(abierto ?? "")).toMatch(/ https:\/\/www\.oido\.com\.ar$/);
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
  // suya: la paleta «tinta» sobre blanco de mármol (2026-12-13, ADR-0036).
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const fondo = await page
    .locator("[data-landing]")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fondo).toBe("rgb(247, 247, 244)");
});

test("paleta tinta: el isotipo escrito a mano arriba y en el pie, sin nubes", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator("[data-landing]")).toHaveAttribute("data-palette", "tinta");
  await expect(page.locator("header img.landing-isotipo-cab")).toBeVisible();
  await expect(page.locator("footer img.landing-isotipo-pie")).toHaveCount(1);
  await expect(page.locator(".landing-firma-nubes")).toHaveCount(0);
  // El inicio, en azul tinta pleno.
  const inicio = await page.locator(".landing-hero").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(inicio).toBe("rgb(33, 51, 140)");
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

test("abierta desde el ícono instalado y sin sesión, muestra la landing con Ingresar y Crear cuenta", async ({ page }) => {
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
  await expect(page.locator("header").getByRole("link", { name: "Crear cuenta" })).toBeVisible();
});

test.describe("con reducir movimiento", () => {
  test.use({ reducedMotion: "reduce" });

  test("todo está a la vista desde el principio, sin nada fijado al scroll", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    // La comanda ya impresa y el mapa en su final ("va en camino").
    await expect(page.locator("#como dd").first()).toHaveText("Mozo/a");
    const ficha = page.locator(".landing-mapa-pie");
    await expect(ficha).toContainText("Lucía, moza");
    await expect(ficha).toContainText("Va en camino a Tu bar");
    // Sin reloj ni minutos: en la landing se leen como una promesa.
    await expect(page.locator(".landing-mapa")).not.toContainText(/\d min|\d{2}:\d{2}/);
    // La comanda tampoco lleva hora (antes «Comanda · Tu bar · 20:46»).
    await expect(page.locator(".landing-comanda-tope")).toHaveText("Comanda · Tu bar");
    // Ningún bloque queda esperando su entrada.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
    // Ninguna sección queda fijada (el único `sticky` es el encabezado).
    const sticky = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll("[data-landing] section *")).filter(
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

test("a 320 px, las tres caras de «Para trabajar» quedan dentro de su panel", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await sinSesion(page);
  await page.goto("/");
  const panel = page.locator("#trabajar");
  await panel.scrollIntoViewIfNeeded();
  const caja = (await panel.boundingBox())!;
  const caras = page.locator("#trabajar .landing-cara");
  await expect(caras).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const c = (await caras.nth(i).boundingBox())!;
    expect(c.x).toBeGreaterThanOrEqual(caja.x);
    expect(c.x + c.width).toBeLessThanOrEqual(caja.x + caja.width);
  }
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
