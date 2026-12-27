# ADR-0037 — La landing pasa a «Pase»: negra, con tiza y la foto del riel

**Estado:** aceptado (Julieta, 2026-12-13) · **Fecha:** 2026-12-13 ·
**Reemplaza en «/»** a la landing azul de
[ADR-0036](./ADR-0036-landing-paleta-tinta.md), que queda entera en el
código. La app no cambia.

## Contexto

- El mismo día de la paleta «tinta», Julieta siguió probando aparte, fuera
  de este repo: quince versiones de la landing armadas sobre una plantilla,
  con los textos y los ejemplos de la landing de producción. Las fue
  descartando por lo que veía: prefería las que «parecen menos IA», sin
  subtítulos que repitan el título ni textos explicativos.
- La última, «Pase revisada», pasó por tres revisiones automáticas además
  de su mirada: la crítica y el detector de Impeccable, axe-core
  (accesibilidad) y Hallmark. Se arreglaron los hallazgos graves y medios y
  se midió el salto de la página al cargar (de 0,24 a 0,04 en el celular).
- Julieta, 2026-12-13: «pasá la opción 15 a la landing real», con la azul
  guardada para poder volver.

## Decisión

La landing (`/`) es «Pase» (`frontend/components/landing/pase/`):

| Color | Valor | Dónde |
|---|---|---|
| Negro | `#0a0a0a` | El inicio, el menú y el lienzo detrás de la página; el pie va en negro pleno |
| Claro | `#e8e5e9` | «Alguien libre, a pocas cuadras» y «Precios» |
| Papel | `#f0eded` | Las preguntas (sin título a la vista y en una columna desde el 2026-12-23), las calles del plano, el papel de la comanda |
| Tomate | `#d63b22` | La franja de quien trabaja, el subrayado del título, el camino ya recorrido |
| Tomate de botón | `#b8321c` | El botón fuerte (letra blanca, 5,98:1), el sello «¡Oído!» |

- **Letra:** Covered By Your Grace («tiza») en tres títulos (inicio, quien
  trabaja y cierre); **Archivo** en todo lo demás, con los títulos de las
  secciones claras en su peso 800; JetBrains Mono en el papel de la comanda,
  los rótulos «Ejemplo» y el pago de cada turno. Se van Anton y la brocha.
  *Nota del 2026-12-22:* los títulos en Archivo pasan de 800 a 500 (Julieta):
  tan gruesos competían con la tiza.
- **Un solo acento**, el tomate. Sin azul.
- **Foto de fondo:** el riel de comandas de una cocina, fija detrás de la
  página, apagada y fuera de foco. Se ve en el inicio y en el cierre. Son
  dos cuadros generados para la landing, sin personas ni marcas.
  *Nota del 2026-12-22:* el cierre ya no la muestra: es negro, con tarjetas
  que se mueven detrás del título
  ([historial](../historial/2026-12-22-cierre-que-se-mueve.md)).
- **Apertura:** un círculo que destapa la página al cargar, una vez.
  *Nota del 2026-12-22:* ahora son las fotos de los oficios, que caen una
  sobre otra en papel; la última crece y es la portada. Una vez por visita
  ([historial](../historial/2026-12-22-inicio-fotos-propias-y-comanda.md)).
  *Nota del 2026-12-27:* sale cada vez que se abre o se recarga la página, y
  no al volver desde otra pantalla de Oído
  ([historial](../historial/2026-12-27-landing-ejemplos-y-promesas.md)).
- **Recorrido:** inicio con la comanda que se imprime sola (en el celular,
  aparte y más abajo), el plano del barrio donde se elige entre cuatro
  postulados, los turnos para quien trabaja, precios en dos tarjetas,
  preguntas, cierre y pie centrado con el ícono real de cada red.
  *Nota del 2026-12-24:* en la compu el pie va a los márgenes; en celular y
  tablet sigue centrado. La comanda va sólo desde una tablet, al lado del
  título: en el celular repetía el mapa (abajo, en las notas de esa fecha).
- **Lo que no cambia:** las siete preguntas y sus datos estructurados, el
  título y la descripción para Google, los enlaces de alta, los pasos para
  instalar la app, «Compartir» en el pie, las direcciones `/#trabajar`,
  `/#preguntas` y `/#instalar`, y `/historia` (`/#precios` existió hasta el
  2026-12-21: la sección de precios salió y quedó la página `/precios`).
- **Lo que se va con la azul:** el campo donde se podía escribir un pedido
  (la comanda ahora es un ejemplo que se mira), la rueda de fotos del
  inicio, el mapa real de Palermo y las tres caras de «Para trabajar».
- **«Ingresar»** queda siempre: a la vista en la compu, arriba de todo en el
  celular y dentro del menú. «Crear cuenta» ya no es un link aparte: son los
  dos botones («Necesito personal» y «Quiero trabajar»).
  *Nota del 2026-12-14:* arriba van «Ingresar» y «Crear cuenta»
  (pedido de Abril: los dos botones repetidos arriba y en el inicio sobraban);
  los dos botones siguen en el cuerpo de la página
  ([historial](../historial/2026-12-14-landing-ingresar-y-crear-cuenta.md)).

## Cómo se vuelve a la azul

`frontend/components/landing/vigente.ts` dice cuál se ve. Para volver, su
única línea pasa a ser `export { default } from "./LandingCorta";` y
`frontend/e2e/landing.spec.ts` vuelve a su versión anterior a este cambio
(las pruebas describen la landing que se ve). La azul y la celeste siguen
enteras: `LandingCorta.tsx`, `paleta.ts` y sus estilos en `globals.css`.

Es una línea y no una condición a propósito: con una condición las dos
landings entrarían en la página, y las letras de la que no se ve (Anton) se
precargarían igual.

## Consecuencias

- La landing y la app siguen con marcas distintas: la app es celeste y
  suave ([ADR-0028](./ADR-0028-direccion-suave.md)), la landing es negra. El
  ícono de la app y la miniatura para compartir ya son tomate (#846).
- La barra del celular se pinta de negro mientras se ve la landing
  (`LandingPase.tsx`) y vuelve a la de la app al salir.
- La azul ya no tiene pruebas en el navegador (como la celeste desde
  ADR-0036): si se vuelve a ella hay que recuperar las suyas.
- La encuesta (`/encuesta`) sigue celeste.
- `lib/pedido-natural.ts` (leer un pedido escrito como se habla) queda sin
  uso en «/»: lo siguen usando la landing guardada y sus pruebas.

## Cambios posteriores

- **2026-12-21 (pedido de Abril, #935):**
  el recorrido ya no tiene los planos del barrio ni la sección de precios.
  Los dos lados son una frase con la pastilla y una fila de tarjetas que
  pasa con el scroll (`pase/DosLados.tsx`, `pase/Pasada.tsx`), sobre negro:
  el tomate del lado de quien trabaja ya no está y queda en el pie y en los
  botones. Esa sección es la única que queda fija al bajar. Detalle en
  `docs/historial/2026-12-21-landing-tarjetas-que-pasan.md`.
- **2026-12-22 (pedido de Julieta):** el lado de quien trabaja pasa a fondo
  blanco; el del local sigue en negro. El color lo cambia la pastilla, nunca
  el scroll. Las tarjetas van derechas, más llenas y a distancia fija de la
  frase. Detalle en
  `docs/historial/2026-12-22-tarjetas-derechas-y-lado-blanco.md`.
  El mismo día, el problema deja de ser un párrafo: es un mensaje que llega
  como en un chat y una pregunta en tiza
  (`docs/historial/2026-12-22-el-problema-como-un-chat.md`).
  Y las tarjetas de los dos lados pasan en arco: la frase llega sola, entran
  por la derecha, se van todas y al final queda el botón. Al tocar la
  pastilla vuelven a pasar enteras, en el sentido contrario. Son catorce, y la
  frase va en dos tonos, con el final en gris
  (`docs/historial/2026-12-22-tarjetas-como-la-referencia.md`).
  En una compu de poca altura el borde vacío de la tarjeta puede pasar por
  detrás del encabezado; el contenido, nunca
  (`docs/historial/2026-12-22-tarjetas-pantallas-bajas.md`).
  Y las fotos de la landing pasan a ser propias, generadas con IA para Oído: una
  por oficio en el inicio, y las de las tarjetas y el cierre. La comanda del
  inicio acompaña al puesto del título, y los títulos pasan de peso 800 a 500
  (`docs/historial/2026-12-22-inicio-fotos-propias-y-comanda.md`).
- **2026-12-23 (pedido de Julieta):** la pregunta del problema tiene
  respuesta en la misma pantalla. El mensaje de Martín la ocupa entera y, al
  bajar, se achica hasta ser una tarjeta más de un mosaico de gente libre; al
  tocar una cara, la pregunta se convierte en la respuesta, en tiza («Lucía, a
  4 cuadras»). La sección queda fija mientras pasa, 2,2 pantallas: excepción
  pedida a «sin nada fijo en el problema», del 2026-12-22
  (`docs/historial/2026-12-23-landing-tiza-lucia.md`).
  El mismo día, la landing vuelve a contar cómo funciona Oído, sin pantalla
  propia: la tarjeta de Martín crece como un rectángulo hasta ser un mapa de
  Palermo visto desde arriba, y un panel cuenta los tres pasos
  (`pase/MapaEnVivo.tsx`, 2026-12-24): se escribe el pedido, se postulan los que
  están cerca, se elige y quien viene camina por la calle hasta tu bar. Las
  calles son las reales, de OpenStreetMap, y se dibujan en el teléfono desde un
  archivo propio, sin pedirle nada a otro servicio; **el crédito va siempre a la
  vista**. Es un ejemplo: la app hoy muestra la línea recta y los minutos, no por
  qué calles viene. Los minutos son lo que tarda en llegar, caminando, quien ya
  se eligió; en cuánto se cubre un turno sigue sin prometerse (2026-11-18).
  Tocar una cara lleva ahí, con esa persona. La escena entera queda fija 2,8
  pantallas. **El lado se elige ahí**, con dos botones rectangulares: blanco
  para quien necesita personal, negro para quien quiere trabajar, y el mapa
  pasa de día a noche; el tomate queda para los acentos. Los dos lados que
  siguen pierden la pastilla y dan vuelta sus colores para ir igual: pasan los
  dos, uno detrás del otro, y el
  color y la frase cambian con el scroll cuando ya pasaron las tarjetas del
  primero. Reemplaza a «el color lo cambia la pastilla, nunca el scroll», del
  2026-12-22 (`docs/historial/2026-12-24-landing-mapa-en-vivo.md`).
- **2026-12-24 (pedido de Julieta):** tres reglas para toda la landing
  (`docs/historial/2026-12-24-landing-margenes-y-ritmo.md`).
  **Los márgenes:** desde 1024 px, lo que enmarca se apoya en los mismos dos que
  el encabezado (`--pase-margen`, en `.pase-margenes`): inicio, mensaje de Martín,
  mosaico, panel del mapa y pie. Los textos van a la izquierda. Siguen en el
  medio la pregunta, las frases de los dos lados y el cierre, porque las tarjetas
  se mueven alrededor o detrás, y las preguntas, en su columna. En celular y
  tablet, todo centrado. Reemplaza al pie centrado del 2026-12-13 en la compu.
  **Cada mensaje se lee antes de que empiece el efecto que sigue:** la escena del
  problema queda fija 5,35 pantallas (antes 2,8), con pausas para el mensaje, para
  la pregunta y para el mapa. La pregunta entra entera y no se borra:
  la tapa el mapa al crecer.
  **El scroll es de quien mira:** no se frena, no salta y no engancha. La escena
  lo sigue con una inercia corta, la del cierre. Pedís, Elegís y Llega se cuentan
  solos al abrirse el mapa, en unos once segundos (antes 18): no hace falta bajar
  para verlos, y el scroll no los apura ni los hace retroceder. Quien toca o usa
  el teclado manda. En los dos lados que siguen, las tarjetas del primero se van
  todas hacia la izquierda, cambian la frase y el color, y las del otro vuelven
  hacia la derecha: nunca se ven juntas.
  **Nada se dice dos veces ni se ve cortado:** en el celular se va la pantalla de
  la comanda, que repetía el primer paso del mapa; en la compu va sin título, con el
  pedido del ancho del papel. El papel está apenas arrugado: es una
  imagen y lo impreso es texto. Un bollo que se caía no aportaba al mensaje y se sacó.
  «Pedís» muestra un pedido corto con lo que se paga, en lugar de explicarlo. La
  escena llega al borde de abajo con la barra del navegador a la vista o escondida.
