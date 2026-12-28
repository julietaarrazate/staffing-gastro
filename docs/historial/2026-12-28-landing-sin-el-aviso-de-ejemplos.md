# Landing: el pie ya no dice que lo que se ve es de ejemplo

**Pedido:** Abril (28/12): «Eso yo no lo había aprobado… Sacalo porque no va».

**Qué cambió:** se saca del pie de la landing la frase «Las personas, los locales y los
pagos que ves son de ejemplo.» (`pase/Pie.tsx`). Nada más de la página cambia.

**Para Julieta.** Este aviso lo habías vuelto a poner vos el 27/12 (#978), una sola vez y
en el pie, porque las tarjetas muestran personas inventadas con «Identidad verificada» y
un puntaje. Abril lo había sacado el 21/12 y no había aprobado que volviera. Antes de
tocarlo se le dijo que era un pedido tuyo y por qué, y decidió sacarlo igual. Si lo
quieren de otra forma (otra frase, otro lugar, o tarjetas que no digan «Identidad
verificada»), queda para que lo hablen entre las dos: las personas, los locales y los
pagos de la landing siguen siendo inventados.

**Cómo se probó:** la prueba de la landing ahora comprueba que el pie no lleva el aviso
(falla con el código de antes). Las tres que comprobaban que sí estaba se sacaron.
