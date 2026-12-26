# ADR-0058 — La barra de arriba es negra y lisa en todos los anchos; en el celular ya no es una píldora

**Estado:** aceptado · **Fecha:** 2026-12-26 · **Pedido:** Julieta («¿de qué sirve la píldora
ahí? … No cumple ninguna función»).

Cambia, sólo para el celular, la forma de la barra de arriba que venía de
[ADR-0032](./ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md): una píldora flotante sobre una franja
del color del papel. Desde [ADR-0039](./ADR-0039-adentro-pase.md) la barra
ya era negra y lisa de 768 px para arriba; en el celular había quedado la píldora.

## Contexto

En el celular la barra de arriba sólo la ve quien administra: quien trabaja y el comercio
navegan con la barra de abajo. En tema claro, la píldora blanca del logo flotaba sobre una
franja clara y enseguida venía el negro de la pantalla. Julieta lo vio en su teléfono: «queda
como cortado». En oscuro no se notaba. Se le mostraron dos salidas: pintar la franja de negro
y dejar la píldora, o sacar la píldora.

## Decisión

La barra de arriba es la misma en todos los anchos: negra, lisa, pegada arriba, con el logo y
la campanita directo sobre el negro. No hay píldora ni franja. Mide lo mismo que antes
(64 px más la zona segura), así que `--chrome-top` no cambia y nada de lo que se pega debajo
se mueve.

Sigue el criterio de botones del 2026-12-26: la píldora queda sólo para la etiqueta que no se
toca.

## Consecuencias

- Una regla menos en `globals.css`: se borró el bloque de la píldora del celular y su
  `::before`.
- El desplegable de avisos cuelga de una barra negra en todos los anchos; sus textos llevan
  color propio para no heredar el blanco de la barra.
- Lo cuida `frontend/e2e/admin-suave.spec.ts`.
- Queda para mirar aparte: con mouse y en tema claro, el fondo que aparece al pasar por
  encima de la campanita, de «Salir» o de una pestaña podría quedar claro con la letra blanca.
  Es anterior a este cambio y no está comprobado en pantalla.
