// Entrada del Worker: el handler que arma OpenNext más la caché corta de
// `/turno/[id]` (ver `turno-cache.mjs`) y la regla de caché de las pantallas
// (ver `paginas-al-dia.mjs`). `wrangler.jsonc` apunta acá.
// `.open-next/worker.js` lo genera `opennextjs-cloudflare build`.
import handler from "../.open-next/worker.js";
import { conCacheDeTurno } from "./turno-cache.mjs";
import { conCacheDeSitemap } from "./sitemap-cache.mjs";
import { conNoindexEnWorkersDev } from "./noindex-workers-dev.mjs";
import { conPaginasAlDia } from "./paginas-al-dia.mjs";

// Los Durable Objects que OpenNext exporta tienen que salir de la entrada.
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "../.open-next/worker.js";

// De adentro hacia afuera: pegado a OpenNext, las pantallas y sus datos de
// navegación sin permiso de copia vieja (`paginas-al-dia.mjs`: corrige lo que
// manda OpenNext, antes de que nadie lo guarde); después la caché de turnos,
// la del mapa del sitio y, por fuera de todo, `noindex` en `*.workers.dev`
// (`noindex-workers-dev.mjs`): así la cabecera sale también en lo servido
// desde caché y las copias guardadas no la llevan.
const cache = () => (typeof caches === "undefined" ? undefined : caches.default);
const worker = conNoindexEnWorkersDev(
  conCacheDeSitemap({ fetch: conCacheDeTurno(conPaginasAlDia(handler), cache) }, cache)
);

export default worker;
