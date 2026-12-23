# De qué red llega cada cuenta, sin depender del código del link

**Pedido:** Julieta (2026-12-23): «el sistema debería detectar automáticamente de
qué canal vienen». Ella comparte con el botón «Compartir» del pie de la landing.

**Cómo estaba:** el origen de una cuenta salía sólo del código del link (`?ref=` o
`utm_*`). Sin código quedaba «directo», y el botón «Compartir» mandaba el link
sin código.

**Qué cambió:**

- **La red se reconoce sola** cuando el link no trae código
  (`frontend/lib/origen-alta.ts`, `redDeReferrer`): X, Instagram,
  Facebook, Threads, LinkedIn, TikTok, YouTube, Google, Bing y DuckDuckGo; también
  WhatsApp y Telegram cuando avisan, que es casi nunca. Se guarda sólo el nombre
  («x»), no la dirección, y viaja como `utm_source`: cuenta junto con `?ref=x`. No
  hizo falta tocar el backend.
- **Qué gana:** el código del link. Entre dos redes, la primera.
  `accounts.google.com` no cuenta: es la vuelta de «Continuar con Google».
- **«Compartir» manda `https://www.oido.com.ar/?ref=compartir`**
  (`lib/landing-share.ts`). La dirección canónica sigue siendo la de siempre. Ese
  código no dice por dónde se mandó: si en esa entrada se reconoce la red, se
  guardan los dos y en «Métricas» se lee «x/compartir». Lo encontró la revisión:
  con el código solo, compartir en X con el botón escondía que era X.
- La nota de «Altas por origen» en «Métricas» cuenta la regla nueva.

**Privacidad:** `/privacidad` describe el código del link y no la red detectada.
Se le avisó a Julieta, que decidió no cambiar el texto y dijo que ya lo habló con su
abogada (2026-12-23). También que PostHog queda prendido como está; la condición
del ADR-0044 para abrir a gente de afuera sigue escrita ahí.

**Límite:** depende de que la app o el navegador avisen de dónde viene la persona.
Las que no avisan siguen siendo «directo»; para ésas sirve el código.

**Pruebas:** unitarias de redes, parecidos que no son, prioridad y vencimiento; E2E
del alta entrando desde X, por «Compartir» y volviendo de Google. En la vista
previa se simularon siete entradas y cada una guardó lo esperado. Sin probar: qué
avisa cada app en un teléfono de verdad.
