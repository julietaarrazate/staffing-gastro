# «Editar perfil» de quien trabaja, como la ve el comercio (#976)

Pedido: Julieta (2026-12-27), sobre los dibujos aprobados de la segunda versión.

## Qué cambió

- La pantalla abre con el bloque negro («Así te ve el comercio»): foto con su cámara, nombre, zona, identidad verificada y reputación, turnos y años. Quien recién empieza ve «Nuevo en Oído», sin ceros.
- Una lista «Tu ficha», un renglón por parte; lo que falta lleva «+» y un punto tomate. «Disponible» con su llave en verde.
- La zona se elige tocando una lista con buscador (`ElegirZona`); los años, con «−» y «+»; los puestos, con el cuadradito de su oficio.
- El guardado por partes, los borradores y los avisos no cambiaron. La foto entra en la misma fila de guardados.

## Por qué así

- Todo lo del bloque sale de `GET /workers/me/profile` y de la sesión, y es lo que la ficha pública muestra: no hay pedidos nuevos.
- `LocationPicker` queda igual para las otras pantallas; la lógica común salió a `useUbicacion`.

## Después de la revisión

La cruz de cada parte queda arriba al deslizar; la foto avisa sólo por la última elegida; los años se recortan al escribir; buscar y «Usar mi ubicación» ya no dejan la lista vacía; los rótulos de las cifras no se pegan con la letra grande (`piezas.module.css`, compartida con el evento). Se sacó CSS y código que quedó sin uso.

## Tercera vuelta y opción D, el mismo día

Pedido: Julieta. El aspecto pasó al estilo del almanaque y quedó la opción D:
íconos negros, la lista dentro de una tarjeta y los rótulos en mayúsculas chicas.
El porqué está en [la entrada del evento](./2026-12-27-evento-hecho-a-mano.md).
En el teléfono la ficha usa renglones un poco más juntos para entrar sin
desplazar.

Más tarde los íconos pasaron a gris claro, con el oficio elegido en tomate, y en
la compu las dos columnas arrancan a la misma altura.
