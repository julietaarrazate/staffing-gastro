# ADR-0050 — CI con cupo de minutos: E2E esencial en cada PR, completa en la sesión

**Estado:** aceptado; el punto 1 tiene una excepción para la landing desde el
2026-12-23 ([ADR-0051](./ADR-0051-prueba-corta-para-la-landing.md)), y desde el
2026-12-24 Security escucha sólo el `push` que crea la rama
([ADR-0055](./ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md)) ·
**Fecha:** 2026-12-20 · **Pedido:** Julieta · **Reemplaza**
la regla del 2026-12-11 de `CLAUDE.md` («las pruebas completas corren una vez
por PR» en GitHub).

## Contexto

Julieta va a pasar a privado este repo y otros de su cuenta. En un repo privado:

- los minutos de GitHub Actions son **un solo cupo mensual para toda la
  cuenta** (2.000 en el plan gratis), compartido entre todos los repos privados;
- la máquina de GitHub tiene **2 procesadores en vez de 4**, así que todo tarda
  más y gasta más minutos.

Medición del 2026-12-20 (las 300 corridas de las últimas 27 horas, un día
cargado de 12 PRs): **1.233 minutos**. Se iban en:

| Qué | Minutos |
|---|---|
| CI completa en cada PR listo | 686 |
| CI que corría además en cada subida a la rama (antes de abrir el PR) | 249 |
| Security, en cada subida y en cada PR | 194 |
| Corridas a mano | 104 |

A ese ritmo, 2.000 minutos se van en dos días. El grueso es la E2E completa
(~1.780 pruebas, 15 minutos con 4 procesadores, el doble con 2).

## Decisión

1. **La E2E completa corre en la sesión, siempre, antes de marcar un PR
   listo** (ya era regla de `CLAUDE.md`); el PR dice cuántas pasaron. La sesión
   no gasta minutos de GitHub.
2. **En GitHub, cada PR listo corre la E2E esencial**
   (`frontend/e2e/ESENCIALES.txt`, `npm run test:e2e:esenciales`): seguridad y
   privacidad, acceso, los recorridos de punta a punta de cada rol, el admin, la
   app viva (versión nueva, sin conexión, errores) y el guardián de diseño.
   Además de pytest (si se tocó el backend) y typecheck, lint, unitarias y build
   (si se tocó el frontend), como antes.
3. **E2E completa en GitHub** cuando hace falta una segunda mirada:
   - con la etiqueta **`e2e-completa`** en el PR: pagos, acceso, privacidad,
     cambios grandes de pantallas y actualizaciones de Next, React o
     Playwright;
   - **todos los jueves** sobre `main`;
   - a mano (`workflow_dispatch`).
4. **CI deja de escuchar `push`.** Cada subida a una rama sin PR todavía
   corría las pruebas completas, y el PR las volvía a correr. Los PRs de este
   repo se abren con el token de la persona, que dispara `pull_request`.
   **Security sigue escuchando `push`** y corriendo en cada PR, también en
   borrador: un secreto subido se tiene que ver enseguida, y es barato (1 a 2
   minutos).
5. **El frontend es un solo job** (typecheck, lint, unitarias, build y E2E):
   antes la E2E repetía `npm ci` y el build en otra máquina.
6. **2 procesos de Playwright fijos en CI** (`playwright.config.ts`): con 2
   procesadores, el valor por defecto dejaría uno solo.
7. **Tope de tiempo** por job (40 minutos el backend, 60 el frontend; pytest tardó 20 en #928) y el
   reporte de Playwright se guarda sólo si falla, por 3 días.
8. **pytest en paralelo** (`pytest -n auto`, con `pytest-xdist`; agregado el
   2026-12-20 después de medir la primera corrida privada: pytest tardó 23
   minutos y era lo más caro). En la sesión, con 2 procesos, bajó de 17 a 8,5
   minutos. Requiere que cada proceso junte la misma lista de pruebas: nada al
   azar en los parámetros.
   **Desde el 2026-12-23 corre contra Postgres** y no contra SQLite: la máquina
   de GitHub ya lo trae instalado, así que no baja nada, y es lo que hay en
   producción ([TESTING.md](../reference/TESTING.md)).

## Consecuencias

- La E2E esencial (27 archivos, ~400 pruebas, una cuarta parte de la suite)
  tardó 12 minutos en la sesión limitada a 2 procesadores y cargada con otros
  trabajos; en la máquina de GitHub debería tardar menos. Un PR del frontend
  quedaría en unos 15 minutos en vez de ~35 con la suite completa en 2
  procesadores. Uno de sólo backend, unos 3 a 5. Uno en borrador, sólo
  Security. La primera corrida real en privado da el número de verdad: anotarlo
  acá.
- **Riesgo:** una regresión que sólo atrapa una prueba fuera de la esencial
  llega a `main` si la sesión no corrió la suite completa. Lo cubren la regla
  de la sesión, la etiqueta `e2e-completa` en los PRs delicados y la corrida
  del jueves. Si la del jueves falla, se arregla antes que cualquier otra cosa.
- La lista esencial se revisa cuando se agrega un recorrido importante: una
  línea en `ESENCIALES.txt`.
- Si aun así no alcanza el cupo: un runner propio (no gasta minutos de
  GitHub) o GitHub Pro (3.000 minutos, pago: necesita el «sí» de Julieta).
- La guía para aplicar lo mismo en los otros repos está en
  [`reference/CI_MINUTOS.md`](../reference/CI_MINUTOS.md).
