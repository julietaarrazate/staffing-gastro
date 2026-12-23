# Landing: cómo funciona Oído, contado en cuadras y sin salir de la escena

**Pedido:** Julieta (2026-12-23). El diseñador marcó que al sacar el mapa (2026-12-21) se
había perdido la parte que explica cómo funciona. Julieta no quería el mapa viejo, pidió
referencias y probó en páginas privadas: tres mapas, el mapa con los dos lados, el mapa
adentro de la escena de Martín y, al final, tres maneras de contarlo. Eligió «Cuadras»:
«sí, pasá Cuadras a produ».

**Lo que pidió y manda acá:** que la explicación sea un pasaje de la animación que ya
estaba, para no alargar la página ni depender de que alguien adivine que las caras se
tocan; de blanco a negro, con el tomate sólo para acentos y el final; una sola familia de
botones, rectangular; y nada de una transición circular entre tarjetas cuadradas.

**Qué cambió**

- **El mensaje de Martín** va en una viñeta de chat, del mismo tamaño.
- **`Cuadras.tsx`** (nuevo): después de «¿Y ahora a quién llamás?», la tarjeta de Martín
  crece hasta ser la pantalla y Lucía, Julián y Diego vuelan a su esquina. Un número
  enorme cuenta los tres pasos: «1 mozo te falta hoy», «3 ya dijeron que pueden», «4
  cuadras y llega Lucía», «¡Oído!». Se cuenta solo; al tocar una cara, un turno o un paso,
  manda quien toca. No es un mapa a propósito: la app no sabe por qué calles viene la
  persona, sólo cuánto le falta.
- **El lado se elige ahí.** «Necesito personal» en blanco, «Quiero trabajar» en negro.
- **Tocar una cara del mosaico** ya no escribe la respuesta en tiza: baja hasta «Cuadras»
  y es esa persona la que viene. Se fueron la flecha, el ejemplo de Lucía y las otras
  cuatro personas que se podían tocar (sus fotos siguen).
- **Los dos lados** (`DosLados`, `Pasada`): sin pastilla. Pasan siete tarjetas de cada
  lado, primero las del elegido; el color y la frase cambian con el scroll cuando ya
  pasaron las del primero. Los colores se dieron vuelta (local en blanco, trabajo en
  negro) para usar el mismo código que «Cuadras». Al final quedan los dos botones.
- **En el celular, «Pedilo como lo dirías»** pasa a ir después de las tarjetas: antes
  cortaba «Cuadras» de lo que sigue.
- Los ejemplos se pusieron de acuerdo: se postulan 3 en todos lados (decía 4 en las
  tarjetas) y Julián está a 3 cuadras en los dos.

**Errores que aparecieron al probar, corregidos acá**

- En una compu, la caja del número gigante tapaba parte de «Quiero trabajar» y el toque no
  hacía nada.
- `/#trabajar` caía más abajo: el navegador salta antes de que la sección quede fija.
- En el celular, enfocar una cara con el teclado corría la página: la app reserva lugar
  abajo para su barra, y la landing no tiene barra. Ahora en la landing esa reserva va en 0.
- Dos tarjetas vecinas se rozaban 2 px a 1440×900: el arco ahora se ensancha también por eso.

**Lo que no lleva:** el cartel «Personas y turnos de ejemplo» del prototipo. Abril pidió el
2026-12-21 que la página no lo diga a la vista.

**Largo:** la landing pasa de 9,9 a 10,8 pantallas en la compu y de 9,8 a 10,6 en el celular.

**Pruebas:** la completa en la sesión y la revisión de otro agente; los números, en el PR.

**Sin probar:** un celular de verdad y Safari.
