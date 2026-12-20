# ADR-0048 — El uso del plan cuenta turnos completados, no publicados

**Estado:** aceptado e implementado · **Fecha:** 2026-12-20 · **Pedido:**
Julieta · **Reemplaza** la parte de
[ADR-0005](./ADR-0005-pagos-y-antidesintermediacion.md) (Fase 1)
que gateaba «cantidad de turnos publicables por mes» y contaba el uso al
publicar. El resto del ADR-0005 y el cobro del
[ADR-0022](./ADR-0022-cobro-mensual-sin-debito-automatico.md) siguen igual.

## Contexto

El contador del plan (`Subscription.turnos_usados_mes`) sumaba uno **al
publicar** (`ShiftService._register_publication`). Un comercio que publica y
no consigue a nadie, o cancela, gastaba igual su cupo. Hoy no se cobra (el
cobro está apagado y el tope sólo se exige con `subscriptions_enforced` y el
cobro prendidos), pero el dato tiene que quedar bien para el día que se cobre.

## Decisión

1. **Un turno cuenta como uso del plan cuando se asignó y se completó**: se
   cerró con alguien que lo trabajó (`finalizado`, y después `pagado`: pagado
   también es completado). Lo suma `ShiftService._register_plan_usage`,
   llamado desde `_save_finished`, que es el cierre común del comercio, del
   cierre automático a las 72 h y de «Cerrar turno» de la admin. Publicar,
   cancelar, quedar sin cubrir o una ausencia no suman.
2. **Una sola vez por turno, sin perder sumas:** `shifts.plan_usage_counted_at`
   se toma con un UPDATE condicional (`mark_plan_usage_counted`, sin subir la
   versión del turno, como las otras marcas de sistema) sobre los turnos
   completados del comercio que todavía no la tienen, y devuelve cuántos
   marcó. **La marca no se confirma sola:** la confirma la suma
   (`turnos_usados_mes + n`, en la base) en el mismo commit. Si algo falla en
   el medio no queda un turno marcado sin sumar, y el próximo cierre del
   comercio levanta lo que quedó sin contar. Dos cierres a la vez cuentan los
   dos y un cierre repetido no suma.
3. **Qué mes:** la ventana de uso es la del plan (`period_start`/`period_end`,
   30 días, ADR-0005/0022), no el mes calendario. El turno cuenta en la
   ventana vigente **en el momento en que se completó**; si ya venció, se abre
   una nueva (la misma regla que antes al publicar). Como la ventana se mide en
   instantes, no depende de la zona horaria; las fechas se muestran en hora de
   Argentina como siempre.
4. **El tope al publicar usa la misma cuenta:** con el tope exigido, no se
   puede publicar si en la ventana ya se completaron tantos turnos como el
   tope del plan (`Subscription.ensure_can_publish`). Turnos publicados y
   todavía sin completar no frenan. El mensaje del 402 habla de turnos
   completados en el período, no de publicados.
5. **Recálculo una vez (migración 0078):** los turnos ya completados (finalizados o pagados) con alguien
   quedan marcados como contados (con la hora aproximada de cierre) y
   `turnos_usados_mes` pasa a ser cuántos de ésos cayeron en la ventana vigente.
6. **Pantallas:** «Mi plan» dice «N de M turnos completados este mes» o «N
   turnos completados este mes» (beta sin tope); los planes, «Hasta 5 turnos
   completados por mes»; la admin, «Al tope de turnos completados este mes».

## Por qué así

- Cobrar por lo que se completó es lo que el comercio entiende como valor: un
  turno cubierto y trabajado. Contar al publicar castigaba justo los casos en
  que Oído no resolvió.
- Marca en el turno en vez de un registro aparte de usos: es el mismo patrón
  que los recordatorios (UPDATE condicional sin versión), no suma tablas y
  alcanza para la idempotencia.
- Se mantiene la ventana de 30 días en vez de pasar a mes calendario: está
  atada al mes pago del ADR-0022 (pagar el día 25 no corre la ventana), y
  cambiarla es otra decisión.

## Consecuencias

- **El tope ya no corta al publicar.** Publicar no gasta, así que un comercio
  con el plan de 5 puede tener 20 turnos publicados a la vez: el tope sólo
  frena la publicación siguiente cuando ya se *completaron* 5 en el período.
  Un evento de muchos puestos se publica entero. Mientras no se cobre no
  importa; **el día que se cobre de verdad hará falta otro tope además de
  éste**, por ejemplo de turnos abiertos a la vez (publicados, asignados o en
  curso sin cerrar) según el plan. Esa decisión queda para el ADR del cobro.

- Con el tope exigido, un comercio puede tener publicados más turnos que su
  tope; si se completan todos, el que pasa el tope igual se cuenta (no se frena
  un turno ya en curso), y lo que se frena es la publicación siguiente.
- El número de «Mi plan» baja para quien publicó mucho y cubrió poco.
