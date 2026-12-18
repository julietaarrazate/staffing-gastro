# Orden y gobernanza: acciones fijadas, topes de Gemini, CORS y documentos que se contradecían

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «seguí con la tanda 10». Parte «orden»: dejar la cadena de entrega,
los topes y la documentación coherentes antes de abrir.

**Qué cambió (producto y operación):**

- **Topes de Gemini debajo del cupo gratis.** Los cuatro topes diarios sumaban 1000 llamadas y el
  nivel gratuito da 250 por día: el tope propio no protegía de nada. Ahora son 100 («Describí el
  turno»), 40 (asistente del comercio), 50 (asistente del trabajador) y 10 (sugerencia del admin):
  suman 200, y el margen de 50 cubre los reintentos, que no se cuentan, y el contador en memoria,
  que vuelve a cero en cada deploy. Al llegar al tope la función responde «probá en un rato»,
  igual que antes. `backend/app/core/config.py`, fila de Gemini en
  `docs/adr/ADR-0030-cupo-gratis-y-topes-de-gasto.md` y tabla de variables de
  `docs/reference/DEPLOY.md`.
- **CORS de producción: sólo los dominios propios.** Se sacó la publicación de prueba de
  `*.workers.dev` de `CORS_ORIGINS` en `render.yaml` (quedan `oido.com.ar` y `www.oido.com.ar`).
  Era un origen de más en la lista de confianza, sin uso en producción. Si hay que probar el
  ingreso desde esa dirección, se suma a mano y se saca después (`DEPLOY.md`, etapa 4).

**Qué cambió (cadena de entrega):**

- **Acciones de GitHub fijadas por versión exacta.** En `.github/workflows/ci.yml` y
  `security.yml`, cada `uses: dueño/acción@vN` pasó a `uses: dueño/acción@<commit> # vN.N.N`
  (`checkout` v7.0.1, `setup-python` v7.1.0, `setup-node` v7.2.0, `upload-artifact` v7.0.2,
  `paths-filter` v4.0.3: lo que apuntaba cada etiqueta móvil al 2026-12-18). Así una etiqueta
  movida no cambia el pipeline sin que nadie lo vea. No se tocó nada más del pipeline.

**Qué cambió (pruebas):**

- **Pruebas con una fecha fija que se iba a vencer.** Tres archivos armaban turnos para el
  28/12/2026 y para marzo de 2027 y dependían de que el reloj real no los alcanzara; ahora la
  fecha sale del reloj (`now_art()` más unos días) y prueban lo mismo:
  `tests/test_subscription_cobro.py`, `tests/test_uso_del_plan_al_publicar.py`,
  `tests/test_pedidos_repetidos.py`.
- **Pruebas nuevas:** `tests/test_cors_produccion.py` (los orígenes de `render.yaml` son sólo
  dominios propios, con https y sin comodines) y una en `tests/test_gemini_cuota_diaria.py` (los
  topes por defecto suman 200 o menos).

**Qué cambió (documentos que se contradecían):**

- `docs/TRUST_SYSTEM.md` decía que la verificación de identidad es opcional; desde el 2026-11-27
  es obligatoria para que un comercio pueda asignarte un turno (sigue sin bloquear registro,
  postulación ni chat). Se agregó el aviso arriba de la decisión de agosto y se marcó el punto
  reemplazado; el resto queda como registro de lo que se decidió entonces.
- `CLAUDE.md`, `docs/reference/QUE_EXISTE_HOY.md` y `docs/reference/DEPLOY.md` decían que el
  frontend está en Vercel (o que `CORS_ORIGINS` lleva «el dominio Vercel»); está en Cloudflare
  Workers desde el 2026-10-19.
- `docs/design-system/color-system.md` y `marca-hoy.md` seguían presentando el ámbar y el
  celeste como la marca sin avisar que el acento es el tomate desde el 2026-12-14: ahora llevan un
  aviso arriba.

**Por qué así:** cambios mínimos y sin tocar comportamiento del producto salvo los topes. Los
documentos con historia (la decisión de agosto, la ficha de marca) se marcan en vez de
reescribirse, para no perder el registro.

**Queda abierto:**

- `docs/STATUS.md` todavía menciona el plan de Vercel y el estado de algunos temas; lo actualiza
  quien coordina.
- `CLAUDE.md` dice a la vez «repo privado» (regla de las pruebas completas) y «repo público»:
  hay que decidir cuál es verdad y, si es público, volver a correr CI en cada subida.
- Dependabot no cubre `github-actions`: con las acciones fijadas por commit, las versiones nuevas
  no llegarían solas. Sumarlo es un cambio de configuración aparte.
- El nivel gratuito de Gemini (250 por día) es la cifra que ya cita el repo; conviene volver a
  mirarla en el panel de Google antes de abrir.
