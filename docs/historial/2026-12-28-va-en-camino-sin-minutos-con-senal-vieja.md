# «Va en camino» no promete minutos con una señal vieja (#983)

**Pedido:** Abril (2026-12-28): repasar todo lo que tenga que ver con geolocalización antes de la
beta y arreglar lo que se pueda. Es el GEO6 de la lista privada.

**Qué pasaba:** quien viaja avisa su posición cada minuto, y sólo con «Mis turnos» abierto. Con el
teléfono en el bolsillo deja de avisar. El comercio seguía leyendo «~12 min», calculado sobre la
última posición, tuviera un minuto o media hora. El «hace 25 min» estaba, en letra chica al lado.

**Qué cambió:** `frontend/components/employer/EnRouteMap.tsx`: con la última señal de hace más de
cinco minutos, los minutos no se muestran y el renglón dice «Sin señal desde hace 25 min. Estaba a
6,0 km.». El mapa sigue mostrando dónde estaba. La tarjeta lleva su propio reloj (cada 30
segundos), para que la señal envejezca también si el panel no trae nada nuevo (sin red, por
ejemplo).

**Límite conocido:** la edad de la señal se mide con la hora del dispositivo del comercio. Con el
reloj más de cinco minutos adelantado se leería «Sin señal» siempre. Es el mismo límite que ya
tenía el «hace N».

**Pruebas:** `frontend/e2e/en-camino-encuadre.spec.ts`, tres casos nuevos: señal de hace 12
minutos (sin minutos, con «Sin señal»), señal de hace 1 minuto (con minutos) y la señal que
envejece sola a los 6 minutos.
