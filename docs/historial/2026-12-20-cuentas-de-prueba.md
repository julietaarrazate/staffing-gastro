# Cuentas de prueba separadas de los datos reales: la marca y el arenero (ADR-0049) (#925)

**Pedido:** Julieta (2026-12-20), tanda 5 de la recorrida: separar las cuentas de prueba de los
datos reales antes de abrir la beta. Las pruebas de Julieta y Abril ensuciaban las métricas del
panel, la puntualidad (el 0 % de Abril salió de turnos de prueba), las reseñas, el uso del plan
y PostHog, y un trabajador real habría visto turnos de un comercio de prueba.

**Qué cambió:** la admin marca o desmarca una cuenta de trabajador o de comercio como «de
prueba» desde su ficha en «Personas» (con confirmación; queda en el registro), y «Personas»
tiene el filtro «De prueba». Lo de prueba sólo se cruza con lo de prueba: feed, Buscar, mapa,
avisos de turno nuevo, Buscar trabajadores, «Recomendados», postularse, invitar y asignar; cruzar
el arenero da 404. La admin ve todo. Lo de prueba queda fuera de las métricas y tableros del
panel (Hoy, turnos en vivo, Métricas, embudo, Inactivos, suscripciones), del uso del plan, de la
referencia de pago y de la reputación de las cuentas reales. La app no mide ni graba en PostHog
una sesión de cuenta de prueba. En un trabajador de prueba la admin puede «Marcar identidad
verificada» sin documentos para probar «Elegir» y «Voy»; en una cuenta real responde 409.

Técnico: columna `users.is_test_account` (migración `0080_cuentas_de_prueba.py`, marca las dos
de «Ver como»); regla en `backend/app/modules/identity/domain/cuentas_de_prueba.py` y
condiciones SQL en `identity/infrastructure/cuentas_de_prueba.py`, usadas por los repos de
turnos, candidatos (`matching`), postulaciones, reseñas, comercios, trabajadores y suscripciones;
guardas en `ShiftService` (asignar, avisos, reputación, uso del plan), `invitaciones.py` y
`ApplicationService.apply`; `AdminService.set_test_account` y `verify_test_identity` con
`PUT /admin/users/{id}/test-account` y `POST /admin/users/{id}/verify-test-identity`; método de
verificación nuevo `cuenta_de_prueba` (`Claim.approve_for_test_account`); al cambiar la marca se
recalculan los promedios de reseñas (`ReviewService.refresh_after_test_flag`). `/auth/me` lleva
`is_test_account`. Frontend: `app/admin/personas/page.tsx` (filtro y marca en la fila),
`app/admin/personas/[id]/page.tsx` (bloque «Cuenta de prueba»), `app/admin/registro/page.tsx`
(textos de las acciones nuevas), `components/Analitica.tsx` (excluye la cuenta de prueba).
Pruebas: `backend/tests/test_cuentas_de_prueba.py`, `frontend/components/Analitica.test.tsx`,
`frontend/e2e/admin-cuentas-de-prueba.spec.ts`.

**Por qué así:** marca en la cuenta y no una lista de emails en el código (sirve para las cuentas
de personas y la maneja la admin, auditada); filtro dentro de la consulta, como el de la cuenta
suspendida (ADR-0024), para que la página salga entera; 404 y no un mensaje, porque para una
cuenta real lo de prueba no existe. Se descartó un ambiente aparte para probar.

**Queda abierto:** marcar en producción las cuentas de prueba existentes (`docs/STATUS.md`). Lo
que turnos de prueba ya sumaron a contadores de una cuenta real (puntualidad, completados,
cancelaciones) no se recalcula. Un turno ya asignado entre una cuenta real y una de prueba sigue
activo si después cambia la marca (lo resuelve la admin a mano). «Ver como» sigue de sólo
lectura para las cuentas marcadas.

**Después de la revisión** (pedido: Julieta, vía la revisión de la tanda): al sacarle la marca a
una cuenta, la identidad verificada «de prueba» se revoca en la misma llamada, antes de sacar la marca (vuelve a no
presentada, asentado como `revocar_identidad_de_prueba`); el cierre de un turno real ya no
levanta para el plan los completados de prueba sin contar (`mark_plan_usage_counted`); la página
pública de un turno de un comercio de prueba responde 404, como uno que no existe.
