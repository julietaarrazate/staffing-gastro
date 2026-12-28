# «Disponible ahora» dura dos horas y pregunta antes de apagarse

**Pedido:** Abril (28/12), en la auditoría antes de la beta: que quien dice estar
disponible salga donde está en ese momento. Aprobó el dibujo «hoy / propuesta» número 8 y
sus tres decisiones (15 minutos antes pregunta; se puede seguir todas las veces que se
quiera; el cambio de texto legal, junto con los demás).

**Qué cambió:** la ventana de «Disponible ahora» pasa de 4 horas a 2
([ADR-0062](../adr/ADR-0062-disponible-ahora-dos-horas.md)). Quince minutos antes de que
se apague, a la persona le llega un aviso, «¿Seguís disponible?», y la tarjeta de su
Perfil pregunta lo mismo con dos salidas: «Sí, 2 horas más» y «Dejar de compartir».
Seguir es prenderlo de nuevo: lo toca la persona y se toma la posición de ese momento,
así que un comercio nunca mide desde un lugar de hace más de dos horas. Si nadie
contesta, se apaga solo, como antes. El aviso sale una sola vez por ventana.

**Lo que no entra todavía:** renovar la posición sola cada vez que se abre la app. La
página de Privacidad dice que se comparte «una sola posición», y cambiarla pide una
versión nueva de los textos legales, que se junta con las demás correcciones y va una
sola vez, vista por la abogada. `/privacidad` sigue diciendo «hasta 4 horas», que con 2
se sigue cumpliendo.

**Cómo se probó:** pruebas del servidor (dura dos horas y dice desde cuándo pregunta; no
pregunta recién prendido; pregunta una sola vez; seguir toma la posición nueva y vuelve
a preguntar; no pregunta a quien lo apagó o lo renovó mientras tanto) y de la pantalla
(pasa a preguntar sin pedirle nada al servidor; «Sí, 2 horas más» manda la posición de
ese momento; el texto apagado dice dos horas), en claro y en oscuro. Las pruebas nuevas
fallan con el código de antes.
