# Identidad: la cola aguanta un pico y el nombre verificado queda fijo (#890)

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): cerrar lo máximo posible antes de la beta, con todo en plan gratis.
Es la tanda 5 de esa revisión.

**Qué cambió:**

- **La cola de verificación llega por páginas** (50 por vez, tope 100) y **pone primero a quien
  ya se postuló a un turno**: esa persona no puede ser elegida hasta que alguien revise su
  identidad. Después, por orden de llegada. Se puede filtrar por personas o comercios y dice
  cuántas esperan. Antes traía la cola entera en una sola respuesta y sin orden de urgencia.
  `GET /identity/claims/pending` (`limit`, `offset`, `kind`, total en `X-Total-Count`) y
  `GET /identity/claims/pending/summary`; pantalla en
  `frontend/components/admin/IdentityReviewQueue.tsx` (pestañas, «Ver más», etiqueta «Se postuló
  a un turno»). El contador del menú de la admin usa el resumen, no el largo de una página.
- **Un mail por día a la admin con el tamaño de la cola**, a las 9 de Argentina: cuántas
  esperan, cuántas tienen una postulación y desde cuándo espera la más vieja. Sin nombres ni
  mails de nadie. Con la cola vacía no sale. Es un chequeo más del planificador
  (`verification/infrastructure/queue_digest.py`, registrado en `app/main.py`); la tabla
  `daily_notices` hace que salga una sola vez por día aunque el backend se reinicie.
- **Con la identidad verificada, o mientras se revisa, la persona ya no cambia su nombre sola**
  (`PATCH /auth/me` responde 409 con un mensaje claro; tras un rechazo vuelve a poder). Lo corrige la admin, con motivo:
  `PUT /admin/users/{id}/name`. La aprobación deja guardado con qué nombre se verificó
  (`identity_claims.verified_name`): los documentos se borran al decidir (ADR-0021), así que es
  el único rastro. Para las identidades ya aprobadas, la migración 0071 toma el nombre de hoy.
- **Segunda barrera:** si el nombre cambió por otra vía mientras la admin miraba el documento,
  aprobar no se aplica (409, «revisalo de nuevo»): la cola manda el nombre que mostró, igual que
  ya mandaba la fecha del envío.

Pruebas: `backend/tests/test_cola_de_identidad.py` y
`frontend/components/admin/IdentityReviewQueue.test.tsx`.

**Por qué así:**

- **Prioridad = postulación pendiente, no «turno asignado»:** sin identidad verificada nadie
  queda asignado (verificación obligatoria), así que lo que espera es la postulación.
- **El aviso es uno por día y no uno por envío:** el cupo gratis es de 100 mails diarios
  (#887) y con un pico de altas un mail por documento se lo comería. Va con prioridad
  «importante»: si el cupo está justo, sigue saliendo cuando la bienvenida ya se cortó.
- **El sello del comercio no fija el nombre de la cuenta:** se verifica el negocio (su
  constancia), no a quien abrió la cuenta.
- **El botón para que la admin corrija un nombre desde la ficha queda para la tanda 9**, junto
  con el registro de acciones de admin; hoy el motivo queda en el log del servidor. Hasta
  entonces la corrección se hace llamando a la API.
- **Cambiar la foto después de verificar se deja como está:** la foto no es parte de lo que se
  verifica y bloquearla le sacaría a la gente algo que usa.

**Queda afuera (necesita una decisión de producto):** el plazo de revisión que se le promete a
la persona y qué pasa si se vence.
