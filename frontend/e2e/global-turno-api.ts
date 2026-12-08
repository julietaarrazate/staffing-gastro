import { levantarApiTurno, PUERTO_TURNO } from "./turno-api-simulada";

/** `globalSetup`: la API simulada de `/turno/[id]`, sólo si se pidió con `TURNO_API_PORT`. */
export default async function globalSetup() {
  if (!PUERTO_TURNO) return undefined;
  const api = await levantarApiTurno();
  return () => new Promise<void>((ok) => api.close(() => ok()));
}
