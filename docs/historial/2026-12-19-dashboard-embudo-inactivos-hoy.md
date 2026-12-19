# Panel de admin: embudo de altas, inactivos, «Hoy en números» y marca de email (sin PR todavía)

**Pedido:** Julieta (2026-12-19), completar el panel de admin: ver dónde se cae
la gente entre el alta y el primer turno, encontrar cuentas que dejaron de
usar la app, tener un resumen del día y distinguir el email confirmado.

**Qué cambió:**
- «Métricas» → «Embudo de altas» (`GET /admin/funnel?period=7|30`, mismo
  selector del período): dos listas de pasos con barra proporcional, cantidad y
  porcentaje sobre el paso anterior y sobre las altas. Cada paso cuenta sólo a
  quien pasó también los anteriores. Trabajadores: altas, email confirmado,
  perfil completo (latitud y longitud y al menos un oficio, la misma regla del
  cartel «Te falta completar…»), identidad enviada (claim `documento_verificado`
  con `submitted_at`), identidad verificada (claim `verificada` hoy), primera
  postulación (`se_postulo`), primer turno confirmado (turno con
  `confirmed_at` hoy, o postulación desasignada por cancelación o ausencia, que
  es de quien confirmó y lo dejó). Comercios: altas, email confirmado, perfil
  creado, verificación enviada y verificado (claim `negocio_verificado`), primer
  turno publicado y primer turno cubierto (definiciones de M3:
  `published_at`, `first_confirmed_at`, sin los vencidos con la cuenta
  suspendida). Sin cuentas de prueba, invitadas ni admins; cortes en día
  argentino.
- «Personas» → filtro «Inactivos» (`inactive_days=14|30`), combinable con
  búsqueda, rol y email: cuentas activas de más de esos días, sin postulación ni
  turno asignado con movimiento en el lapso (trabajadores: `shift_applications.created_at`,
  `shifts.confirmed_at`/`first_assigned_at`/`start_at`), o sin turno publicado
  (comercios: `shifts.published_at`). La fila dice «Sin actividad desde …» o
  «Nunca se postuló» / «Nunca publicó».
- «Hoy» → «Hoy en números» (`GET /admin/today-numbers`): altas
  (trabajadores · comercios), turnos publicados, turnos cubiertos (confirmados
  hoy, aunque se hayan publicado antes), postulaciones y cuentas con email sin
  confirmar (total vigente). Va debajo de lo urgente.
- Insignia «Email confirmado» (neutra) / «Email sin confirmar» (advertencia,
  tono nuevo `warning` de `Badge`) en la lista y la ficha; la celeste sigue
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

**Queda abierto:** el embudo estricto subestima si la verificación de
identidad no es obligatoria (`verificacion_obligatoria` apagada): quien se
postula sin verificar no cuenta en «Primera postulación». Quien confirmó un
turno y después lo dejó por otro motivo (el comercio lo desasignó) no figura
en «Primer turno confirmado». La actividad de un trabajador asignado usa la
primera asignación del turno, no la última.
