# Una cuenta eliminada no rompe «Personas» del panel (#PR)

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

**Pruebas:** `backend/tests/test_admin_personas.py` (un caso nuevo: lista y ficha con una cuenta
eliminada; fallaba con el código de antes) y `frontend/e2e/admin-personas.spec.ts` (la ficha de
una cuenta eliminada, con capturas en claro y oscuro, en teléfono y en compu).

**Queda abierto:** el resto de lo que encontró ese repaso (motivo al suspender, deshacer «Hacer
admin», corregir un nombre desde el panel) está en la lista privada; nada de eso frena la apertura.
