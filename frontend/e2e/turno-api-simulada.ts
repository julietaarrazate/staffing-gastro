import { createServer, type Server } from "node:http";

/**
 * La API simulada de `/turno/[id]`: la página pública se arma en el servidor y
 * `page.route` no la alcanza, así que los specs que la miran (`turno-en-compu`,
 * `compu-tarjetas-detalle`) levantan ésta. Sólo sirve si el build apunta a ella
 * (CI no lo hace, ahí se saltean):
 *
 *   NEXT_PUBLIC_API_URL=http://localhost:4111/api/v1 npm run build
 *   TURNO_API_PORT=4111 npx playwright test e2e/turno-en-compu.spec.ts e2e/compu-tarjetas-detalle.spec.ts
 *
 * La levanta `global-turno-api.ts` (el `globalSetup` de `playwright.config.ts`,
 * sólo con `TURNO_API_PORT`), una vez para toda la corrida: los specs en workers
 * distintos comparten la misma y ninguno la cierra a los demás.
 */
export const PUERTO_TURNO = Number(process.env.TURNO_API_PORT ?? 0);
export const ID_TURNO = "11111111-1111-4111-8111-111111111111";
/** El turno simulado empieza el 10/12/2026 a las 20:00. Los specs que lo miran
 *  fijan el reloj del navegador unas horas antes: pasados cinco minutos del
 *  inicio el detalle deja de ofrecer «Postularme». */
export const ANTES_DEL_TURNO = new Date("2026-12-10T12:00:00-03:00");
export const TURNO_YA_EMPEZADO = new Date("2026-12-10T20:06:00-03:00");
export const TURNO_PUBLICO = {
  id: ID_TURNO, position: "mozo", start_at: "2026-12-10T20:00:00-03:00", end_at: "2026-12-11T01:00:00-03:00", city: "Palermo",
  pay_amount: "20000.00", currency: "ARS", company_name: "Bar Lavalle", company_verified: true, tips: true, meal: true, dress_code: null, urgent: true,
  company_cover_url: null,
};

export async function levantarApiTurno(): Promise<Server> {
  const api = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.includes(`/shifts/${ID_TURNO}/public`)) res.end(JSON.stringify(TURNO_PUBLICO));
    else { res.statusCode = 404; res.end("{}"); }
  });
  return new Promise((ok, fallo) => {
    api.once("error", fallo);
    api.listen(PUERTO_TURNO, () => ok(api));
  });
}
