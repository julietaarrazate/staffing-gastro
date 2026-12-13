# Landing: «Para trabajar» con tres caras y sin rótulos ni aviso de Palermo

**Pedido:** Julieta, 2026-12-13. Sigue la landing de producción y trae partes
sueltas de la tanda 2 (PR #835, en pausa): la sección de quien trabaja con
tres fotos y la lista de turnos («queda mejor que uno solo»). Además, sacar
los rótulos «Así se ve en la app» y el aviso «Abrimos primero en Palermo.
Dejá tu perfil y te avisamos.»: «Esos subtítulos los sacaría. Es muy IA».

**Qué cambió:**
- «Turnos cerca tuyo, cuando quieras» deja la tarjeta única y muestra tres
  caras en abanico (`barista1`, `bar3`, `cocinera`) y una lista de tres
  turnos con el puesto, el pago y dónde y cuándo
  (`frontend/components/landing/ParaTrabajar.tsx`, estilos `.landing-cara`,
  `.landing-turnos` en `frontend/app/globals.css`). Sigue el botón «Crear mi
  perfil gratis».
- Sin rótulo «Así se ve en la app» en el mapa ni en la comanda; se borró
  `Rotulo.tsx` y sus estilos. El envoltorio del mapa pasa a
  `.landing-mapa-ancho`.
- Sin aviso de la apertura en el inicio ni en el cierre; se borró
  `AvisoApertura.tsx` y sus estilos. La apertura en Palermo queda en las
  preguntas («¿Cuándo abre?»).
- Preguntas en positivo y sin un barrio primero (Julieta: «nunca hay que
  poner que no»; «si solo pongo Palermo, gente de otros barrios no se
  anota»). «¿Ya funciona?» dice «Ya podés crear tu cuenta y dejar tu perfil
  listo. Te avisamos el día del arranque.»; «¿Cuándo abre?» y «¿En qué zonas
  funciona?» pasan a una sola, «¿En qué barrios va a estar?»: toda la Ciudad,
  barrio por barrio, y cuanto antes se anota un barrio, antes abre. Sin «al
  instante» en la de instalar (no se prometen tiempos). Lo mismo en la
  bajada de `/register` y en las descripciones para buscadores
  (`frontend/app/page.tsx`, `frontend/app/register/`).
- Los turnos de ejemplo van en tres locales inventados (Bar La Vasca,
  Bodegón El Remanso, Cantina Don Ernesto) y el bachero a $65.000.
- Pruebas: `frontend/e2e/landing.spec.ts` comprueba que no estén el aviso ni
  el rótulo, y que haya tres caras, tres turnos y sus pagos.

**Por qué así:** el código de las caras y la lista sale de lo probado en el
PR #835. Los rótulos y el aviso repetían lo que la página ya dice.

**Queda abierto:** el PR #835 sigue en pausa, con conflicto contra `main`;
Julieta puede pedir otras partes de ahí.
