# ADR-0045 — Claude queda preparado como alternativa a Gemini, apagado

**Estado:** aceptado e implementado; **apagado** · **Fecha:** 2026-12-19 ·
**Extiende** [ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md) (cupo
gratis y topes de gasto). No cambia de proveedor: **Gemini sigue siendo el
proveedor de IA.**

## Contexto

Los cuatro usos de IA de la app («Describí el turno», el asistente del
comercio, el de quien trabaja y la sugerencia de respuesta de soporte) pasan
por un solo lugar, `backend/app/core/gemini.py`, y dependen de un solo
proveedor en su nivel gratuito. Ese nivel ya cambió sin aviso una vez (un
modelo dejó de estar disponible para cuentas nuevas) y Google puede achicar
el cupo. Si pasa en plena beta, hoy la única salida es escribir la
integración con otro proveedor con la función caída.

## Decisión

### 1. Un interruptor, no un segundo juego de reglas

`AI_PROVIDER` (por defecto `gemini`) elige quién contesta. Con `claude`,
`_call_gemini` le pasa **el mismo pedido** a `backend/app/core/claude_alt.py`,
que lo traduce a la API de Mensajes de Anthropic: la instrucción de sistema,
el texto del usuario y el esquema de respuesta (como salida estructurada).
Todo lo demás no cambia: las reglas de los prompts, la validación en código
de lo que devuelve el modelo, los supuestos de horario y los errores que ven
las rutas (no disponible, bloqueada, cortada).

### 2. Los topes diarios son los mismos y también lo frenan

`gemini_daily_limit_*` cuenta llamadas por función sin mirar el proveedor.
Con Claude ese tope deja de ser una defensa del cupo gratis y pasa a ser la
primera barrera de gasto.

### 3. Es un servicio pago: no se prende sin el «sí»

La API de Anthropic no tiene nivel gratuito. Prenderlo exige, en este orden:

1. el «sí» de Julieta (ADR-0030);
2. un tope de gasto mensual en la consola de Anthropic;
3. `ANTHROPIC_API_KEY` y `AI_PROVIDER=claude` en Render;
4. correr `backend/scripts/eval_asistente.py` con ese proveedor (gasta
   llamadas pagas: también necesita el «sí») y comparar con Gemini.

Volver atrás es poner `AI_PROVIDER=gemini`.

### 4. Modelo y costo, a decidir al prenderlo

El modelo es configurable (`ANTHROPIC_MODEL`). Queda `claude-opus-5-5` con
razonamiento bajo (`ANTHROPIC_EFFORT=low`). Orden de magnitud **sin medir**,
con los topes de hoy (200 llamadas por día) y pedidos de unos 3.000 tokens de
entrada y 1.000 de salida: unos USD 6 por día en el peor caso con ese modelo,
y centavos por día con `claude-haiku-5-5`. Cuál alcanza para interpretar
horarios en castellano rioplatense lo dice el juego de casos, no esta ficha.

## Lo que no se hizo

- **No se probó contra la API real.** Los tests reemplazan el cliente. La
  traducción del esquema (tipos, anulables, objetos cerrados) puede necesitar
  un ajuste la primera vez que se use.
- **El esquema del asistente del comercio puede ser demasiado grande** para
  la salida estructurada de Anthropic (unos 29 campos opcionales y anulables;
  la revisión recuerda límites más bajos, sin haberlos podido confirmar). Si
  la primera corrida del juego de casos da un error 400 en ese uso, hay que
  achicar o partir ese esquema antes de prender.
- **No hay cambio automático** de Gemini a Claude cuando Gemini falla: sería
  gastar plata sin que nadie lo decida.
- La pantalla «Servicios» no suma una fila para Anthropic mientras esté
  apagado.

## Consecuencias

- Una dependencia nueva en el backend (`anthropic`), que sólo se carga si el
  proveedor es Claude.
- Los nombres `Gemini*Error` y `gemini_daily_limit_*` quedan aunque conteste
  Claude: dicen qué pieza es, no quién contesta.
