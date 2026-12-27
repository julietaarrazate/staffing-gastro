# «Hecha a mano»: se mira un objeto, y el color sale de lo que se muestra

**Pedido:** Julieta (2026-12-26, a la noche). Al ver «Publicar para un evento» en tres pasos y
«Editar perfil» por partes al lado de «Servicios»: «todavía se sigue sintiendo como un
formulario», «un formulario un poco más organizado», «de un solo tono, tanto en claro como en
oscuro»; «Servicios», en cambio, «se siente un poco más aplicación». Pidió que todas las
pantallas tengan esa terminación, que el trabajo se apoye en el glosario, y que quede escrito
para que Abril siga con el resto.

**Qué cambió:** sólo la regla, [`docs/design-system/hecha-a-mano.md`](../design-system/hecha-a-mano.md).
Ninguna pantalla.

- La medida, con sus palabras: «uno tiene que poner la mano en el celular y entender qué hacer
  en cada momento», sin acompañamiento ni recorrido de bienvenida.
- Dos preguntas nuevas. La primera de todas: **¿qué se mira en esta pantalla?** (un objeto que se
  toca; ordenar en pasos o en partes no alcanza si cada una es una fila de cajas). Y **¿de dónde
  sale el color?**: del contenido (la foto, el ícono de cada servicio, el tono de cada oficio),
  del estado (verde, ámbar y rojo, con su palabra) y del tomate de la única acción; el contraste
  también es de tamaño y de bloque.
- En «Cómo se llama cada cosa», once nombres más: ficha, cuadradito del oficio, semáforo con
  palabra, bloque pleno con la cifra, rótulo chico en mayúsculas, hojita de almanaque, selector
  partido, total a la vista, tira de días, cifra que se toca y hueco que invita. Y cuándo se
  consulta el glosario de Anti Web Slop (antes de dibujar; se toma la idea, no la identidad).
- En «Cómo se comprueba», la prueba de las cajas (más de dos cajas a la vista en el teléfono es
  un formulario) y la prueba del tono (entrecerrar los ojos, en claro y en oscuro).
- En «Ejemplos de la casa», «Uso y cupo» y «Cargar un vencimiento», y lo que enseñó la
  comparación.
- Dos pedidos listos para copiar: «Quedó ordenada pero todavía se siente formulario» y «Seguir
  con la pantalla que sigue».

**Por qué así y no un color nuevo por oficio:** el 2026-10-19 se sacaron los colores de cada
rubro de los íconos chicos porque sumaban acentos en cada pantalla, y desde el 2026-12-14 el
acento es uno solo, el tomate. La regla no agrega colores: nombra los que la app ya tiene (el
tono de cada oficio del banner, los de estado) y dice cuándo van.

**Lo que no está acá:** qué pantalla está hecha, cuál dibujada y cuál falta, y los dibujos de la
versión siguiente del evento y del perfil, están en el documento privado
(`pantallas/TABLERO_HECHA_A_MANO.md` y `nativo/`).

**Pruebas:** no hay código. Las rutas que nombra la regla existen (se comprobaron una por una).
