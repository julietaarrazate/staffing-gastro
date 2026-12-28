# «Nueva contraseña» y «Confirmar email» tienen su título y no se indexan (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el P10 de la lista privada (repaso de la web pública, del 28/12).

**Qué pasaba:** a `/restablecer` y `/verificar-email` se llega con un enlace de un solo uso que
viene por mail. Las dos mostraban en la pestaña el título general del sitio, y la única señal para
los buscadores era `robots.txt`, que pide no recorrerlas.

**Qué cambió:** `frontend/app/restablecer/layout.tsx` y `frontend/app/verificar-email/layout.tsx`
(nuevos, como el de `/recuperar`): título propio («Elegir una contraseña nueva», «Confirmar tu
email») y `noindex, nofollow`.

**Pruebas:** `frontend/e2e/seo.spec.ts`, dos casos nuevos (fallan con el código de antes). El
archivo entero y los otros ocho que pasan por esas dos pantallas: 88 pasan, 5 salteadas.

**Hasta dónde llega** (lo precisó quien revisó el cambio): como `robots.txt` pide no recorrer esas
dos pantallas, un buscador que lo respeta no llega a leer el `noindex`. La marca vale para el que
las baja igual, y queda puesta por si algún día se sacan de `robots.txt`. No evita que un buscador
liste la dirección pelada si otro sitio la enlaza: para eso habría que dejar que las recorra, y un
robot sobre un enlace con clave podría gastarlo. Es una decisión aparte.

**No cambia:** la clave que viaja en la dirección del enlace (X10 de la lista privada) sigue
pendiente; esto no la toca.
