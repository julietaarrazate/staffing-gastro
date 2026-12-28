# Tocar dos veces el enlace de confirmación ya no dice «inválido o venció» (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de Acceso de ese día (hallazgo X4 de la lista privada).

**Qué pasaba:** el enlace de confirmación tocado dos veces (o abierto antes por un filtro de
correo) contestaba «Enlace inválido o vencido» con el mail ya confirmado. La pantalla ofrecía
pedir otro mail, que nunca llegaba: a una cuenta confirmada no se le reenvía.

**Qué cambió:** `IdentityService.verify_email`
(`backend/app/modules/identity/application/services.py`): si el enlace está vencido o ya se
usó **y la cuenta ya está confirmada**, contesta bien y no hace nada (ni otra bienvenida). La
pantalla muestra «Listo, tu email quedó confirmado», que es cierto.

**A saber (para confirmar al aprobar el PR):** es un cambio chico en una regla de acceso. El
enlace sigue siendo de un solo uso: gastado o vencido no confirma una cuenta sin confirmar, un
enlace que no existe sigue dando el mismo error, y esta ruta no abre sesión. Lo único que cambia
es que quien tiene un enlace verdadero de una cuenta ya confirmada deja de ver un error.

**Pruebas:** `backend/tests/test_email_verification.py`: dos fallaban con el código de antes
(tocar dos veces; vencido con la cuenta confirmada) y una cuida que no se pase de largo (un
enlace gastado no confirma una cuenta sin confirmar).

**Queda abierto:**

- La pantalla dice «quedó confirmado» y no «ya estaba confirmado»; y si falla la conexión
  muestra lo mismo que con un enlace malo, sin «Reintentar» (`frontend/app/verificar-email/page.tsx`).
- Ya pasaba antes: dos pedidos a la vez con el mismo enlace válido podrían mandar dos
  bienvenidas (se lee y se escribe sin condición). Visto en el código, sin probar.
- Cuando exista «Corregir el mail» (X1), los enlaces de la dirección anterior tienen que borrarse
  y no sólo marcarse como usados: si no, a quien recibió el mail equivocado le diría «confirmado».
