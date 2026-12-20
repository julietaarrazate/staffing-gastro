# El asistente carga lo que el pedido dice, y «Editar» vuelve al chequeo (#PR)

**Pedido:** Julieta (2026-12-20), probando como comercio con la cuenta de «Explorar sin cuenta»: dictó «Necesito un mozo para hoy son 6 horas pago $70,000 a partir de las 8 de la noche» y el chequeo previo quedó con el Día, el Desde, el Hasta y el Pago en «Falta completar». El recuadro listaba otra cosa («Cuándo termina», «El pago»). Le pidió el barrio en vez de usar la dirección del local. Y al tocar «Editar» para completar, terminó de vuelta en el primer paso.

**Qué cambió:**

- *El pedido se lee también en código.* `backend/app/core/gemini_texto.py` (nuevo) lee del texto el día («hoy», «mañana», un día de la semana), la hora («8 de la noche», «a las 22», «de 20 a 2», «hasta las 2»), la duración («son 6 horas») y el monto («$70,000», «45.000», «45 mil», «70 lucas»). `aplicar_lo_dicho` pone eso por encima de la respuesta del modelo en «Describí el turno» y en el asistente (turno y evento). El fin lo calcula `resolver_horario` desde el inicio ya resuelto. Si el texto no habla de plata y el modelo no dijo que el pago sale del historial, el pago queda vacío.
- *El fin desde la duración ya no depende del modelo.* `gemini_horarios.resolver_horario` calcula el fin con la duración también cuando el modelo no puso fin y no declaró `fin_calculado`. Así venía el caso real.
- *Chequeo previo.* El Día y el Desde se muestran apenas hay inicio, aunque falte el fin (antes se ocultaban si el horario no cerraba). El recuadro «Falta completar» sale de los mismos renglones (`faltanDe`, nuevo campo `falta` de `RenglonChequeo`), en «Publicar turno» y en «Publicar para un evento».
- *«Editar».* «Volver al chequeo» anda aunque el paso quede a medias: todo lo cargado se conserva y el chequeo dice qué falta. La flecha de volver de un paso abierto desde «Editar» vuelve al chequeo, no al paso anterior; antes, de «Cuándo» llevaba al primer paso («vuelve al inicio»).
- *Local sin dirección.* El paso «¿Dónde es?» dice «Tu local no tiene la dirección cargada: elegí la zona o cargala en tu perfil», con enlace a `/profile/edit`. Con dirección (y coordenadas) se usa la del local, como ya pasaba.
- Pruebas: `backend/tests/test_asistente_lo_dicho.py` (caso exacto y variantes), `frontend/components/PreChequeoAsistente.test.tsx`, `frontend/e2e/asistente-editar-conserva.spec.ts`. En `test_asistente_interprete.py` se ajustaron dos casos: ahora el día que no se dijo se anota, y un evento sin monto en el texto ya no se queda con el pago que inventó el modelo.

**Por qué así:**

- La causa del pedido de Julieta estaba en la respuesta del modelo: devolvió el inicio sin fin (no declaró la duración) y sin pago. Pasaba aunque el prompt lo pide. Fechas, horas y montos se pueden leer sin modelo, así que la red de seguridad va en código y con pruebas, con `now_art()`. Lo que no reconoce queda como lo puso el modelo («el 24», «el sábado que viene»).
- La cuenta de «Explorar sin cuenta» no cambia nada del asistente: es el mismo camino y el mismo cupo (por IP). En producción su comercio no tiene dirección ni coordenadas, por eso le pidió el barrio. Eso es lo esperado, pero ahora la pantalla lo dice.

**Queda abierto:**

- Un local con dirección escrita pero sin coordenadas sigue pidiendo la zona: `useCompanyPlace` necesita las coordenadas para avisar a gente cerca. El aviso nuevo lo cubre, pero no usa la dirección escrita.
- `tests/test_freno_terminos_excepciones.py` arma sus parámetros con un uuid al azar, así que `pytest -n auto` no lo puede repartir entre procesos («Different tests were collected»). Ya estaba así; corre bien solo.
