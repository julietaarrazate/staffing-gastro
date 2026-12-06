# «Algo salió mal» al cambiar de pestaña: la app recarga sola (#PR)

**Pedido:** Julieta, 2026-12-06: entrando con «Explorar sin cuenta» desde la app instalada, la
pestaña Chats (y Publicar turno) mostraba «Algo salió mal» y no salía de ahí. «Si hay algo mal
arreglalo».

**Qué cambió:** si una pantalla se rompe porque no llegó su código, la app se recarga sola una
vez y la pantalla aparece; «Probar de nuevo» también recarga. Si no hay conexión, recarga una
sola vez (a lo sumo una cada 30 s) y no entra en loop. `frontend/lib/recarga-por-error.ts` (+
test), `frontend/app/error.tsx`, `frontend/app/global-error.tsx`,
`frontend/e2e/error-de-carga-recarga.spec.ts`; entrada en `docs/BUGS.md`.

**Por qué así:** los registros de Render del 6/12 19:40 (hora AR) muestran al invitado
trabajador recorriendo Inicio, Turnos y Perfil con todo en 200, y ningún pedido a `/chats`: la
pestaña se rompió antes de hablar con el servidor, al bajar su código. Con la carga del código
cortada, el spec reproduce exactamente la captura (barra del trabajador, «Algo salió mal»); con el
arreglo pasa. `reset()` redibuja pero no vuelve a pedir el código, por eso quedaba trabada. Se
descartó tocar el caché del HTML o el `ActualizadorVersion`: no hay evidencia de que fallen, y la
recarga cubre las dos causas (señal floja y deploy).

**Queda abierto:** nada.
