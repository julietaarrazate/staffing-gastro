# Las corridas repetidas de GitHub dejan de gastar minutos

**Pedido:** Julieta (2026-12-23), auditoría previa a la beta (puntos 15 y 16 del
informe). Decisión: [ADR-0055](../adr/ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md).

## Qué pasaba

- Desde que el repo es privado, las pruebas gastan el mismo cupo gratis que la
  **copia diaria de la base**. Si se agota, la copia se frena hasta el mes
  siguiente (ya pasó del 28 al 30/11).
- En los primeros tres días y medio se fueron **1.079 de los 2.000 minutos**. De
  esos, unos 200 eran máquinas prendidas sólo para averiguar que no había nada
  que hacer: el PR estaba en borrador, o su corrida ya lo estaba mirando.
- El plan gratis de mails alcanza para unas **50 altas por día**. Pasarse no traba
  a nadie (el informe decía que sí): a quien no le salió la confirmación, la app no
  se la exige.

## Qué cambió

| Qué | Dónde |
|---|---|
| Un PR en borrador, o una etiqueta cualquiera, ya no prende una máquina para contestar que no hay nada que probar | `ci.yml`, `if` del job `changes` |
| Security en `push` mira sólo la subida que crea la rama; las demás las mira la corrida del PR | `security.yml`, `if` del job |
| El control de librerías de la web no instala nada: mira el `package-lock.json` | `security.yml`, `.github/scripts/npm-audit.mjs` |
| Si ese control no pudo mirar nada (sin red, o con el archivo faltante o roto), falla; antes contestaba «sin avisos» | `.github/scripts/npm-audit.mjs` |
| Las tareas livianas van en la máquina de un procesador, que cuesta un tercio | `ci.yml` («Detectar cambios»), `security.yml` |
| La prueba corta de la landing se corre con dos procesadores, como los tiene GitHub | ADR-0051 |
| Pasos para que la copia de la base tenga su propio cupo | `RESPALDO_DIARIO.md` (lo hace una persona) |
| Cómo abrir la beta por tandas de hasta 40 altas por día | `BETA_TABLERO.md`, etapa 5 |

No se quitó ningún control: son los mismos, corridos una sola vez.

## Cómo se comprobó

- `actionlint` sobre los tres workflows, sin observaciones.
- En una corrida real con el PR en borrador, los jobs salteados por su `if` no
  tienen máquina asignada.
- Security en la máquina nueva, primera corrida real (#954): 3 min 37 s, y miró lo
  mismo que antes (todo el historial, y 115 reglas sobre 1.155 archivos). En la
  grande tardaba 2 min 18 s: son 4 minutos cobrados a un tercio en vez de 3 enteros.
- En ese mismo PR, en borrador, las pruebas salieron «Skipped» sin prender máquina.
- El control de librerías sin instalar da lo mismo que antes en esta web (0
  avisos en 1.004 dependencias), y con una versión vieja de `lodash` en un
  proyecto de prueba falla y nombra los tres avisos graves. Sin red, sin el archivo
  y con el archivo roto, también falla.
- Lo revisó otro agente, que encontró el verde falso del control y el error sobre
  los mails.

## Para tener en cuenta

- Un PR en borrador ahora muestra las pruebas en «Skipped», no en verde.
- La cuenta de minutos del informe (1.250 en tres días) incluía lo de antes de
  que el repo fuera privado, que no gasta cupo. La de arriba es la buena.
- Falta medir la primera semana y anotarla en `CI_MINUTOS.md`.
