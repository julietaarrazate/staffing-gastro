# Sin «10 minutos» hacia afuera, sin grabar a visitantes y con aviso de demora (#992)

**Pedido:** Abril, 2026-12-29, siguiendo la auditoría antes de la beta: «Sacamos
la promesa de los 10 minutos y el resto, como venimos viendo de los demás
sistemas que son similares, así estamos en sintonía y nos cubrimos».

**Qué cambió:**

- **`/historia` ya no dice un tiempo.** Decía «El objetivo de Oído es cubrir un
  turno en menos de 10 minutos»; ahora dice «cuanto antes»
  (`frontend/components/landing/story/ActoOido.tsx` y `Resultado.tsx`). El
  objetivo interno no cambia (panel de la admin, métricas); lo que cambia es
  lo que se le dice a quien todavía no usó la app. Vuelve con un número cuando
  la beta lo dé.
- **La promesa de zona ya no dice un día.** «Te avisamos el día del arranque»
  pasó a «te vamos a avisar cuando arranque tu zona» (preguntas de la landing,
  pantalla de registro y `frontend/lib/llms.ts`). No nombra un canal: hoy no
  hay un aviso automático por zona.
- **A quien navega sin sesión no se lo graba.** Se le siguen contando las
  visitas y los clics, sin identificarlo; la grabación de pantalla arranca
  recién cuando entra con su cuenta y se corta al cerrar sesión, y el
  navegador de un visitante no baja el grabador
  (`frontend/lib/analitica.ts`; ADR-0044 con la nota). Alcanza a las cuentas
  invitadas compartidas, que se miden sin identificar.
- **La verificación avisa cuando se demora.** Con el documento (o la
  constancia del comercio) todavía en revisión y el plazo de 48 horas hábiles
  ya pasado, la tarjeta deja de repetir el plazo y dice: «Estamos tardando más
  de lo normal: perdón por la demora. Tu envío sigue en la fila, no hace falta
  que lo mandes de nuevo.» El servidor lo dice en `review_overdue` de cada
  trámite del estado de identidad
  (`backend/app/modules/verification/application/services.py`), y la pantalla
  arma el texto en `plazoDeRevision` (`frontend/lib/identity.ts`). El cartel
  «Estamos revisando tu identidad» de «Mis turnos» dice lo mismo: el perfil
  trae `verificacion_demorada` (`backend/app/modules/worker/api/routes.py`).

Pruebas: `frontend/lib/analitica.test.ts` (4 nuevas que fallan con el código
de antes), `frontend/lib/identity.test.ts`, `frontend/e2e/analitica.spec.ts`
(visitante: cuenta, no graba, no baja el grabador), `landing.spec.ts`
(`/historia` sin un tiempo), `perfil-suave.spec.ts` y
`business-verification.spec.ts` (aviso de demora), y
`backend/tests/test_plazo_de_revision.py` (2 nuevas).

**Por qué así:** ninguna de las plataformas parecidas que se miraron promete
un tiempo de cobertura; las que publican un número lo hacen como promedio
medido. Grabar la pantalla de alguien que no aceptó nada todavía era lo más
difícil de defender de la medición, y lo que se quiere mirar con la grabación
es cómo se usa la app por dentro. El aviso de demora no promete otra fecha:
dice lo que pasa y evita que la persona mande todo de nuevo.

**Queda abierto:** cuando abre una zona, el aviso lo manda a mano quien opera
la apertura (el aviso de novedades de `backend/scripts/novedades.py` llega a
la campanita y como push a todo un rol, no por zona; un mail por zona no
existe). Nombrar la medición en `/privacidad` va con la versión legal, al
final.
