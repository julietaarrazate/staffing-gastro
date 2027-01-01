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

La medida (Julieta, 2026-12-26): «uno tiene que poner la mano en el celular y
entender qué hacer en cada momento», sin que nadie acompañe y sin un recorrido
de bienvenida que lo explique. El almanaque es el ejemplo: se lo ve y ya se
sabe que se hojea. Si una pantalla necesita un cartel que diga cómo se usa, la
pantalla está mal, no falta el cartel.

## Las preguntas, en este orden

Contestalas antes de dibujar. Si una respuesta cambia la pantalla, eso es el
diseño.

1. **¿Qué se mira en esta pantalla?** Un objeto que la persona reconoce: un
   almanaque, una comanda, una ficha, una lista de gente. Los datos se cambian
   tocando ese objeto, no llenando casilleros al lado. Ordenar no alcanza: una
   pantalla partida en pasos o en partes donde cada una es una fila de cajas
   sigue siendo un formulario, sólo que más prolijo.
2. **¿Qué es lo único que esta pantalla pide ahora?** Si pide varias cosas,
   van de a una. Cuando hay un orden natural, en pasos cortos (publicar un
   turno, la bienvenida). Cuando se edita algo que ya existe, en partes que se
   abren de a una, cada una con su «Guardar».
3. **¿Qué de esto ya lo sabemos?** No se pregunta lo que se puede traer: el
   local, la zona, lo último que la persona eligió. Un valor ya puesto que se
   corrige rinde más que un campo vacío.
4. **¿Se puede elegir tocando en vez de escribir?** Las opciones más usadas
   van como botones, con un «Ver todos» para el resto; las cantidades chicas,
   con − y +. Escribir queda para lo que sólo se puede escribir.
5. **¿Qué gesto ya enseñó el teléfono para esto?** Ver «Gestos».
6. **¿Cómo contesta lo que toco?** Todo lo que se toca responde en el momento:
   se hunde, se marca, avanza. Sin respuesta, la persona toca dos veces. Las
   reglas del movimiento están en [`motion.md`](./motion.md): una animación
   confirma una acción o muestra un cambio, nunca decora.
7. **¿Qué pasa si me voy a la mitad?** Lo escrito no se pierde y al volver
   está donde quedó (el modelo es `frontend/lib/borrador-turno.ts`).
8. **¿De dónde sale el color?** Blanco, negro y gris solos se leen como un
   formulario. El color no se inventa: sale del contenido (la foto, el ícono a
   color de cada servicio, el tono de cada oficio en
   `frontend/lib/skill-style.tsx`), del estado (verde, ámbar y rojo de
   `globals.css`, siempre con su palabra al lado) y del tomate de la única
   acción. El contraste también es de tamaño y de bloque: una cifra grande, un
   bloque pleno contra el papel, una tarjeta blanca con relieve.
9. **¿Dónde está el detalle propio?** Como mucho uno por pantalla, y sólo si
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
app. El propio (`frontend/components/ui/TirarParaActualizar.tsx`) sólo vuelve a
pedir la lista, y la pantalla que lo usa muestra un botón que hace lo mismo.

## Cómo se llama cada cosa

Sirve para pedirlo y para buscarlo. Entre paréntesis va el nombre en inglés,
que es como aparece en la documentación y en los glosarios de diseño.

| Nombre | Qué es | Dónde está o cuándo va |
|---|---|---|
| Hoja que sube (*bottom sheet*) | Panel que aparece desde abajo, con su X, y que también se cierra tirándolo | `frontend/components/ui/Sheet.tsx`. Para una tarea corta sin salir de la pantalla |
| Pasos (*wizard*) | Una pregunta por pantalla | Publicar turno (`app/shifts/new`) y la bienvenida |
| Fila que se abre (*disclosure*) | Un renglón o una tarjeta que se toca y despliega lo suyo debajo, sin salir de la lista | `frontend/components/ui/FilaQueSeAbre.tsx`. Panel del comercio: el evento, sus puestos y «Cancelados» |
| Partes que se abren | Una lista con lo ya cargado; cada renglón abre sólo lo suyo | Para editar algo que ya existe |
| Pliegue de la hoja (*page curl*) | La hoja se despega desde una esquina y deja ver el dorso | Almanaque de «Servicios» |
| Deslizar (*swipe*) | Pasar de una cosa a la siguiente con el dedo | «Descubrir rápido», el almanaque |
| Tirar para actualizar (*pull to refresh*) | Bajar una lista para volver a pedirla | `frontend/components/ui/TirarParaActualizar.tsx`. Turnos en vivo y Soporte de Administración; ver «Gestos» |
| Botón que contesta (*press feedback*) | Se hunde al tocarlo y avisa cuando terminó | Todo botón que decide algo |
| Menos y más (*stepper*) | Una cantidad con − y +, sin teclado | Cantidades chicas |
| Esquina de botón | 12 px (`--radius-relieve`) | Todo lo que se toca y tiene texto |
| Píldora | Bordes del todo redondos | Sólo la etiqueta que no se toca |
| Ficha (*tile*) | Un cuadrado con ícono y nombre que se toca; elegida, se llena de color | `frontend/components/admin/FichasDeUso.tsx`. Para elegir entre cosas que se reconocen por el dibujo |
| Cuadradito del oficio | El ícono del puesto sobre el tono de ese oficio | `heroTile()` en `frontend/lib/skill-style.tsx`. Donde se nombra un puesto |
| Semáforo con palabra | El estado en color y, al lado, dicho en palabras («Cerca del tope») | `frontend/components/admin/SemaforoServicio.tsx`. El color nunca va solo |
| Bloque pleno con la cifra | Un bloque negro (o del tono del oficio) dentro de la hoja de papel, con el título en tiza y la cifra que manda, enorme | `frontend/components/ui/BloqueNegro.tsx`. Es lo que más contraste da. Uno por pantalla, y es su único negro: abajo va todo claro. No repite el título de la cabecera |
| Cabecera que se achica (*collapsing header*) | Al bajar, el bloque negro queda en un renglón con el nombre y el dato, pegado a la barra | `frontend/components/admin/CabeceraQueSeAchica.tsx`. En el teléfono, en listas largas |
| Número que sube (*count up*) | La cifra que apura cuenta desde cero al entrar | `frontend/components/ui/CountUp.tsx`; en Turnos en vivo, `MinutosSinCubrir`. Uno por pantalla |
| Rótulo chico en mayúsculas | El nombre de una sección o de una cifra, en mayúsculas chicas y espaciadas («TURNOS CERCA») | Encima de cada grupo, en vez de un título grande |
| Hojita de almanaque | El día como una hoja chica («ENE / 28») con la fecha escrita al lado | Para mostrar una fecha ya elegida |
| Biselado fino (*bevel*) | Un gris claro con una línea de luz arriba y una de sombra abajo, sin degradé: se nota que se toca sin gritar | Tokens `--fino-*` en `globals.css`. Botones, íconos y tarjetas claras de Administración |
| Selector partido (*segmented control*) | Dos o tres opciones en fila; la elegida, en negro | `.conmutador` en `globals.css`. Para elegir una entre pocas |
| Total a la vista (*running total*) | La cifra que importa, grande y arriba, que cambia mientras se toca | Cabecera del almanaque de «Servicios». Donde lo que se arma tiene un total |
| Tira de días (*date strip*) | Los próximos días en fila; se elige uno tocando | `frontend/components/SemanaTira.tsx` es la base. Para elegir un día cercano sin abrir un calendario |
| Cifra que se toca (*inline edit*) | Un valor ya puesto, escrito como texto, que al tocarlo se corrige | Para un dato que casi siempre queda como vino |
| Hueco que invita | Un recuadro punteado donde falta algo, con la acción escrita («+ Subí tu CV») | En lugar de un campo vacío o de un aviso |
| Estado vacío (*empty state*) | Lo que se ve cuando todavía no hay nada | `frontend/components/ui/EmptyState.tsx` |

Antes de crear una pieza, buscala en `frontend/components/ui/`.

Para ver cómo lo resuelven otros y cómo se llama lo que todavía no está en la
tabla, está el glosario de Anti Web Slop (el conector de la cuenta: reglas por
zona como formularios, color, celular, componentes y movimiento, y referencias
con captura). Se consulta antes de dibujar una pantalla. De ahí se toma la
idea, nunca la identidad: la letra, la tiza, el negro, el papel y el tomate
de Oído no se cambian por una referencia.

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
- **La prueba de las cajas:** contá las cajas de texto, las fechas y los
  desplegables que se ven a la vez en el teléfono. Con más de dos, todavía es
  un formulario (salvo las pantallas de «Cuándo un formulario está bien»).
- **La prueba del tono:** entrecerrá los ojos, en claro y en oscuro. Si todo
  se ve del mismo gris y del mismo tamaño, falta contraste: ver la pregunta
  del color.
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
- **Uso y cupo de «Servicios»:** era una lista larga y en el teléfono son
  fichas con el ícono de cada servicio y el estado dicho en palabras; el
  detalle sube en una hoja.
- **Cargar un vencimiento:** una hoja que sube; el servicio se elige por su
  ícono.
- **Administración en el teléfono:** un bloque negro con lo que hay que saber y,
  abajo, tarjetas y botones del mismo gris sobre blanco. El color queda para lo
  que informa (el tilde, la cruz, el punto de lo que falta).

**Lo que enseñó la comparación (Julieta, 2026-12-26).** «Publicar para un
evento» pasó a tres pasos y «Editar perfil» a partes que se abren. Al verlas al
lado de «Servicios» dijo: «todavía se sigue sintiendo como un formulario», «un
formulario un poco más organizado», «de un solo tono, tanto en claro como en
oscuro»; y que «Servicios» «se siente más aplicación». La diferencia:

- En «Servicios» se mira un objeto (el almanaque, las fichas) y se lo toca; en
  las otras se leen renglones y se llenan cajas.
- En «Servicios» el color sale de lo que se muestra (el ícono de cada marca,
  el estado); las otras son blanco, negro y gris.
- En «Servicios» hay una cifra grande que manda; en las otras todo mide lo
  mismo.

De ahí salen la primera pregunta y la del color.

Qué pantalla está hecha, cuál está dibujada y cuál falta, con sus dibujos: en
el documento privado (`pantallas/TABLERO_HECHA_A_MANO.md`); acá queda sólo el
aviso.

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

**Quedó ordenada pero todavía se siente formulario**

> [Pantalla] quedó más ordenada pero todavía se siente un formulario, de un
> solo tono. Comparala con «Servicios». Decime qué objeto se debería mirar
> ahí, qué cajas se pueden cambiar por algo que se toca y de dónde sacarías el
> color sin inventar ninguno. Mostrame el «hoy» y la «propuesta», en claro y
> en oscuro.

**Seguir con la pantalla que sigue**

> Seguí con la próxima pantalla del tablero de pantallas «hechas a mano».
> Mirala como la vería [quien trabaja / el comercio] y dibujame el «hoy» y la
> «propuesta» antes de programar.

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
