// Service worker de Oído: Web Push (ver docs/reference/ACCESO_MODERNO.md) y la
// página «Sin conexión».
//
// Lo ÚNICO que guarda en caché es `/offline.html` (un HTML autocontenido). El
// handler `fetch` toca sólo las NAVEGACIONES y sólo cuando la red falla: ahí
// responde con esa página. Todo lo demás (chunks de /_next/static, datos,
// imágenes, y las propias páginas) pasa directo a la red sin tocarse, así que
// nunca sirve HTML ni código viejo después de un deploy (ver
// `lib/recarga-por-error.ts`). La recarga por versión nueva la hace
// `components/ActualizadorVersion.tsx`.

// Subir el número si cambia `public/offline.html`; `activate` borra los otros.
const CACHE = "oido-offline-v3";
const PAGINA_OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await self.caches.open(CACHE);
        // `reload`: saltea la caché HTTP para no guardar una copia vieja.
        const respuesta = await fetch(PAGINA_OFFLINE, { cache: "reload" });
        if (!respuesta.ok) throw new Error("sin página offline");
        // Copia limpia: si el hosting redirige `/offline.html` → `/offline`
        // (Cloudflare Assets lo hace), la respuesta queda marcada
        // `redirected` y el navegador la rechaza al servirla a una
        // navegación. Rearmarla borra esa marca.
        await cache.put(
          PAGINA_OFFLINE,
          new Response(await respuesta.blob(), {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          })
        );
      } catch {
        // Sin Cache API o sin red al instalar: el push sigue andando; sólo
        // falta la página sin conexión hasta la próxima instalación.
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  // Se borran las cachés de otras versiones y se toma el control de las
  // pestañas abiertas.
  event.waitUntil(
    (async () => {
      try {
        const claves = await self.caches.keys();
        await Promise.all(claves.filter((k) => k !== CACHE).map((k) => self.caches.delete(k)));
      } catch {
        // Sin Cache API o sin permiso: no es motivo para no activar.
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Sólo navegaciones (cambiar de página), y sólo si la red falla.
  if (req.mode !== "navigate" || req.method !== "GET") return;
  event.respondWith(
    fetch(req).catch(async () => {
      const guardada = await self.caches.match(PAGINA_OFFLINE);
      return guardada || new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    })
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = data.title || "Oído";
  const url = data.url || "/";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      // Antes también se mandaba `icon: "/icon-192.png"` (el tile completo,
      // naranja + trazo) como ícono grande. Android/Chrome tiñe el `badge`
      // con el `theme_color` del manifest (#f97316, el mismo naranja de
      // marca) para el ícono chico de la barra de estado — el resultado eran
      // DOS íconos naranjas casi idénticos en la misma notificación, uno al
      // lado del otro (bug real con captura, Julieta 2026-07-31). Con un
      // solo ícono (el badge, que además ya es el trazo sin tile) alcanza.
      badge: "/badge-96.png",
      data: { url },
      // Tag ÚNICO por notificación. Antes todas compartían "staffya-push", así
      // que cada aviso nuevo REEMPLAZABA al anterior: si llegaban tres (un
      // postulante, un mensaje, una reseña) el trabajador sólo veía el último.
      // Con un tag distinto se apilan como en cualquier app.
      tag: data.tag || `staffya-${Date.now()}`,
      // Vibración corta: la señal física que hace que un aviso de turno
      // urgente se note con el teléfono en el bolsillo.
      vibrate: [80, 40, 80],
      // Botón de acción directo, para resolver desde la notificación sin
      // tener que buscar la pantalla.
      actions: [{ action: "open", title: "Ver" }],
    })
  );
});

// Cuánto se espera a que la página conteste antes de recargarla.
const ESPERA_DE_LA_PAGINA_MS = 1500;

/**
 * Le pide a la página abierta que vaya sola a la pantalla del aviso
 * (`components/AvisoDelTelefono.tsx`): sin recargar, para que no se pierda lo
 * que la persona estaba escribiendo. Devuelve si la página se hizo cargo.
 */
function pedirleALaPagina(cliente, url) {
  return new Promise((resolve) => {
    const canal = new MessageChannel();
    const reloj = setTimeout(() => resolve(false), ESPERA_DE_LA_PAGINA_MS);
    canal.port1.onmessage = (respuesta) => {
      clearTimeout(reloj);
      resolve(Boolean(respuesta.data && respuesta.data.ok));
    };
    cliente.postMessage({ type: "abrir-aviso", url }, [canal.port2]);
  });
}

async function abrirAviso(url) {
  const ventanas = await self.clients.matchAll({ type: "window" });
  const propias = ventanas.filter((c) => c.url.startsWith(self.location.origin) && "focus" in c);
  // La que se está viendo, si hay más de una.
  const cliente = propias.find((c) => c.visibilityState === "visible") || propias[0];
  if (!cliente) {
    if (self.clients.openWindow) return self.clients.openWindow(url);
    return undefined;
  }
  // Primero el foco: sólo se puede pedir mientras dura el toque del aviso.
  const enfocada = cliente.focus().catch(() => undefined);
  const atendio = await pedirleALaPagina(cliente, url);
  // Una página que no contesta (una versión anterior, o colgada) se recarga
  // en la pantalla del aviso, como se hizo siempre.
  if (!atendio) await cliente.navigate(url).catch(() => undefined);
  return enfocada;
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data && event.notification.data.url ? event.notification.data.url : "/";
  event.waitUntil(abrirAviso(targetUrl));
});
