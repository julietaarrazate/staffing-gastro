# Buscador de direcciones: se busca al tocar «Buscar», con el barrio y sólo Capital

**Pedido:** Abril (28/12), en la auditoría antes de la beta: que el comercio cargue bien
la dirección antes de pedir gente. Aprobó el dibujo «hoy / propuesta» número 9, pidió
que se vea el barrio y que por ahora sólo muestre Capital, porque la beta abre ahí.

**Qué cambió:** en el alta y en la edición del comercio, el buscador ya no busca solo
mientras se escribe. Se escribe la calle con la altura y se toca «Buscar» (o la tecla
«Buscar» del teclado del teléfono). Salen hasta tres direcciones, sin repetir: la calle
con su altura arriba y el barrio abajo, y eso es lo que queda guardado («Thames 1810» y
«Palermo, CABA»), en vez del renglón largo de antes. Sólo ofrece direcciones de Capital;
si no encuentra, lo dice y recuerda las otras dos salidas, que siguen estando: «Usar mi
ubicación actual» y cargarla a mano.

**Por qué:** el servicio gratuito que usamos no permite sugerir a cada tecla. Lo
estábamos haciendo, y si nos cortaban nadie iba a encontrar su dirección. Además, si el
servicio tarda más de 8 segundos ahora se corta y se ofrece la carga a mano, en vez de
quedar esperando.

**Lo que no entra todavía:** pasar al servicio oficial de direcciones (Georef), que
estaba en el dibujo. Cambiar de proveedor obliga a nombrarlo en la página de Privacidad,
así que va con la próxima versión de los textos legales
([ADR-0006](../adr/ADR-0006-alta-de-local-desde-el-mapa.md), actualización del 28/12).

**Cómo se probó:** pruebas de pantalla (escribir no manda ningún pedido; «Buscar» y la
tecla mandan uno solo y no guardan el perfil; el pedido va acotado a Capital; se
descarta lo de afuera y lo repetido; como mucho tres; el barrio se ve y se guarda; el
mensaje de «no la encontramos», en claro y en oscuro) y unitarias (cómo se arma la calle,
cómo se elige el barrio, el tiempo máximo). Fallan con el código de antes.
