# La voz de la app

> Vigente desde el **2026-11-28** (revisión de voz con Julieta). Rige los textos
> de pantallas, avisos (campanita y push) y mails. Lo de redes y el
> diagnóstico que llevó a esto viven en el documento privado de crecimiento
> (pestaña «Voz y firma»), no acá.

La app habla como un compañero del pase, en voz baja: primero el dato, y como
mucho una palabra de cocina por pantalla o por aviso.

## Reglas

1. **Compañero del pase, no encargado ni sistema.** Fuera «el trabajador
   asignado», «la otra parte», «el sistema», «tu desempeño», «asistencia»,
   «gestioná», «oportunidades».
2. **Un verbo por acto.** El local *elige*; quien trabaja *confirma*. No
   «asignar» ni «aceptar» para el mismo acto.
3. **Nombre propio antes que rol.** «Ana Pérez confirmó», «Bar Palermo Soho
   te eligió». El nombre sale del turno; sin nombre, «la persona elegida» o
   «el local», nunca un hueco.
4. **El dato antes que el adjetivo:** puesto, día, hora y plata. En un aviso
   que queda guardado (campanita, mail) el día va con fecha, «el domingo 29/11
   a las 19:00», nunca «mañana»: se puede leer al otro día
   (`format_dia_y_hora_art` en `backend/app/core/tz.py`).
5. **«¡Oído!» se dice sólo cuando alguien dijo que sí.** Nunca como saludo ni
   como remate.
6. **Humor sólo donde no hay nada en juego:** vacíos, bienvenida, espera. Con
   plata, cancelaciones, ausencias, verificación o errores, claro y corto.
7. **No prometer lo que depende de otro.** «Va en camino» lo prende la
   persona: el aviso de «confirmó» dice «si avisa que sale para allá, te llega
   otro aviso», no «te avisamos cuando salga».

## El léxico del pase

Cada palabra tiene su momento: *cantar* (publicar), *marchando* (buscando),
*¡oído!* (confirmado), *sale* (cubierto). Una por pantalla.

## Glosario: palabras que no van

Vigente desde el **2026-12-20** (pedido de Julieta). Todo el producto va en
español rioplatense, entendible para un mozo o el dueño de un bar sin que
nadie se lo explique. La lista vive en `frontend/lib/glosario.ts` y la hace
cumplir `frontend/lib/glosario.test.ts`: recorre los textos visibles de
`frontend/app/`, `components/` y `lib/` (texto JSX y literales que parecen
frases; deja afuera clases, rutas, claves, imports, comparaciones, tipos y
comentarios) y falla con archivo, línea y reemplazo.

| No | Sí |
|---|---|
| check-in / check-out | marcar la llegada / la salida |
| dress code | vestimenta |
| c/u | por persona, cada uno |
| push | avisos en el teléfono |
| feed | Inicio, la lista de turnos |
| match, matchear | elegir, coincidir |
| onboarding | primeros pasos, bienvenida |
| dashboard | panel |
| rating, review, feedback | calificación, reseña, opinión |
| staff | personal, equipo |
| ticket (de soporte) | consulta (en un bar, «ticket» es la comanda o la factura) |
| token | no se nombra: «el enlace está incompleto» |
| scroll | la ruedita del mouse, deslizar |
| tips | propinas, consejos |
| no-show | ausencia, no se presentó |
| password, login, sign up, settings | contraseña, entrar, crear cuenta, ajustes |
| badge, skills, upload/download | sello, lo que sabés hacer, subir/bajar |
| shift, worker, employer | turno, quien trabaja, el local |

**Se quedan** (las usa cualquiera en Argentina o son nombres de oficio):
mail, link, chat, CV, spam (es el nombre de la carpeta), web, app,
bartender, barista, sommelier, runner. Las marcas (Google, WhatsApp, Mercado
Pago, Instagram, LinkedIn) no se revisan.

**Fuera de la prueba:** `/terminos` y `/privacidad` (todavía dicen
«check-in y check-out»: se corrigen al final, con la versión de los legales),
y los textos que manda el backend (avisos, mails, errores), que no recorre.

**Límite asumido:** las palabras sueltas en minúscula y sin acento en un
literal (`"feed"`, `"email"`) no se miran: no se distinguen de una clave, un
estado o un nombre de campo. El texto entre etiquetas JSX sí se mira siempre.

Para sumar una palabra: una entrada en `GLOSARIO`. Para permitirla en un
lugar puntual: una línea en `EXCEPCIONES_POR_ARCHIVO` de la prueba, con el
motivo.

## La firma en los vacíos

- **La silueta del isotipo** (la palabra «oído» geométrica, por defecto en
  `EmptyState`; hasta el 2026-11-29 era el pinche) va en los vacíos **de
  turnos** (Mis turnos, Candidatos, Chats), en la página no encontrada y en el
  cargando (ahí, la «o» con su cinta).
- En los vacíos que no son de turnos (Favoritos, Soporte) va un ícono propio,
  no el isotipo. Uno por pantalla.
- La cinta «¡Oído!» fileteada sigue con la regla 3 de
  [`marca-hoy.md`](./marca-hoy.md): sus dos usos nuevos propuestos (al
  confirmar y en el mail «Te eligieron») esperan otra decisión.

## Vacíos y botones apagados: siempre qué hacer

Recorrida previa a la beta (Julieta, 2026-12-20):

- **Un vacío dice qué pasa y qué hacer.** `EmptyState` lo exige por tipo: o trae una
  acción, o `queHacer` (el siguiente paso, o cuándo se va a llenar). Para el vacío de
  una sección dentro de una tarjeta, `compacto`. Si la pantalla ya tiene su acción en
  tomate, la del vacío va `liso: true` (blanca): nunca un segundo tomate.
- **Un botón principal apagado dice por qué**, debajo, con `motivoApagado` de `Button`
  («Elegí tu barrio para seguir.»). Mientras manda (`loading`) no hace falta.
- Los dos los cuida el guardián de diseño (reglas 5 y 6 de
  [`GUARDIAN_DISENO.md`](../reference/GUARDIAN_DISENO.md)).

## No se tocan con esta voz

Términos y Privacidad; planes y precios; los textos de «Va en camino» y
«Disponible ahora»; la pregunta «¿Seguís disponible para este turno?»; todo lo
de ausencias, cancelaciones y reputación. Cambiar un texto no cambia a quién
le llega un aviso.

## Dónde viven los textos

| Qué | Dónde |
|---|---|
| Avisos al elegir, confirmar, turno nuevo cerca y salida | `backend/app/modules/shift/application/services.py` |
| Aviso de calificación | `backend/app/modules/review/application/services.py` |
| Mails (asuntos y cuerpos) | `backend/app/modules/identity/application/services.py`, `backend/app/modules/notification/domain/email_templates.py` |
| «Postulación enviada a…» (las cinco pantallas) | `postulacionEnviada` en `frontend/lib/applications.ts` |
| Vacíos | `frontend/components/ui/EmptyState.tsx` y cada pantalla |
