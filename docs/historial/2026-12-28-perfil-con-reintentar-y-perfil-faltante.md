# «Perfil»: si falla la carga se puede reintentar, y quien no tiene perfil ve cómo completarlo (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el W9 de la lista privada (repaso de «Quien trabaja»).

**Qué pasaba:** en «Perfil» de quien trabaja, si la carga fallaba salía un cartel rojo sin
«Reintentar»: había que salir y volver a entrar. Y a quien todavía no había completado su perfil
le salía ese mismo cartel rojo («Todavía no creaste tu perfil de trabajador»), como si fuera una
falla, sin un botón para completarlo.

**Qué cambió** (`frontend/components/worker/PerfilTrabajador.tsx`):

- El aviso de error trae «Reintentar», que vuelve a pedir el perfil.
- Cuando el servidor contesta que todavía no hay perfil, en vez del cartel rojo va el mismo
  cartel que ya usan Inicio, Buscar y Turnos («Te falta completar tu perfil» → «Completar mi
  perfil»), que lleva a la bienvenida y vuelve a «Perfil». Con el formulario de verificación a
  la vista el botón va quieto, para que la pantalla siga con una sola acción en tomate.

- Sin ese formulario (identidad en revisión o ya verificada) el cartel es la acción y «Estoy
  disponible ahora» va quieta: el revisor encontró que quedaban las dos en tomate.
- «Reintentar» vuelve a pedir también las ganancias, si no habían llegado.

**Pruebas:** `frontend/e2e/perfil-suave.spec.ts`, cinco casos nuevos (reintentar; el cartel en
claro y en oscuro, en teléfono y en compu; sin perfil con la identidad en revisión y con la
identidad verificada). Con el código de antes no había «Reintentar» ni cartel.
