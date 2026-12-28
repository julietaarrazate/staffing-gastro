import { test, expect } from "@playwright/test";

/**
 * SEO y GEO (etapa 6, 2026-11-26): lo que buscadores y asistentes leen sin
 * sesión. La oferta de trabajo de `/turno/[id]` se arma en el servidor y se
 * prueba en `lib/seo.test.ts`.
 */
test("robots.txt deja afuera las pantallas de la app y apunta al mapa del sitio", async ({ request }) => {
  const texto = await (await request.get("/robots.txt")).text();
  for (const ruta of ["/shifts", "/support", "/favorites", "/buscar", "/admin", "/my-shifts"]) {
    expect(texto).toContain(`Disallow: ${ruta}`);
  }
  // Las páginas públicas de turno siguen abiertas.
  expect(texto).not.toContain("Disallow: /turno");
  expect(texto).toContain("Sitemap: https://www.oido.com.ar/sitemap.xml");
});

test("el mapa del sitio sale siempre con las páginas fijas, sin ingreso ni registro, y con la fecha real del contenido", async ({ request }) => {
  // Los turnos abiertos los pide el servidor al backend; si no responde (acá,
  // sin API), sale igual con las fijas y nunca con un error.
  const respuesta = await request.get("/sitemap.xml");
  expect(respuesta.status()).toBe(200);
  const xml = await respuesta.text();
  for (const ruta of ["/", "/terminos", "/privacidad", "/para-trabajar", "/puestos/mozo"]) {
    expect(xml).toContain(`<loc>https://www.oido.com.ar${ruta}</loc>`);
  }
  for (const ruta of ["/register", "/login", "/historia"]) {
    expect(xml).not.toContain(`<loc>https://www.oido.com.ar${ruta}</loc>`);
  }
  const entradas = xml.match(/<url>[\s\S]*?<\/url>/g) ?? [];
  for (const entrada of entradas) {
    // La portada y las legales, sin fecha; las de contenido, con la del último
    // cambio de texto (nunca la hora del pedido).
    if (/oido\.com\.ar(\/|\/terminos|\/privacidad)<\/loc>/.test(entrada)) expect(entrada).not.toContain("<lastmod>");
    if (entrada.includes("/puestos")) expect(entrada).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}/);
  }
});

test("llms.txt dice qué es Oído y que no es el empleador", async ({ request }) => {
  const respuesta = await request.get("/llms.txt");
  expect(respuesta.status()).toBe(200);
  expect(respuesta.headers()["content-type"]).toContain("text/plain");
  const texto = await respuesta.text();
  // Los puestos y la versión completa (se arma desde `lib/llms.ts`).
  expect(texto).toContain("https://www.oido.com.ar/puestos/bartender");
  expect(texto).toContain("https://www.oido.com.ar/llms-full.txt");
  expect(texto).toMatch(/^# Oído/);
  expect(texto).toContain("No es empleador");
  expect(texto).toContain("Ciudad de Buenos Aires");
  // Lo mismo que cuenta la landing: todavía no arrancó, y se dice en positivo.
  expect(texto).toContain("Muy pronto en toda la Ciudad de Buenos Aires");
  expect(texto).not.toContain("Funciona en la Ciudad de Buenos Aires");
});

test("llms-full.txt responde con el texto de las páginas públicas", async ({ request }) => {
  const respuesta = await request.get("/llms-full.txt");
  expect(respuesta.status()).toBe(200);
  const texto = await respuesta.text();
  expect(texto).toContain("## Bartender por turno en CABA");
  expect(texto).toContain("### Tareas");
});

// Repaso de la web pública, 2026-12-28: se llega con un enlace de un solo uso.
for (const [ruta, titulo] of [
  ["/restablecer?token=abc", "Elegir una contraseña nueva — Oído"],
  ["/verificar-email?token=abc", "Confirmar tu email — Oído"],
] as const) {
  test(`${ruta.split("?")[0]} tiene título propio y no se indexa ni se siguen sus enlaces`, async ({ page }) => {
    await page.route("**/api/v1/**", (r) => r.fulfill({ status: 400, contentType: "application/json", body: '{"detail":"x"}' }));
    await page.goto(ruta);
    await expect(page).toHaveTitle(titulo);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  });
}

test("ingreso no se indexa; registro sí, y /historia sigue fuera", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  await page.goto("/register");
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await page.goto("/historia");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

for (const [ruta, titulo] of [
  ["/terminos", "Términos y Condiciones — Oído"],
  ["/privacidad", "Política de Privacidad — Oído"],
  ["/login", "Ingresar — Oído"],
  ["/register", "Crear cuenta — Oído"],
] as const) {
  test(`${ruta} tiene título y dirección canónica propios`, async ({ page }) => {
    await page.goto(ruta);
    await expect(page).toHaveTitle(titulo);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://www.oido.com.ar${ruta}`
    );
    // Ya no se declara como la portada.
    await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  });
}

test("la portada sigue declarando su dirección y el idioma es español de Argentina", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://www.oido.com.ar");
  await expect(page.locator("html")).toHaveAttribute("lang", "es-AR");
});

test("la portada declara WebSite y Organization, y Oído no se presenta como agencia ni empleador", async ({ page }) => {
  await page.goto("/");
  const datos = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((els) => els.map((el) => JSON.parse(el.textContent ?? "null")).flat());
  const tipos = datos.map((d: { "@type": string }) => d["@type"]);
  expect(tipos).toEqual(expect.arrayContaining(["WebSite", "Organization", "FAQPage"]));
  const sitio = datos.find((d: { "@type": string }) => d["@type"] === "WebSite");
  expect(sitio.url).toBe("https://www.oido.com.ar");
  expect(sitio.description).toContain("no es una agencia de empleo ni el empleador");
});

test("la portada y el resto de la app mandan la barra del celular en negro desde el servidor, sin esperar al JavaScript", async ({ request }) => {
  // Antes salía blanca (la del resto de la app) y la landing la pintaba de
  // negro al cargar: en el celular se veía blanca sobre la página negra.
  const html = await (await request.get("/")).text();
  expect(html).toMatch(/<meta name="theme-color" content="#0a0a0a"/);
  // Con «Pase» adentro (2026-12-14, ADR-0039) el resto de la app también
  // arranca con el negro de arriba: una sola barra, la negra, y ya no la
  // blanca ni la noche azul de antes.
  const ingreso = await (await request.get("/login")).text();
  expect(ingreso.match(/<meta name="theme-color" content="[^"]*"/g)).toEqual(['<meta name="theme-color" content="#0a0a0a"']);
});

test("los íconos de la pestaña y de la app instalada llevan la versión del dibujo, y esas direcciones responden", async ({ request }) => {
  // El navegador guarda el ícono de la pestaña por dirección: con el archivo
  // nuevo y la dirección de siempre seguía mostrando el celeste viejo. La
  // versión en la dirección lo hace pedirlo otra vez.
  const html = await (await request.get("/")).text();
  const iconos = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => m[1]);
  expect(iconos).toEqual([
    "/favicon.ico?v=2026-12-15",
    "/icon-192.png?v=2026-12-15",
    "/icon-512.png?v=2026-12-15",
    "/apple-icon.png?v=2026-12-15",
  ]);
  const manifiesto = await (await request.get("/manifest.webmanifest")).json();
  const deLaApp = (manifiesto.icons as { src: string }[]).map((i) => i.src);
  expect(deLaApp).toEqual([
    "/icon-192.png?v=2026-12-15",
    "/icon-512.png?v=2026-12-15",
    "/icon-maskable-512.png?v=2026-12-15",
  ]);
  for (const url of [...iconos, ...deLaApp]) {
    const r = await request.get(url);
    expect(r.status(), url).toBe(200);
    expect(r.headers()["content-type"], url).toMatch(/^image\//);
  }
});

test("Organization lleva el ícono de la app como logo y las cuatro redes de Oído", async ({ page }) => {
  await page.goto("/");
  const datos = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((els) => els.map((el) => JSON.parse(el.textContent ?? "null")).flat());
  const oido = datos.find((d: { "@type": string }) => d["@type"] === "Organization");
  // El ícono tomate (#846): el mismo archivo que instala la app.
  expect(oido.logo).toBe("https://www.oido.com.ar/icon-512.png");
  expect(oido.sameAs).toEqual([
    "https://www.instagram.com/oidoapp/",
    "https://www.tiktok.com/@oidoapp",
    "https://x.com/oidoapp",
    "https://www.linkedin.com/company/oidoapp/",
  ]);
});

test("la descripción general del sitio dice lo mismo que la landing y no promete tiempos", async ({ page }) => {
  // `/recuperar` no tiene descripción propia: muestra la general del sitio.
  await page.goto("/recuperar");
  const descripcion = page.locator('meta[name="description"]');
  await expect(descripcion).toHaveAttribute("content", /^Personal gastronómico por turno en Buenos Aires\./);
  await expect(descripcion).not.toHaveAttribute("content", /en minutos/);
});

test("al compartir un link, cada página da la miniatura cuadrada y, para X, la apaisada", async ({ page, request }) => {
  const imagenes = new Map<string, string>();
  for (const ruta of ["/", "/login", "/register", "/terminos", "/para-comercios", "/puestos/mozo", "/encuesta"]) {
    await page.goto(ruta);
    for (const [etiqueta, archivo, alto] of [
      ['meta[property="og:image"]', "oido.jpg", 1200],
      ['meta[name="twitter:image"]', "oido-x.jpg", 630],
    ] as const) {
      const meta = page.locator(etiqueta);
      await expect(meta, `${ruta}, ${etiqueta}`).toHaveCount(1);
      const url = new URL((await meta.getAttribute("content"))!);
      expect(url.origin + url.pathname, ruta).toBe(`https://www.oido.com.ar/og/${archivo}`);
      // La fecha del dibujo: sin ella las redes siguen mostrando la anterior.
      expect(url.search, ruta).toMatch(/^\?v=\d{4}-\d{2}-\d{2}$/);
      await expect(page.locator(etiqueta.replace(':image"', ':image:height"')), ruta).toHaveAttribute("content", String(alto));
      imagenes.set(archivo, url.pathname + url.search);
    }
    await expect(page.locator('meta[name="twitter:card"]'), ruta).toHaveAttribute("content", "summary_large_image");
  }
  expect(imagenes.size).toBe(2);
  for (const direccion of imagenes.values()) {
    const respuesta = await request.get(direccion);
    expect(respuesta.status(), direccion).toBe(200);
    expect(respuesta.headers()["content-type"], direccion).toBe("image/jpeg");
  }
});
