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

**Lo que encontró la revisión (otro agente, 2026-12-28):** el apagado automático decidía
sobre una copia. Si la persona tocaba «Sí, 2 horas más» justo cuando vencía, el reloj
podía borrarle la ventana recién prendida mientras su pantalla decía «disponible hasta
las X». Ahora apaga con condición (sólo si sigue venciendo a la hora que vio), igual que
la pregunta; y prender, seguir y apagar a mano escriben sus cuatro datos en una sola
instrucción. Además, el aviso al teléfono vivía 30 minutos y podía llegar con una hora
que ya había pasado: ahora vive 10, menos que lo que falta para que se apague. Tres
pruebas nuevas; dos fallan con el código de antes y la tercera es un resguardo (ese
orden ya salía bien y lo dice su comentario). En la segunda vuelta de la revisión salió
uno más: guardar el perfil (la foto, la presentación) volvía a escribir «Disponible
ahora» con una copia leída un instante antes, y podía devolver una posición que el reloj
acababa de borrar. Ahora esos cuatro datos los escriben sólo quien prende o apaga y el
reloj; con su prueba, que falla con el código de antes.
