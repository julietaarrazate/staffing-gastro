# ADR-0057 — «Hubo un problema»: avisar que un turno salió mal antes de que se cierre solo

**Estado:** aceptado · **Fecha:** 2026-12-26 · **Pedido:** Julieta («que cualquiera de las
dos partes pueda avisar que un turno salió mal antes de que se cierre solo»; las cinco
decisiones de abajo las dejó en manos de quien coordina: «si vos me garantizás que eso es
lo mejor para el producto, vamos con eso»).

Completa [ADR-0053](./ADR-0053-ningun-turno-queda-trabado.md) (ningún turno queda trabado)
y usa las reglas de [ADR-0007](./ADR-0007-no-show-y-cancelacion-tardia.md) (ausencia y
cancelación tardía), [ADR-0016](./ADR-0016-bloqueo-optimista-del-turno.md) (versión del turno) y
[ADR-0054](./ADR-0054-avisos-que-dicen-la-verdad.md) (avisos a la administración).

## Contexto

Desde ADR-0053 un turno empezado se cierra aunque nadie haga nada: Oído marca la salida
a las 12 horas del fin y lo cierra a las 72 horas de la salida. Cerrado, cuenta como
trabajado: le suma un turno completado a la persona, usa el plan del comercio y arranca
el plazo de pago.

Eso deja sin salida al turno que salió mal:

- **A quien trabaja la mandaron a casa a la hora, o el trabajo no era el acordado.** Sólo
  podía escribir a Soporte. El turno seguía su curso y se cerraba como trabajado.
- **Al comercio se le fue la persona a mitad del turno.** Con la llegada marcada ya no
  hay «No se presentó», y cancelar un turno empezado le cuenta a él como cancelación
  tardía. Lo único que le quedaba era cerrarlo como si se hubiera trabajado.
- En los dos casos la administración se enteraba, si se enteraba, por una consulta suelta
  y con el turno ya cerrado.

## Decisión

### 1. Avisa cualquiera de las dos partes, desde el turno

La persona asignada, en «Mis turnos»; el comercio, en «Más» del turno en su panel. Elige
un motivo de una lista corta (cada parte tiene los suyos) y puede escribir hasta 600
caracteres.

- Se puede **desde que se marcó la llegada hasta que el turno se cierra** (llegada,
  trabajando o salida marcada). Antes de la llegada ya existen «No se presentó» y cancelar;
  después del cierre, «Todavía no cobré» y Soporte.
- **Un aviso por turno.** Si avisó una parte, la otra no abre otro: cuenta su versión en el
  mismo.
- Tope de 20 avisos por día por cuenta.

### 2. Con un aviso abierto, el turno queda en pausa

No es un estado nuevo del turno: es una marca sobre el estado que tenía (un estado nuevo
no deja volver a la versión anterior de la app,
[ADR-0052](./ADR-0052-volver-atras-con-la-base-migrada.md)). En pausa:

- **No se cierra ni se cancela**, ni a mano ni por el reloj. La salida sí se sigue
  marcando: es un dato, no un veredicto. Los avisos de la salida («terminó el turno»,
  «todavía no marcó la salida», «marcamos tu salida») dicen que el turno sigue en pausa
  en lugar de pedirle al comercio que lo cierre.
- **No le cambia la reputación a nadie.**
- La otra parte recibe un aviso que dice que hay un problema y que el turno está en pausa,
  **sin el motivo ni lo que se escribió**, y tiene 48 horas para contar su versión por
  Soporte. Lo escrito lo lee sólo la administración.
- Se abre una consulta de Soporte a nombre de quien avisó, y la administración recibe su
  aviso (ADR-0054) con enlace a `/admin/problemas`.
- **Un aviso no queda a medias.** Primero se guarda la marca (el turno ya está en pausa)
  y después se abren la consulta y los avisos. Si eso falla, quien avisó lo reintenta
  desde el mismo diálogo; si lo cerró, a los 2 minutos lo termina el reloj (la consulta
  dice que el texto no llegó a guardarse).

### 3. Lo resuelve la administración, con uno de cuatro resultados

| Resultado | Cómo queda el turno | Para la persona | Para el comercio |
|---|---|---|---|
| Se trabajó | Finalizado, como un cierre común | Suma un turno completado y la puntualidad | Usa el plan; le queda marcar el pago |
| Se trabajó una parte | Cancelado con la llegada marcada | Nada | Nada |
| La persona se fue o no trabajó | Cancelado con la llegada marcada | Una ausencia | Nada |
| El comercio no la dejó trabajar | Cancelado con la llegada marcada | Nada | Una cancelación tardía |

- En los tres últimos, **lo trabajado se paga igual**: la persona ve «¿Te pagaron lo que
  trabajaste?» y el comercio puede marcar el pago, como en cualquier turno cancelado con
  la persona ya en el local (ADR-0053).
- **Nada se aplica solo.** Irse a mitad del turno cuenta como ausencia sólo si lo decide
  una persona de la administración, con las dos versiones a la vista.
- Las dos partes reciben un aviso con el resultado y lo que cambia para cada una. Queda en
  el registro de la administración quién resolvió y con qué resultado.
- Dos resoluciones a la vez: gana una, por la versión del turno (ADR-0016).

### 4. Si nadie lo resuelve en 7 días, se cierra solo y sin efectos

Como «Se trabajó una parte». Un turno no queda esperando para siempre (ADR-0053), y ante
la duda no se castiga a nadie.

### 5. Los plazos de pago corren desde la resolución

El «pago a tiempo» del comercio (48 horas) y «Todavía no cobré» de la persona (24 horas)
se cuentan desde que se resolvió el aviso, no desde el fin del turno: mientras estuvo en
pausa, nadie sabía si había algo que pagar.

## Consecuencias

- Migración `0084`: siete columnas opcionales en `shifts` y un índice parcial sobre los
  avisos abiertos. Volver a la versión anterior es seguro (ADR-0052): no las lee, y los
  cuatro tipos de aviso nuevos se muestran como un aviso común.
- **La versión anterior no conoce la pausa.** Si se vuelve a ella con turnos en pausa,
  los cierra por el reloj como siempre. Al volver a ésta, esos turnos figuran todavía con
  el aviso abierto: resolverlos (a mano o a los 7 días) cierra sólo la marca, anota lo
  que de verdad pasó con el turno y no le cambia nada a nadie, tampoco los plazos del
  pago (`Shift.resolve_problem` devuelve `False`).
- Las reglas viven en `backend/app/modules/shift/domain/problema.py` y en la entidad
  (`Shift.report_problem`, `Shift.resolve_problem`); los casos de uso, en
  `application/problemas.py`; las rutas, en `api/problem_routes.py`. En la app:
  `frontend/lib/problema.ts`, `components/HuboUnProblema.tsx` y `/admin/problemas`.
- **La pausa depende de que alguien resuelva.** En «Hoy» de la administración aparece un
  aviso mientras haya turnos en pausa; a los 7 días se cierran solos.
- **Los Términos no se tocan en este cambio.** Lo que dicen sobre ausencias y
  cancelaciones sigue valiendo; describir este paso entra en la versión nueva de los
  textos legales (fase 4 de la auditoría antes de la beta).
- El enlace «Reportar un problema» de la tarjeta del turno (lleva a Soporte) no se muestra
  mientras está el botón nuevo o la pausa: sería la misma salida dos veces.

## Lo que se descartó

- **Que valga lo que dijo quien avisó si la otra parte no contesta** (lo hacen Instawork y
  Brigad). Con pocas cuentas y sin historia de cada una, un aviso falso le costaría la
  reputación a la otra parte sin que nadie lo mire. Se revisa cuando haya volumen.
- **Que el comercio tenga la última palabra** (Qwick: corrige las horas antes de pagar).
  Deja a quien trabaja sin salida, que es lo que este cambio viene a resolver.
- **Un estado nuevo «en disputa».** No deja volver a la versión anterior (ADR-0052) y
  obliga a revisar cada pantalla y cada regla que mira el estado.
- **Una pantalla para que la otra parte responda.** Soporte ya es una conversación con la
  administración; una segunda vía partiría el caso en dos lugares.
- **Corregir horas o montos desde la app.** Oído no procesa el pago (lo arreglan las
  partes): no hay un monto que la app pueda ajustar.

## Referencias

Cómo lo resuelven otras apps de turnos, consultadas el 2026-12-25:
[Instawork, para quien trabaja](https://help.instawork.com/en/articles/3838890-adjusting-and-disputing-your-hours-after-shift)
(12 horas para reclamar) y
[para el comercio](https://help.instawork.com/en/articles/3758225-how-to-review-disputes)
(3 días para contestar; si no, vale el reclamo) ·
[Brigad](https://help.brigad.co/en/articles/151111) (cualquiera de los dos pide el ajuste
hasta 72 horas después; si la otra parte no hace nada, se aprueba solo) ·
Qwick ([el comercio corrige las horas](https://support.qwick.com/en/articles/5568129) y
[la salida se marca sola a las 4 horas](https://support.qwick.com/en/articles/5567745)).
