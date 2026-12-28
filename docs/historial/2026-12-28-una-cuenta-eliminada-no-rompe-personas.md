# Una cuenta eliminada no rompe «Personas» del panel (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de Administración (E6 de la lista privada) y se comprobó con una
prueba antes de tocar nada.

**Qué pasaba:** quien elimina su cuenta queda en la base con el nombre «Cuenta eliminada» y una
dirección que no existe (`baja-<id>@eliminada.invalid`). La respuesta de «Personas» exigía un
mail válido y esa dirección no lo es, a propósito. Desde la primera baja, la lista de Personas
daba error del servidor cada vez que esa cuenta caía en la página pedida (con el filtro «Todos»,
siempre), y la ficha de esa cuenta también. «Reintentar» no lo arreglaba.

**Qué cambió:**

- El servidor devuelve la dirección tal como está guardada, sin volver a validarla
  (`backend/app/modules/admin/api/schemas.py`, `AdminUserResponse`).
- La ficha de una cuenta eliminada lo dice («Esta persona eliminó su cuenta. Ya no se puede
  reactivar ni cambiar.») y no ofrece «Reactivar», «Confirmar email», «Ver como esta persona»,
  «Hacer admin» ni la marca de prueba: el servidor ya contestaba «no existe» a todas. Tampoco
  muestra «Email sin confirmar» (`frontend/app/admin/personas/[id]/page.tsx`).

**Lo que encontró el revisor, ya corregido.** Con la ficha a la vista se abrían dos caminos que
antes tapaba el error:

- La ficha de un **comercio** eliminado ofrecía «Registrar compromiso» y el servidor lo aceptaba:
  volvía a crear la suscripción que la baja había borrado, y ese compromiso entraba en los
  números del panel. Ahora la ficha no muestra el bloque «Plan» y el servidor contesta «no
  existe» (`AdminService._company_subscription`).
- En la lista de Personas, la cuenta eliminada figuraba con «Email sin confirmar» y salía en el
  filtro «Sin confirmar». Ya no (`frontend/app/admin/personas/page.tsx`,
  `SqlAlchemyUserRepository.list_all`).

**Pruebas:** `backend/tests/test_admin_personas.py` (tres casos nuevos: lista y ficha con una
cuenta eliminada, el compromiso de pago de un comercio eliminado y el filtro «sin confirmar»;
los tres fallaban con el código de antes) y `frontend/e2e/admin-personas.spec.ts` (la ficha de
una cuenta eliminada, con capturas en claro y oscuro, en teléfono y en compu; la de un comercio
eliminado; la fila de la lista).

**Queda abierto:** el resto de lo que encontró ese repaso (motivo al suspender, deshacer «Hacer
admin», corregir un nombre desde el panel) está en la lista privada; nada de eso frena la apertura.
