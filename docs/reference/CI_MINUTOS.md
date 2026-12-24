# CI con cupo de minutos (para Oído y cualquier otro repo)

Guía corta para que las pruebas de GitHub Actions entren en el cupo gratis
cuando los repos son privados. La decisión de Oído está en
[ADR-0050](../adr/ADR-0050-ci-con-cupo-de-minutos.md).

## Lo que hay que saber

- **Público:** minutos ilimitados y máquina de 4 procesadores.
- **Privado (plan gratis):** **2.000 minutos por mes para toda la cuenta**,
  compartidos entre todos los repos privados, y máquina de 2 procesadores.
  Cada job se cobra redondeado al minuto hacia arriba. macOS y Windows salen
  mucho más caros: evitarlos.
- **El cupo se descuenta en plata** (visto el 2026-12-24): 12 dólares por mes.
  El minuto de `ubuntu-latest` (2 procesadores) cuesta 0,006, y de ahí los 2.000;
  el de `ubuntu-slim` (1 procesador, hasta 15 minutos por job), 0,002
  ([precios](https://docs.github.com/en/billing/reference/actions-runner-pricing)).
- **Una organización gratis tiene su propio cupo**, aparte del de la cuenta: el
  uso se le cobra a quien es dueño del repo.
- Un job que se saltea por su `if` no prende ninguna máquina.
- **Espacio para artefactos:** 500 MB entre todos los repos privados.
- El consumo se ve en GitHub → foto → **Settings → Billing and plans → Usage**.
- **No gastan minutos:** las pruebas en la sesión de Claude o en la compu, ni
  los builds de Cloudflare o Render (tienen su propio cupo).

## Qué repo dejar público

Público si no hay nada que esconder: una landing, una herramienta abierta o una
librería, sin auditorías de seguridad, datos de clientes, estrategia ni números.
Privado si tiene el producto, las reglas del negocio o informes de seguridad.
En los públicos no hace falta optimizar nada.

## Recetas para un repo privado

1. **Una sola corrida por PR, no por subida.** Escuchar `pull_request`; no
   `push` a las ramas de trabajo (paga dos veces lo mismo).
2. **Borrador = no corre lo pesado.** Las pruebas pesadas sólo con el PR listo
   para revisión; mientras se itera, se prueba en la sesión. Decidirlo en el
   `if` del **job**, no en un paso: como paso paga un minuto por subida.
3. **Filtrar por área** (`dorny/paths-filter`): si sólo cambió el backend, no
   correr el frontend, y al revés. Un cambio sólo de `docs/` no corre nada.
4. **Pocas máquinas.** Cada job paga al menos un minuto y repite la
   instalación: juntar pasos chicos en un solo job.
5. **E2E esencial en cada PR y completa en otro momento:** en la sesión antes
   de marcar listo, una vez por semana y con una etiqueta para los PRs
   delicados.
6. **Topes de tiempo** (`timeout-minutes`) en cada job: una prueba colgada
   puede gastar hasta 6 horas.
7. **`concurrency` con `cancel-in-progress`** en los PRs: la subida nueva
   cancela la corrida vieja.
8. **Artefactos sólo si falla**, con `retention-days` corto.
9. **Seguridad siempre**, porque es barata: escaneo de secretos y de
   dependencias en cada PR y una vez por semana. Juntar todos los controles en
   un solo job.
10. **PRs más grandes y menos seguidos:** juntar los arreglos chicos de un día.
11. **Pruebas en paralelo dentro de la máquina** (Python: `pytest-xdist` con
   `pytest -n auto`; JS: los workers del runner). En Oído, pytest pasó de 17 a
   8,5 minutos con 2 procesos. Ojo: nada al azar en los parámetros de las
   pruebas, o cada proceso junta una lista distinta y falla.
12. **Lo liviano, en `ubuntu-slim`:** filtros, escaneos y avisos. Cuesta un
   tercio. Lo que aprovecha dos procesadores (pruebas, build) no conviene.
13. **`npm audit --package-lock-only`** no necesita `npm ci`.

## Cuánto gasta Oído (medido el 2026-12-24)

- **Los primeros tres días y medio en privado: 1.079 minutos**, unos 320 por día.
  Tabla y qué se recortó en
  [ADR-0055](../adr/ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md).
- Cada corrida de un PR listo: 12 a 17 minutos si sólo toca pantallas, 25 a 30 si
  toca también el servidor y unos 60 con la etiqueta `e2e-completa` (la del
  jueves, igual).
- A ese ritmo el cupo no llega a fin de mes ni con el recorte. Lo que más pesa es
  cuántas veces se marca listo un PR: juntar los arreglos chicos, y no dos PR
  listos a la vez (el segundo tiene que correr de nuevo cuando entra el primero).
