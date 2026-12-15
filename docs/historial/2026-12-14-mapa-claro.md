# El mapa en la versión clara: gris claro, calles blancas, plazas verdes (#861)

**Pedido:** Abril, 2026-12-14, con una captura de referencia: «el mapa en
versión clara que sea este color, este estilo» (el mapa claro de siempre de un
teléfono).

**Qué cambió:**

- `frontend/lib/map/style.ts`: paleta nueva `DIA`. Suelo gris muy claro
  (`#f0f1f3`), calles y avenidas blancas, autopistas en azul grisáceo, plazas
  verdes y agua celeste, con los rótulos en gris. El recoloreo por familia de
  capa que ya pintaba la noche ahora recibe la paleta, y de él salen las dos
  versiones (`estiloDeDia`, `estiloDeNoche`).
- `frontend/components/map/MapView.tsx`: de día el mapa también se construye
  con su estilo ya pintado (antes se le pasaba la dirección de CARTO tal
  cual). Si el estilo no se puede bajar, sigue como antes: se pasa la
  dirección y el mapa avisa que no cargó.
- `frontend/app/globals.css`: el mapa chico (`--mapa-*`) usa los mismos
  colores.
- Pruebas: `lib/map/style.test.ts` (paleta de día, contraste de los rótulos)
  y `components/map/MapView.children.test.tsx` al día.

**Por qué así:**

- **Antes** se mostraba CARTO Voyager sin tocar: suelo crema y avenidas
  amarillas, que con la piel «Pase» (negro, papel y tomate) quedaba de otra
  familia. En el mapa chico, el crema y el amarillo los había elegido Julieta
  el 2026-11-19; este pedido de Abril los reemplaza.
- **Recolorear y no cambiar de proveedor:** mismas capas, mismos mosaicos y
  sin clave; sólo cambia la pintura. La noche no se toca.
- **Avenidas blancas:** se distinguen por el ancho, como en la referencia;
  el único color fuerte del mapa queda para los pines.

**Queda abierto:**

- Verlo en un celular real, a pleno sol.
- La noche del mapa grande sigue en azul noche y la del mapa chico en gris:
  son dos familias; si se quiere, se unifican.
