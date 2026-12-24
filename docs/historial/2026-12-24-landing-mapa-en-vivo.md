# Landing: cómo funciona Oído, en un mapa en vivo

**Pedido:** Julieta (2026-12-23 y 24). El diseñador marcó que al sacar el mapa (2026-12-21)
se había perdido la parte que explica cómo funciona. Julieta no quería el mapa viejo, pidió
referencias y probó en páginas privadas: tres mapas, el mapa con los dos lados, el mapa
adentro de la escena de Martín, «Cuadras» y «Manzanas» (un plano dibujado). Manzanas llegó a
este PR y la descartó: «Siento que hay algo que queda como muy dibujado y podría parecer
mejor que sea como un maps de verdad. Como alguien yendo». Entre la vista tipo GPS y la de
arriba, eligió la de arriba. Ni Cuadras ni Manzanas salieron a la web.

**Lo que pidió y manda acá:** mapa blanco, no crema, y en oscuro al pasar a «Quiero
trabajar»; que la explicación sea un pasaje de la animación que ya estaba, para no alargar
la página ni depender de que alguien adivine que las caras se tocan; que la tarjeta se
achique y vuelva a crecer como tarjeta, nunca como un círculo, y que al cambiar de lado haga
lo mismo al revés; el tomate sólo para acentos y el final; una sola familia de botones,
rectangular.

**Qué cambió**

- **El mensaje de Martín** va en una viñeta de chat, del mismo tamaño.
- **`MapaEnVivo.tsx`** (nuevo): después de «¿Y ahora a quién llamás?», la tarjeta de Martín
  crece hasta ser un mapa de Palermo, y Lucía, Julián y Diego vuelan cada uno a su esquina.
  Se escribe el pedido, se postulan, se elige a Lucía, avisa «¡Oído!» y camina por la calle
  hasta tu bar mientras bajan los minutos. Se cuenta solo; al tocar una cara, un turno o un
  paso, manda quien toca.
- **Del otro lado,** en el mapa están los turnos con lo que pagan, y el que camina sos «Vos».
- **El lado se elige ahí.** «Necesito personal» en blanco, «Quiero trabajar» en negro.
- **Tocar una cara del mosaico** ya no escribe la respuesta en tiza: baja hasta el mapa y es
  esa persona la que viene. Se fueron la flecha, el ejemplo de Lucía y las otras cuatro
  personas que se podían tocar (sus fotos siguen).
- **Los dos lados** (`DosLados`, `Pasada`): sin pastilla. Pasan siete tarjetas de cada
  lado, primero las del elegido; el color y la frase cambian con el scroll cuando ya
  pasaron las del primero. Los colores se dieron vuelta (local en blanco, trabajo en
  negro) para usar el mismo código que el mapa. Al final quedan los dos botones.
- **En el celular, «Pedilo como lo dirías»** pasa a ir después de las tarjetas: antes
  cortaba el plano de lo que sigue.
- Los ejemplos se pusieron de acuerdo: se postulan 3 en todos lados (decía 4 en las
  tarjetas), los turnos del mapa son de hoy y los metros, los minutos y la hora de llegada
  salen de los caminos dibujados. `mapa.test.ts` controla que coincidan.

**El mapa**

- Se dibuja en el teléfono, en un solo `canvas`. No es Google Maps ni le pide nada a otro
  servicio: las calles, plazas, edificios y comercios van en `barrio.json` (46 KB, 18
  comprimido), que se baja recién cuando la escena está por verse. Si no baja, o el
  navegador no da el `canvas`, las caras, los pines y el panel cuentan lo mismo.
- **Los datos son de OpenStreetMap** y su licencia obliga a decirlo: el crédito «Mapa ©
  OpenStreetMap, OpenMapTiles», con sus links, no se puede sacar ni tapar.
- Para rehacerlo o cambiar de barrio: se bajan las teselas vectoriales de OpenFreeMap a
  zoom 14, se pasan a unidades de 0,719 m desde la esquina de «Tu bar» (−34,5886,
  −58,4304) y se guardan `calles`, `avenidas`, `parques`, `edificios`, `nombres` y
  `lugares`. Los caminos de `CAMINOS` tienen que ir por esas calles: lo controla la prueba.

**Diferencia con la app, avisada a Julieta:** la app hoy muestra «va en camino» con una línea
recta y los minutos aproximados, porque no sabe por qué calles viene la persona. En la
landing es un ejemplo. Conviene acercar la app a este mapa más adelante.

**Errores que aparecieron al probar, corregidos acá**

- `/#trabajar` caía más abajo: el navegador salta antes de que la sección quede fija.
- En el celular, enfocar una cara con el teclado corría la página: la app reserva lugar
  abajo para su barra, y la landing no tiene barra. Ahora en la landing esa reserva va en 0.
- Con «reducir movimiento», tocar a Lucía en el mosaico mientras se miraba «Quiero
  trabajar» elegía un turno: ahora vuelve al lado del local con ella. Lo encontró la revisión.
- Volviendo con Shift+Tab desde las tarjetas, el foco quedaba en un botón que no se veía.
  También lo encontró la revisión.
- Dos tarjetas vecinas se rozaban 2 px a 1440×900: el arco ahora se ensancha también por eso.
- En las pantallas chicas, el aviso, el crédito y los nombres de los bares se pisaban: el
  encuadre ahora deja el lugar justo para cada uno, medido con lo que dice el aviso.

- Con el teclado, la historia seguía sola y cambiaba el panel debajo de lo que se estaba por
  elegir: ahora espera. Con «reducir movimiento», elegir a alguien antes de que el mapa
  llegara a la mitad de la pantalla se borraba al seguir bajando. Y el turno de mozo en
  Bodegón El Remanso tenía un horario en el mapa y otro en las tarjetas. Los tres los
  encontró la revisión.
- Entrando por `/#trabajar`, si el foco llegaba al panel apenas se volvía a «Necesito
  personal», el pedido quedaba en blanco. Y a los postulados que no se eligieron casi no se
  los leía (1,7:1): ahora se apaga la foto, no la letra. También de la revisión.

**Los minutos:** la landing no promete en cuánto se cubre un turno (2026-11-18), y sigue así.
Los del mapa son otra cosa, lo que tarda en llegar quien ya se eligió, y los pidió Julieta:
«cómo ir o cuánto tardas en ir al lugar». La prueba permite minutos sólo adentro del mapa.

**Lo que no lleva:** el cartel «Personas y turnos de ejemplo» del prototipo. Abril pidió el
2026-12-21 que la página no lo diga a la vista.

**Largo:** la landing pasa de 9,9 a 10,8 pantallas en la compu y de 9,8 a 10,6 en el celular.

**Pruebas:** la completa en la sesión y la revisión de otro agente; los números, en el PR.

**Sin probar:** un celular de verdad y Safari.
