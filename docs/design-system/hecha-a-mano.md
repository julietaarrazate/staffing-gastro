# Hecha a mano, no una planilla

Criterio para toda pantalla de Oído. Lo pidió Julieta el 2026-12-26, después de
ver el almanaque de vencimientos al lado del resto de la app: que cada pantalla
«se sienta como hecha a mano, y que no se sienta como una planilla con campos,
como si fuese un form».

Leelo antes de crear una pantalla o de tocar una que pida datos, y antes de
revisar un cambio de pantalla. Si la tarea no toca pantallas, no hace falta.

## Para quién se diseña

Quien usa Oído está apurado y con una mano: la dueña de un bar un sábado a las
19 que se quedó sin bachero, alguien que busca un turno desde el colectivo.
Ninguno va a leer una pantalla entera antes de empezar. La misión es cubrir un
turno en menos de 10 minutos: cada campo de más es tiempo que se pierde y cada
duda es alguien que abandona.

Una planilla (muchos campos uno abajo del otro y un «Guardar» al final) falla
por tres lados. Obliga a entender todo antes de tocar algo. Se deja a medias. Y
se ve igual a cualquier sistema hecho en serie, que es lo contrario de la
confianza que Oído necesita de las dos partes. Lo que se busca lo dijo Julieta:
que al ver algo uno diga «esto se usa de esta manera», casi sin explicación.

## Las preguntas, en este orden

Contestalas antes de dibujar. Si una respuesta cambia la pantalla, eso es el
diseño.

1. **¿Qué es lo único que esta pantalla pide ahora?** Si pide varias cosas,
   van de a una. Cuando hay un orden natural, en pasos cortos (publicar un
   turno, la bienvenida). Cuando se edita algo que ya existe, en partes que se
   abren de a una, cada una con su «Guardar».
2. **¿Qué de esto ya lo sabemos?** No se pregunta lo que se puede traer: el
   local, la zona, lo último que la persona eligió. Un valor ya puesto que se
   corrige rinde más que un campo vacío.
3. **¿Se puede elegir tocando en vez de escribir?** Las opciones más usadas
   van como botones, con un «Ver todos» para el resto; las cantidades chicas,
   con − y +. Escribir queda para lo que sólo se puede escribir.
4. **¿Qué gesto ya enseñó el teléfono para esto?** Ver «Gestos».
5. **¿Cómo contesta lo que toco?** Todo lo que se toca responde en el momento:
   se hunde, se marca, avanza. Sin respuesta, la persona toca dos veces. Las
   reglas del movimiento están en [`motion.md`](./motion.md): una animación
   confirma una acción o muestra un cambio, nunca decora.
6. **¿Qué pasa si me voy a la mitad?** Lo escrito no se pierde y al volver
   está donde quedó (el modelo es `frontend/lib/borrador-turno.ts`).
7. **¿Dónde está el detalle propio?** Como mucho uno por pantalla, y sólo si
   cuenta algo: la hoja del almanaque que se despega y deja ver el dorso
   tomate dice «esto es un almanaque y se hojea». Si no hay un detalle
   honesto, no se inventa.

## Gestos

Tres reglas, cada una con su motivo:

1. **Sólo donde el teléfono ya lo enseñó:** pasar de hoja en un calendario,
   tirar de una lista, bajar una hoja para cerrarla. Un gesto inventado hay
   que explicarlo, y lo que hay que explicar no va.
2. **Siempre queda a la vista un botón que hace lo mismo.** El gesto es un
   atajo: no todas las personas lo descubren ni todas pueden hacerlo.
3. **El gesto recorre o acomoda; nunca decide algo que no se puede deshacer.**
   Deslizar recorre los turnos; postularse es un botón (Julieta, 2026-09-26,
   `frontend/components/worker/SwipeDeck.tsx`).

Cuando un gesto mueve algo que ya tiene su animación, el dedo mueve esa misma
animación. No se escribe otra más simple para el arrastre: en el almanaque, el
dedo lleva el mismo pliegue de la hoja que disparan las flechas.

El «tirar para actualizar» del navegador está apagado a propósito
(`overscroll-behavior-y: contain` en `globals.css`) porque recargaba toda la
app. Si se suma, es uno propio que sólo vuelve a pedir la lista.

## Cómo se llama cada cosa

Sirve para pedirlo y para buscarlo. Entre paréntesis va el nombre en inglés,
que es como aparece en la documentación y en los glosarios de diseño.

| Nombre | Qué es | Dónde está o cuándo va |
|---|---|---|
| Hoja que sube (*bottom sheet*) | Panel que aparece desde abajo, con su X, y que también se cierra tirándolo | `frontend/components/ui/Sheet.tsx`. Para una tarea corta sin salir de la pantalla |
| Pasos (*wizard*) | Una pregunta por pantalla | Publicar turno (`app/shifts/new`) y la bienvenida |
| Partes que se abren | Una lista con lo ya cargado; cada renglón abre sólo lo suyo | Para editar algo que ya existe |
| Pliegue de la hoja (*page curl*) | La hoja se despega desde una esquina y deja ver el dorso | Almanaque de «Servicios» |
| Deslizar (*swipe*) | Pasar de una cosa a la siguiente con el dedo | «Descubrir rápido», el almanaque |
| Tirar para actualizar (*pull to refresh*) | Bajar una lista para volver a pedirla | Hoy apagado; ver «Gestos» |
| Botón que contesta (*press feedback*) | Se hunde al tocarlo y avisa cuando terminó | Todo botón que decide algo |
| Menos y más (*stepper*) | Una cantidad con − y +, sin teclado | Cantidades chicas |
| Esquina de botón | 12 px (`--radius-relieve`) | Todo lo que se toca y tiene texto |
| Píldora | Bordes del todo redondos | Sólo la etiqueta que no se toca |
| Estado vacío (*empty state*) | Lo que se ve cuando todavía no hay nada | `frontend/components/ui/EmptyState.tsx` |

Antes de crear una pieza, buscala en `frontend/components/ui/`.

## Cuándo un formulario está bien

No todo se parte. Ingresar, registrarse, escribir a Soporte o editar un turno
son pantallas cortas y así están bien: partirlas agrega toques sin sacar dudas.
Las señales para rehacer una pantalla son otras: hay que desplazarse para
llegar al botón, junta cosas que no se deciden juntas, o pregunta algo que ya
se sabe.

El movimiento tampoco es el objetivo. Una animación que hace esperar, un gesto
sin botón o un adorno que no cuenta nada empeoran la pantalla. Ante la duda,
lo más simple (Julieta: «No aportemos complejidad, tiene que ser visualmente y
funcionalmente estético… tener buen gusto»).

## Cuando el pedido llega sin palabras técnicas

Julieta y Abril describen lo que ven y lo que sienten, no cómo se llama. Es
información buena: suele ser más precisa que un término. Para que no se pierda:

1. Decí en una línea qué entendiste, con sus palabras.
2. Decí cómo se llama (la tabla de arriba), así la próxima vez se puede pedir
   por el nombre.
3. Mostralo antes de programarlo: un dibujo «hoy / propuesta» lado a lado si
   es una pantalla, una página para tocar si es un gesto o un movimiento. Un
   gesto no se puede juzgar con una descripción.
4. Preguntá sólo lo que cambia el resultado.

Un dibujo hecho para probar un gesto no es el modelo del aspecto final: hay
que decirlo al mostrarlo.

## Cómo se comprueba

- Se mira renderizada en claro y en oscuro, primero a 390 px de ancho y
  después en escritorio.
- Cada gesto tiene su botón, y hay prueba de los dos caminos.
- Con «reducir movimiento» activado todo sigue funcionando.
- Lo que se toca mide 44 px o más y nada se sale de la pantalla.
- Hay una sola acción en tomate.
- La pantalla está en la tabla del guardián
  ([`GUARDIAN_DISENO.md`](../reference/GUARDIAN_DISENO.md)).
- Los gestos se prueban además en un teléfono de verdad. El emulador no
  muestra, por ejemplo, si al tirar una hoja se mueve la página de atrás.

## Ejemplos de la casa

Muestran el criterio aplicado; no son moldes para copiar.

- **Vencimientos:** era una lista con fechas y hoy es un almanaque que se
  hojea, con las flechas o con el dedo.
- **Publicar un turno:** un asistente de a un paso.
- **La bienvenida:** una pregunta por pantalla.
- **Descubrir rápido:** se desliza para recorrer; postularse es un botón.

Las pantallas que todavía tienen forma de planilla y sus dibujos están en el
documento privado; acá queda sólo el aviso.

## Pedidos listos para copiar

Para pedirlo sin palabras técnicas: se copia, se cambia lo que está entre
corchetes y se manda.

**Revisar una pantalla**

> Mirá [pantalla] como la vería [quien trabaja / el comercio], apurado y con
> una mano. Seguí `docs/design-system/hecha-a-mano.md`. Decime qué se entiende
> en cinco segundos, dónde dudaría y qué le sacarías. No cambies nada todavía:
> primero contame, con capturas en claro y en oscuro.

**Rehacer una pantalla que parece una planilla**

> [Pantalla] parece un formulario para completar. Proponeme cómo quedaría
> siguiendo `docs/design-system/hecha-a-mano.md`: qué se pregunta primero, qué
> se trae solo y qué se elige tocando. Dibujame el «hoy» y la «propuesta» lado
> a lado antes de programar.

**Sumar un gesto**

> En [pantalla] quiero poder [pasar / cerrar / actualizar] con el dedo. Decime
> cómo se llama ese gesto, si el teléfono ya lo enseña y qué botón queda a la
> vista. Armame una versión para tocar antes de programarlo.

**Pulir un movimiento**

> El movimiento de [qué cosa] no me convence: [lo que siento, con mis
> palabras]. Decime cómo se llama ese efecto, mostrame dos opciones para tocar
> y decime cuál elegirías vos y por qué.

**No sé cómo se llama**

> Quiero algo como [describirlo, o pegar una foto o un video]. Decime cómo se
> llama, dónde lo usarías en Oído y dónde no, y mostrámelo.

**Antes de pasar a producción**

> Antes de pasarlo, mostrame capturas de [pantalla] en claro y en oscuro, en
> el celular y en la compu, y decime qué probaste y qué no pudiste probar.
