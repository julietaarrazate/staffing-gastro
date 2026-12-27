# «Editar perfil» de quien trabaja, como la ve el comercio (#PR)

Pedido: Julieta (2026-12-27), sobre los dibujos aprobados de la segunda versión.

## Qué cambió

- La pantalla abre con el bloque negro («Así te ve el comercio»): foto con su cámara, nombre, zona, identidad verificada y reputación, turnos y años. Quien recién empieza ve «Nuevo en Oído», sin ceros.
- Una tarjeta por parte; lo que falta es un hueco punteado con un punto tomate. «Disponible» en verde.
- La zona se elige tocando una lista con buscador (`ElegirZona`); los años, con «−» y «+»; los puestos, con el cuadradito de su oficio.
- El guardado por partes, los borradores y los avisos no cambiaron. La foto entra en la misma fila de guardados.

## Por qué así

- Todo lo del bloque sale de `GET /workers/me/profile` y de la sesión, y es lo que la ficha pública muestra: no hay pedidos nuevos.
- `LocationPicker` queda igual para las otras pantallas; la lógica común salió a `useUbicacion`.

## Queda abierto

- Con 320 px y la letra al doble, los rótulos de las tres cifras quedan pegados (pieza compartida `Cifra`).
