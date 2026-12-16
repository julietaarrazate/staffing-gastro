# El alta abre la sesión y los hashes de contraseña tienen tope (#873)

**Pedido:** Abril. Primera tanda de la revisión del 2026-12-16: que el alta de
cuentas aguante una tanda de gente sin dejar de responder al resto de la app,
y que lo que no entra reciba un aviso claro en vez de un cuelgue. Abril
aprobó el plan y delegó las decisiones de ingeniería que salieran de la
revisión, con la condición de dejar escrito el porqué de cada una.

**Qué cambió:**

Lo que ve la persona:

- Registrarse es un solo paso para la app: al terminar el alta ya está
  adentro. Antes la app llamaba al alta y enseguida al ingreso.
- Si en ese momento hay mucha gente entrando, el alta, el ingreso y la
  contraseña nueva muestran «Está entrando mucha gente. Probá de nuevo en
  unos segundos.» y el botón queda deshabilitado unos segundos. La app no
  reintenta sola.
- Dos altas a la vez con el mismo email: la segunda recibe el aviso de email
  ya registrado, no un error.

Lo técnico:

- `POST /auth/register` devuelve la sesión (`SessionResponse`, 201) y pone
  las mismas cookies que el ingreso (`backend/app/modules/identity/api/routes.py`,
  `IdentityService.register_and_sign_in`). La versión anterior de la app
  sigue funcionando contra el servidor nuevo, y la nueva contra el anterior
  (`frontend/lib/auth-context.tsx`).
- Tope de hashes de contraseña a la vez, con cola acotada, reserva para el
  ingreso y 503 `server_busy` con `Retry-After` para el excedente:
  `backend/app/core/password_gate.py`, `GatedPasswordHasher` en
  `backend/app/core/security.py`. Cubre el alta por mail, el ingreso y la
  contraseña nueva. Valores por variable de entorno
  (`PASSWORD_HASH_*`, en `docs/reference/DEPLOY.md`).
- Ningún hash corre con una conexión de la base tomada
  (`release_connection` en `backend/app/core/database.py`).
- Las cuentas que no tienen contraseña (Google, invitada, reclamada) llevan
  una marca fija en vez de un hash al azar (`NO_PASSWORD_HASH`). Sin
  migración: las cuentas que ya existen quedan como están.
- El reclamo de una cuenta sin verificar y la contraseña nueva escriben todo
  en una sola transacción, y cierran todas las sesiones
  (`change_credentials` en
  `backend/app/modules/identity/infrastructure/repositories.py`).
- `GET /health/db` aparte, con una consulta mínima a la base; `/health` no
  cambió (`backend/app/main.py`).
- Frontend: aviso y espera del 503 en `/register`, `/login` y
  `/restablecer` (`frontend/lib/use-espera-servidor-ocupado.ts`,
  `frontend/lib/api.ts`).
- Pruebas nuevas: `backend/tests/test_tope_de_hashes.py`,
  `backend/tests/test_capacidad_del_alta.py`,
  `frontend/e2e/servidor-ocupado.spec.ts`,
  `frontend/lib/use-espera-servidor-ocupado.test.tsx`; contrato del
  frontend con las respuestas `registro` y `servidor_ocupado`.

No cambió: el costo del hash, el límite de altas por IP, los términos, la
fecha de nacimiento, el mail de verificación, Turnstile ni la respuesta del
email repetido. No hay migraciones.

**Cómo se comprobó:**

- **Medición de laboratorio antes y después**, en la misma máquina, con el
  mismo límite de CPU (medio núcleo y 0,15 de núcleo) y los mismos scripts de
  carga, sobre Postgres. Nada contra producción. Son números de laboratorio:
  no son capacidad certificada de Render. El informe con las tablas no está
  en el repositorio; lo tienen Abril y Julieta.
- Lo que mostró, en corto: con muchas altas a la vez el backend sigue
  respondiendo (el excedente recibe el 503 en vez de quedar esperando), una
  sesión ya abierta sigue navegando durante la tanda, no quedan conexiones
  de la base tomadas mientras se calcula un hash, y no apareció ningún
  error interno. El alta sin el ingreso posterior usa la mitad de CPU.
- Dos altas a la vez con el mismo email, 20 repeticiones sobre Postgres:
  siempre 201 y 409, una sola cuenta.
- Pedidos cortados por el cliente con el hash en curso: nunca más de un
  hash a la vez, y el tope queda igual que antes de la tanda.
- Lo que la medición mostró en contra, y queda dicho: un cliente que
  reintenta sin esperar lo que dice `Retry-After` le gasta CPU al backend
  también con los rechazos (la app espera; el límite del borde es la
  protección para el que no); en el plan Free, con muchos ingresos y altas
  mezclados, una parte de los ingresos recibe el 503; con las dos clases
  mezcladas y la CPU saturada, algunos pedidos ya admitidos esperan los 6 s
  y reciben el 503; y con la versión anterior de la app en el plan Free y
  varias altas a la vez, a una parte de las cuentas recién creadas el
  ingreso que esa versión hace enseguida le contesta el 503 (la cuenta
  queda creada y entra al reintentar; con la app nueva no pasa, porque no
  hace ese ingreso).
- Pruebas: las dos suites nuevas del backend, mutaciones sobre cada
  corrección (cada una hace fallar su prueba), contrato del frontend,
  unitarias y E2E del área, capturas en claro y oscuro.

**Por qué así:** está en el
[ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md), con la tabla
de lo que cambió tras cada vuelta de la revisión (otro agente, que recibió el
diff sin las conclusiones de quien lo escribió, en tres pasadas) y lo que se
vio y no se cambió. En corto:

- El alta abre la sesión porque el segundo hash (el del ingreso inmediato)
  no le servía a nadie.
- El tope va antes de la base, del límite por IP y de Turnstile para que un
  rechazo no gaste nada de la persona; 503 y no 429 porque no es culpa suya.
- El ingreso tiene reserva y pasa primero, con techo (deja un lugar y cede
  el turno después de dos seguidos): quien ya tiene cuenta entra durante una
  tanda de altas, y una seguidilla de ingresos tampoco frena las altas.
- Se descartó una cola persistente o un servicio aparte: el backend corre en
  una sola instancia y el estado en memoria alcanza.

**Queda abierto:**

- 🔴 **Pendiente de seguridad (P1), sin resolver:** una autenticación o
  renovación iniciada antes del reclamo o de la contraseña nueva puede crear
  una sesión después de la revocación. La tarea deberá cubrir ingreso,
  renovación y revocación coordinadamente. En `../STATUS.md`.
- Dos altas simultáneas con Google del mismo email siguen dando error para
  una de las dos, como antes. En `../STATUS.md`.
- Operativo (lo hace Abril o Julieta): cargar las dos variables del plan
  Free, el monitor de `/health/db` cada 30 minutos como máximo y revisar la
  regla del borde. En `../reference/PENDIENTE_OPERATIVO.md`.
- Cuánto tarda un hash en Render no está medido: los valores del tope son
  iniciales, de laboratorio.
