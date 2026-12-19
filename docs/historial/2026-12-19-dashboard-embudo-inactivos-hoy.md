# Panel de admin: embudo de altas, inactivos, «Hoy en números» y marca de email (sin PR todavía)

**Pedido:** Julieta (2026-12-19), completar el panel de admin: ver dónde se cae
la gente entre el alta y el primer turno, encontrar cuentas que dejaron de
usar la app, tener un resumen del día y distinguir el email confirmado.

**Qué cambió:**
- «Métricas» → «Embudo de altas» (`GET /admin/funnel?period=7|30`, mismo
  selector del período): dos listas de pasos con barra proporcional, cantidad y
  porcentaje sobre el paso anterior y sobre las altas. Cada paso cuenta sólo a
  quien pasó también los anteriores. Trabajadores: altas → email confirmado →
  perfil completo (latitud y longitud y al menos un oficio, la misma regla del
  cartel «Te falta completar…») → primera postulación (`se_postulo`) → primer
  turno confirmado (turno con `confirmed_at` hoy, o postulación desasignada por
  cancelación o ausencia, que es de quien confirmó y lo dejó). Comercios: altas
  → email confirmado → perfil creado → primer turno publicado → primer turno
  cubierto (definiciones de M3: `published_at`, `first_confirmed_at`, sin los
  vencidos con la cuenta suspendida). La verificación de identidad (claim
  `documento_verificado` / `negocio_verificado`, enviada y verificada) **no es
  un paso**: postularse y publicar son libres. Va en dos filas aparte por rol
  (`workers_verification`, `employers_verification` en la respuesta), debajo
  del embudo con el título «Verificación (no es requisito para postularse / para
  publicar)», contadas sobre quienes llegaron a «perfil completo/creado», con
  porcentaje sobre ese paso y sobre las altas (la «verificada» cuenta sólo a
  quien también la envió). Sin cuentas de prueba, invitadas ni admins; cortes
  en día argentino.
- «Personas» → filtro «Inactivos» (`inactive_days=14|30`), combinable con
  búsqueda, rol y email: cuentas activas de más de esos días, sin postulación ni
  turno asignado con movimiento en el lapso (trabajadores: `shift_applications.created_at`,
  `shifts.confirmed_at`/`first_assigned_at`/`start_at`), o sin turno publicado
  (comercios: `shifts.published_at`). El texto del filtro lo dice: trabajador,
  sin postularse ni turnos asignados (pasados o por venir) en el lapso;
  comercio, sin publicar turnos. La fila dice «Sin actividad desde …» o
  «Nunca se postuló» / «Nunca publicó».
- «Hoy» → «Hoy en números» (`GET /admin/today-numbers`): altas
  (trabajadores · comercios), turnos publicados, turnos cubiertos (confirmados
  hoy, aunque se hayan publicado antes), postulaciones y cuentas con email sin
  confirmar (total vigente). Va debajo de lo urgente.
- Insignia «Email confirmado» (neutra) / «Email sin confirmar» (advertencia,
  tono nuevo `warning` de `Badge`) en la lista y la ficha, sólo para trabajador y
  comercio (las cuentas admin no la llevan); la celeste sigue
  siendo sólo de la identidad. El filtro «Email sin confirmar» ya existía.
- Backend: consultas nuevas en los repositorios de `identity`, `worker`,
  `company`, `verification`, `application` y `shift` detrás de sus puertos;
  `AdminService.get_funnel`, `get_today_numbers`, `_list_inactive`;
  `app/core/chunks.py` parte los `IN (...)`. Sin migraciones. Frontend:
  `components/admin/EmbudoAltas.tsx`, `HoyEnNumeros.tsx`, `lib/embudo.ts`,
  `components/admin/people.ts`.
- Pruebas: `backend/tests/test_admin_embudo_inactivos_hoy.py`,
  `frontend/e2e/admin-embudo-inactivos-hoy.spec.ts`, `lib/embudo.test.ts`.

**Por qué así:** embudo estricto (cada paso sobre el anterior) para que los
porcentajes nunca pasen de 100; se calcula con conjuntos de ids por paso (una
consulta por paso, no por persona). Sin seguimiento nuevo de actividad: se usa
lo que la base ya guarda.

**Lo que encontró la revisión:** (1) el embudo exigía identidad antes de
postularse, pero postularse y publicar no la piden, así que subestimaba:
la verificación pasó a ser una rama aparte. (2) «Inactivos» traía todos los
ids activos y los pasaba como `NOT IN`, que con muchas cuentas pasaría los
32767 parámetros de asyncpg; como `identity` no puede consultar tablas de
postulaciones ni turnos (capas), ahora `_list_inactive` lee candidatos de a 200
y descarta en memoria a los activos, paginando igual (`exclude_user_ids`
desapareció del puerto). (3) el texto de «Inactivos» no decía la definición
real. (4) las cuentas admin mostraban «Email sin confirmar». También
`verified_user_ids` ahora parte el `IN`.

**Queda abierto:** «Primer turno confirmado» del trabajador se encadena sobre
«Primera postulación»: quien fue asignado directo (sin postularse) no lo
cuenta, aunque haya confirmado; encadenarlo sobre «postulado o asignado»
exigía otro conjunto sólo para ese paso y arriesgaba pasar el 100 %. Quien
confirmó un turno y después lo dejó por otro motivo (el comercio lo
desasignó) no figura. La actividad de un trabajador asignado usa la primera
asignación del turno, no la última.

## Vencimiento conocido precargado (mismo PR)

Pedido: Julieta («lo que sea más simple para quien administre»). La migración `0075` carga en
`service_expirations` el paso de Render a Starter (31/12/2026) si la admin no lo cargó ya, para
que el mail de 30 y de 7 días antes salga sin tipear nada. El dominio y los cobros se siguen
cargando desde `/admin/servicios`, porque sus fechas no están en el repo.
