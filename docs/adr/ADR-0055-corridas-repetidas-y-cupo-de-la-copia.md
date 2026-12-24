# ADR-0055 — Las corridas repetidas no prenden una máquina, y la copia de la base tiene su propio cupo

**Estado:** aceptado (puntos 1 a 4); el 5 lo hace una persona ·
**Fecha:** 2026-12-24 · **Pedido:** Julieta (auditoría previa a la beta, punto
15) · **Ajusta** los puntos 1 y 4 de
[ADR-0050](./ADR-0050-ci-con-cupo-de-minutos.md) y el 2 de
[ADR-0051](./ADR-0051-prueba-corta-para-la-landing.md); el resto sigue igual.

## Contexto

El cupo gratis de GitHub es uno solo para todos los repos privados de la
cuenta, y la **copia diaria de la base** corre en uno de ellos. Si las pruebas
se lo gastan, la copia se frena hasta el mes siguiente: ya pasó del 28 al 30/11.
Neon gratis deja volver sólo 6 horas atrás.

Medido con la API de GitHub, desde que este repo es privado (20/12, 17:00 de
Argentina) hasta el 24/12 a las 02:00: **1.079 minutos en tres días y medio**, a
unos 320 por día. A ese ritmo, 2.000 duran menos de una semana.

| Qué | Corridas | Minutos |
|---|---|---|
| Pruebas de un PR listo | 30 | 616 |
| Security en cada subida a un PR | 100 | 232 |
| Security en cada `push`; 99 de 110, sólo para averiguar que el PR ya la miraba | 110 | 128 |
| «Detectar cambios» para contestar que un borrador no se prueba | 100 | 98 |
| Otras | 2 | 5 |

GitHub cobra el cupo en plata: 12 dólares por mes, que son 2.000 minutos de la
máquina de 2 procesadores (0,006 el minuto). La de 1 procesador
(`ubuntu-slim`) sale 0,002, un tercio
([precios](https://docs.github.com/en/billing/reference/actions-runner-pricing),
[máquinas](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)).

## Decisión

1. **`ci.yml`: si no hay nada que probar, no se prende nada.** La condición
   (borrador, o una etiqueta que no es `e2e-completa`) pasa de un paso al `if`
   del job, que lo resuelve GitHub. En un borrador los tres jobs salen
   «Skipped» en lugar de verde: se ve mejor que no corrieron.
2. **`security.yml`: en `push`, sólo la subida que crea la rama.** Las demás ya
   tienen PR y las mira la corrida del PR, que además prueba el merge con `main`.
3. **Security no instala la web.** El control de librerías mira el
   `package-lock.json`; da el mismo resultado y ahorra 25 segundos por corrida.
   Si no pudo mirar (sin red, o con ese archivo faltante o roto), falla: antes
   contestaba «sin avisos».
4. **«Detectar cambios» y Security van en `ubuntu-slim`.** Son las tareas
   livianas. pytest, el build y la E2E necesitan los dos procesadores.
5. **La copia de la base pasa a un cupo propio:** una organización gratis de
   GitHub, a la que se transfiere `oido-respaldos`. GitHub le cobra el uso a
   quien es dueño del repo, y una organización gratis trae sus propios 12
   dólares por mes. Pasos en [RESPALDO_DIARIO.md](../reference/RESPALDO_DIARIO.md).
6. **La landing se prueba con dos procesadores**, como los tiene GitHub: el
   comando de la prueba corta (ADR-0051) lleva `taskset -c 0,1` y `--workers=2`.
   La landing no está en la E2E esencial: lo que allá no entra en su tiempo
   recién aparece en una corrida completa (cuatro pruebas en rojo en el #953).

## Consecuencias

- Con la misma cantidad de trabajo, el equivalente a unos 700 minutos en lugar
  de 1.079: un tercio menos. Es una estimación (cuenta el minuto de la máquina
  chica como un tercio, y Security puede tardar más ahí). **Medir la primera
  semana** y anotarlo en [CI_MINUTOS.md](../reference/CI_MINUTOS.md).
- **Qué se pierde:** si una rama sigue subiendo sin abrir su PR, esas subidas no
  se miran hasta que el PR se abre (8 en estos días). Ahí gitleaks recorre todo
  el historial, así que un secreto se ve igual, un rato después.
- El grueso sigue siendo probar cada PR listo (57 %). Si no alcanza, lo
  siguiente, en orden: juntar PR chicos; que un PR sólo de la landing no corra
  la E2E de las pantallas de adentro (cambia el punto 3 del ADR-0051); la máquina
  ARM (0,005 el minuto); GitHub Pro (pago, con el «sí» de Julieta).
