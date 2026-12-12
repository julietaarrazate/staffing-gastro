# Apagar la copia semanal de OpenStreetMap

**Pedido:** al revisar los registros de Render después de fusionar los PR de
Dependabot aparecieron avisos de la copia de comercios. Julieta
(2026-12-12): «si no sirve sacalo».

**Qué se encontró:** no servía. En la base de producción había cuatro
barrios «copiados» el 22/11 (Agronomía, Almagro, Balvanera, Barracas), los
cuatro con 0 comercios, ninguno más desde entonces, y 0 comercios en la
lista de Crecimiento. En los 7 días anteriores, 604 avisos
`lead.overpass_failed` / `lead.overpass_empty`: los servidores públicos de
Overpass rechazan la conexión desde Render, contestan algo que no es JSON,
dan 504 o devuelven 0 comercios. No se pudo ver por qué contestan vacío:
desde la sesión tampoco se llega a esos servidores.

**Qué cambió:**

- `backend/app/main.py` ya no suma `run_place_snapshot_refresh` al scheduler
  ni llama a `place_snapshot_job.enable`.
- `POST /admin/leads/import` ya no llama a `request_refresh`. Con un barrio
  sin copia sigue respondiendo 409 `snapshot_pending`, con otro texto:
  «Todavía no tenemos comercios de este barrio. La carga está en pausa.»
- La pantalla de Crecimiento dice «Todavía no tenemos comercios de este
  barrio.» en vez de nombrar una copia que se iba a bajar sola.
- Tests: `test_main_no_enciende_el_refresco_de_la_copia` y el del botón, que
  ahora comprueba que no se pide nada a Overpass.

- De paso, una prueba de otra pantalla que falló en la corrida de este PR:
  `e2e/compu-tarjetas-publicar.spec.ts` medía la separación entre tarjetas
  (al medio píxel) cuando la tarjeta todavía terminaba de entrar. Ahora
  espera a que quede quieta. No cambia qué se comprueba.

**Por qué así:** se apaga la tarea y no se borra la función. Las tablas
(`lead_snapshot_barrios`, `lead_place_snapshots`, `leads`) y la pantalla son
las que va a usar la carga desde Overture Maps, ya decidida el 2026-11-22, y
en la misma pantalla vive la sección «Encuesta». El código del refresco
queda sin uso, con una nota arriba, y sus tests siguen corriendo.

**Queda abierto:** cargar Overture Maps (ítem de `docs/STATUS.md`); hasta
entonces la lista de Crecimiento sigue vacía. Cuando esa carga exista,
decidir si se borra el código de Overpass.
