# El alta con Google desde un mismo wifi ya no se traba a la sexta persona (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de Acceso de ese día (hallazgo X7 de la lista privada).

**Qué pasaba:** el ingreso con Google admitía 10 pedidos por minuto por red, y un alta con Google
son dos pedidos (el primero pregunta el rol). Desde un mismo wifi entraban 5 cuentas nuevas por
minuto; la sexta veía «Demasiados intentos». Es el caso de un local que anota a su equipo o de
una charla, y en el alta con mail ya se había corregido el 2026-12-16.

**Qué cambió:** `backend/app/modules/identity/api/routes.py`: el tope de `/auth/google` pasa a
100 pedidos cada 10 minutos por red. Es el mismo total que antes, sin el corte por minuto. En
este camino no hay contraseña que calcular, y la firma del token se comprueba en el servidor con
las claves públicas de Google, que quedan guardadas (la ráfaga no sale a la red).

**A saber:** quien llegue al tope ahora puede esperar hasta 10 minutos; antes, como mucho 1.

**Pruebas:** `backend/tests/test_capacidad_del_alta.py`
(`test_el_alta_con_google_desde_una_misma_red_no_se_traba_a_la_sexta`: 12 altas seguidas pasan
y el pedido 101 se frena) fallaba con el tope de antes.

**De paso:** `docs/reference/SECURITY.md` decía que el alta con mail admite 5 por minuto; desde
el 2026-12-16 son 30 cada 10 minutos.
