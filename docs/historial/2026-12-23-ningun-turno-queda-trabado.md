# Ningún turno queda trabado esperando a alguien

**Pedido:** Julieta (2026-12-23), primera tanda de la auditoría previa a la beta
(puntos 1 a 4 del informe). La decisión completa está en
[ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md).

## Qué pasaba

- Si quien trabajó se iba sin marcar la salida, el turno quedaba abierto para
  siempre: no se podía cerrar, pagar ni calificar. Y el comercio sí lo podía cancelar.
- Si la persona elegida no contestaba, el turno quedaba reservado para ella hasta
  después de la hora de inicio, y el comercio no podía elegir a otra.
- Se elegía con un solo toque, también a quien ya tenía otro turno a esa hora.

## Qué ve cada uno ahora

| Quién | Qué cambia |
|---|---|
| Quien trabaja | «Tenés hasta hoy a las 15:30 para confirmar», y un recordatorio a mitad del plazo. Terminado el horario, marca la salida desde cualquier lado. Si le cancelaron con el turno empezado, dice si cobró lo que trabajó y el chat sigue abierto |
| El comercio | «¿Elegís a Ana?» antes de asignar. «Elegir a otra persona» mientras no confirme. «Ya se fue» cuando terminó el horario y nadie marcó la salida. «Marcar como pagado» también en uno que canceló con la persona en el local |
| Los dos | Avisos cuando se pasó el plazo, cuando falta la salida y cuando la marcó otro. Ninguno de esos olvidos afecta la reputación |
| Nadie hace nada | El plazo se vence solo (15 minutos, 1 hora o 4 horas) y la salida la marca Oído a las 12 horas. Después sigue el cierre de siempre |

## Dónde

- **Servidor:** `shift/domain/plazo_de_respuesta.py`, `shift/domain/salida.py`,
  transiciones en `Shift`, casos de uso en `shift/application/plazos.py`, el reloj en
  `scheduler.py`, migración `0081` (cinco columnas opcionales en `shifts`).
- **Web:** `lib/plazos-turno.ts`, `candidate/ConfirmarEleccion.tsx`,
  `employer/DejarDeEsperar.tsx`, el panel, Candidatos, «Mis turnos» y el Inicio, en el
  celular y en la compu.
- **Pruebas:** `test_plazo_para_confirmar.py`, `test_salida_sin_marcar.py` y
  `e2e/turnos-sin-trabas.spec.ts`.

## Cómo lo resuelven otras apps de turnos

- [Qwick](https://support.qwick.com/en/articles/5567745) marca la salida sola 4 horas
  después del fin. Acá son 12, para dar tiempo a acordarse al otro día.
- [Instawork](https://help.instawork.com/en/articles/3838890-disputing-your-hours) y
  [GigSmart](https://help.gigsmart.com/approving-timesheets) dejan corregir las horas
  dentro de un plazo y, si el comercio no contesta, el turno se da por bueno solo.
- [Indeed Flex](https://indeedflex.com/app-whats-new/shift-confirmation-announcement/)
  pide confirmar cada turno con un límite de tiempo.

## Lo que encontró la revisión

- El comercio que canceló con la persona en el local no tenía cómo decir que ya le
  pagó. Con un «no cobré» abierto, además, no podía dar de baja su cuenta: quedaba
  trabado. De ahí sale «Marcar como pagado» en ese caso.
- Ese turno desaparecía del panel al cambiar de semana. Ahora se queda en la semana
  actual hasta que se resuelva.
- Desde Recomendados, a quien se había ofrecido para ya se le prometía un plazo que no
  corría: el servidor la deja confirmada en el momento.
- «Te eligió para el sábado a las 17:00, tenés hasta las 17:34» se podía entender como el
  sábado. La hora límite va siempre con el día.
- Mientras se espera a la persona elegida, quien tenía otro turno a esa hora figuraba
  «Disponible». Ahora se ve su marca.

## Lo que destapó la prueba completa en GitHub (2026-12-24)

Fallaron dos pruebas de la landing (#952), que este PR no tocaba. En la máquina de GitHub,
más lenta, se veían dos cosas:

- **Un error real:** quien bajaba al final de la landing mientras la página terminaba de
  cargar podía encontrarlo todo negro, sin el título ni los botones. El navegador entrega
  juntos «todavía no» y «ya entró», y el código miraba sólo el primero. Arreglado en
  `Reveal.tsx`, `rastroDelCierre.ts`, `PinVivo.tsx` y `Pasada.tsx`, los cuatro que habían
  quedado anotados el 23 para un PR aparte (patrón en [BUGS.md](../BUGS.md)).
- **Una prueba apurada:** «la página no se mueve sola al volver de otra ventana» enfocaba
  antes de que la página arrancara. Ahora espera a que la escena esté lista.

Medido en la compu (1440×900) con el procesador frenado 4 veces: sin el arreglo, 7 de 15
cierres quedaban negros; con el arreglo, 0 de 15.

La segunda corrida completa trajo cuatro fallas más, también de la landing y ninguna de la
página: eran las pruebas. Acá, con cuatro procesadores, pasaban; con dos, como en GitHub,
se repiten:

- **Tres se quedaban sin tiempo.** Adelantan el reloj, y con eso el mapa se dibuja cuadro
  por cuadro: sin placa de video, cinco segundos del relato tardan unos cuatro de verdad.
  «Cómo funciona entra entero» quedó partida en una prueba por pantalla (18 en lugar de 7),
  y las otras dos tienen más tiempo.
- **Una estaba apurada:** «con el teclado se llega a todo» medía antes de que la escena
  terminara de acomodarse.

La landing entera, con dos procesadores: 110 de 110; la más lenta usa 35 de sus 90 segundos.
La receta para correrla así quedó en [SESION_CLOUD.md](../reference/SESION_CLOUD.md).

La tercera trajo una sola falla, y era otro **error real de la app**, de antes de este PR: al
abrirse, la hoja de «Más» se pasaba 43 px de su lugar y volvía a bajar, justo el alto de una
opción. Un toque rápido en «Cancelar turno» caía en «Duplicar turno». Tocando donde se la vio
más alta, con la hoja de antes 12 de 12 toques fueron a la opción de al lado; con el arreglo,
12 de 12 a la que se tocó. Está en `ui/Sheet.tsx`, que usan todas las hojas de la app, con una
prueba que falla sin el arreglo.

Para no gastar una cuarta corrida a ciegas, la completa se corrió acá como en GitHub, midiendo
cada prueba (36 minutos; allá, 33). Encontró dos cosas más, las dos de las pruebas:

- **Otra apurada, en la landing:** tocaba una cara del mosaico antes de que la página
  arrancara. Ahora espera, igual que otras cuatro que hacían lo mismo.
- **«Encuadre 390px»** recorría 16 pantallas en una sola prueba y usaba 23 de sus 30
  segundos. Ahora es una prueba por pantalla.

## Queda abierto

- El plazo corre también de madrugada: a quien se elige a la 1 le vence a las 2.
- Si alguien confirma un turno y tenía otro asignado sin confirmar a la misma hora, ese
  otro espera a que se le cumpla el plazo; no se suelta en el momento.
- Dos cosas de pantalla que ya pasaban antes y van aparte: en el celular, la tarjeta
  grande de Candidatos corta «Sin datos» de puntualidad, y el panel del comercio se borra
  y se vuelve a dibujar entero después de cada acción.
