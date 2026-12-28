# Un carácter nulo pegado en un texto ya no da error del servidor (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el S12 de la lista privada (repaso de soporte, reseñas y avisos), que estaba «sin
comprobar».

**Qué pasaba:** la base real no guarda el carácter nulo dentro de un texto. Es un carácter que no
se ve y que puede venir al copiar y pegar desde otro programa. Se comprobó contra Postgres: una
consulta a soporte con ese carácter en el asunto terminaba en un error del servidor; con el
carácter en el cuerpo era peor, porque **la consulta quedaba creada sin su mensaje** (se guardan en
dos pasos y fallaba el segundo). Lo mismo valía para cualquier otro texto de la app. Las pruebas
comunes no lo veían porque corren con otra base, que sí lo guarda.

**Qué cambió:**

- `backend/app/core/caracter_nulo.py` (nuevo): `CaracterNuloMiddleware` lo rechaza en la entrada,
  para toda la app, con un 422 que dice «Ese texto trae un carácter que no se puede guardar.
  Escribilo de nuevo, sin copiar y pegar.». Mira la dirección (`?q=%00`) y cualquier cuerpo JSON
  (el carácter crudo o escapado). El texto «\u0000» escrito tal cual, con sus seis letras, no es un
  carácter nulo y se guarda como se escribió. Como se rechaza antes de llegar a la ruta, no queda
  nada a medias.
- `backend/app/main.py`: el middleware queda más adentro que el tope de tamaño (lo que junta ya
  pasó por ese tope). Además, `handle_data_error` es la red para lo que llegue a la base por un
  camino que el middleware no mira (un formulario, un encabezado): contesta el mismo 422. Cualquier
  otro error de datos sigue siendo un error del servidor.
- `docs/reference/MAPA_DEL_CODIGO.md`: fila nueva.

**Pruebas:** `backend/tests/test_caracter_nulo.py`, 14 casos (13 valen en las dos bases y uno,
el de la red, sólo contra Postgres). Con el código de antes, las de soporte fallaban: error del
servidor contra Postgres, y contra la otra base el texto se guardaba. El servidor completo contra
Postgres se corrió después del cambio (el resultado está en el PR).

**Queda para después** (anotado en la lista privada): una consulta a soporte se guarda en dos pasos
(la consulta y su primer mensaje); si el segundo falla por cualquier otro motivo, la consulta queda
sin mensaje. Es raro, y conviene guardarlas juntas.
