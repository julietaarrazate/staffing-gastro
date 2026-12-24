# Copia diaria de la base de producción

**Para qué.** El plan gratuito de Neon deja restaurar sólo las últimas 6
horas. Esta copia cubre lo que quede más atrás: un volcado completo dos veces
por día, guardado 30 días, sin costo.

**Dónde vive.** En un repositorio **privado** aparte (`oido-respaldos`), no en
éste: cuando se instaló, éste era público y los archivos que sube una corrida
de GitHub Actions se podían descargar desde afuera. Cada copia va además
cifrada, así que ni siquiera quien entre a ese repositorio la lee sin la frase.

**Pendiente (2026-12-24): darle su propio cupo.** Desde que el repositorio de la
app es privado, los dos comparten los minutos gratis de la cuenta, y si las
pruebas se los gastan la copia se frena hasta el mes siguiente (ya pasó del 28
al 30/11). Pasos en «Pasar la copia a un cupo propio», más abajo
([ADR-0055](../adr/ADR-0055-corridas-repetidas-y-cupo-de-la-copia.md)).

**Qué hace dos veces por día (03:17 y 17:17 de Buenos Aires, después de la
cena y del almuerzo; desde el 2026-12-11).**
1. Vuelca la base con `pg_dump` de la misma versión que Neon (17).
2. Comprueba que el volcado se pueda leer y que no esté vacío.
3. Lo cifra con una frase (AES-256).
4. Lo guarda 30 días como archivo de la corrida.

Si una corrida falla, GitHub le manda un mail a la dueña del repositorio.

**El ensayo de restauración (desde el 2026-12-11).** En el mismo repositorio,
la tarea «Ensayo de restauración» corre el 3 de cada mes y a mano: baja la
última copia, la descifra, la restaura en una base descartable dentro de la
corrida y cuenta tablas y filas. Falla si la última copia tiene más de 48
horas, si no se descifra, si falta una tabla o si no hay cuentas. No toca
producción y no muestra datos. El primero salió bien el 2026-12-11: 32
tablas de 32, migración 0067.

El README de `oido-respaldos` es la referencia al día de sus tareas; lo de
abajo es la receta con la que se instaló.

## Los dos secretos del repositorio privado

| Secreto | Qué es |
|---|---|
| `DATABASE_URL` | La cadena de conexión **directa** de Neon (sin `-pooler`) del proyecto `staffya-us-east`, rama `main`. |
| `BACKUP_PASSPHRASE` | Una frase larga inventada para cifrar. **Guardarla en el gestor de contraseñas:** sin ella las copias no se pueden abrir. |

## El archivo `.github/workflows/respaldo.yml`

```yaml
name: Respaldo diario de la base

on:
  schedule:
    - cron: "17 6 * * *" # 03:17 en Buenos Aires
    - cron: "17 20 * * *" # 17:17 en Buenos Aires
  workflow_dispatch:

permissions:
  contents: read

jobs:
  respaldo:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - name: Volcar, comprobar y cifrar
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
          BACKUP_PASSPHRASE: ${{ secrets.BACKUP_PASSPHRASE }}
        run: |
          set -euo pipefail
          test -n "$DATABASE_URL" || { echo "Falta el secreto DATABASE_URL"; exit 1; }
          test -n "$BACKUP_PASSPHRASE" || { echo "Falta el secreto BACKUP_PASSPHRASE"; exit 1; }
          FECHA=$(date -u +%Y-%m-%d)
          docker run --rm -e PGURL="$DATABASE_URL" postgres:17 \
            sh -c 'pg_dump "$PGURL" --format=custom --no-owner --no-privileges' > oido.dump
          # Un volcado vacío o cortado no sirve: se comprueba antes de guardarlo.
          test "$(stat -c%s oido.dump)" -gt 100000
          TABLAS=$(docker run --rm -v "$PWD":/w postgres:17 pg_restore --list /w/oido.dump | grep -c "TABLE DATA")
          echo "Tablas con datos en el volcado: $TABLAS"
          test "$TABLAS" -gt 10
          gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 \
            --symmetric --cipher-algo AES256 -o "oido-$FECHA.dump.gpg" oido.dump \
            3<<<"$BACKUP_PASSPHRASE"
          rm oido.dump
          ls -l oido-*.dump.gpg
      - name: Guardar la copia 30 días
        uses: actions/upload-artifact@v7
        with:
          name: oido-${{ github.run_id }}
          path: oido-*.dump.gpg
          retention-days: 30
          if-no-files-found: error
          compression-level: 0
```

## Pasar la copia a un cupo propio (lo hace una persona, unos 10 minutos)

GitHub le cobra el uso a quien es dueño del repositorio, y una **organización
gratis** trae sus propios 12 dólares de uso por mes (los mismos 2.000 minutos
que una cuenta). Es más simple que otra cuenta personal: GitHub acepta una sola
cuenta gratis por persona, y así la copia no depende de nadie en particular.

1. **Antes de tocar nada**, en `oido-respaldos` → Actions: descargar la última
   copia en verde y una por semana de las anteriores (hay 30 días), y guardarlas.
   GitHub no aclara si los archivos de las corridas viejas pasan con el
   repositorio.
2. Comprobar que la frase para descifrar esté en el gestor de contraseñas.
3. GitHub → foto → Settings → Organizations → **New organization** → plan
   **Free**. No cargar ningún medio de pago: sin él, al agotarse el cupo se
   frena, no se cobra.
4. En `oido-respaldos` → Settings → al final, en «Danger Zone», **Transfer** →
   «Select one of my organizations» → la organización → escribir el nombre del
   repositorio → «I understand, transfer this repository». Los secretos pasan con
   el repositorio
   ([GitHub](https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository)).
5. Ya en la organización: Settings → Secrets and variables → Actions, y ver que
   estén los dos nombres de abajo (los valores no se muestran).
6. Actions → «Respaldo diario de la base» → **Run workflow**. Tiene que terminar
   en verde y dejar su archivo. Después, lo mismo con «Ensayo de restauración».
7. En la organización → People, invitar a la otra persona como *Owner*.
8. Al día siguiente, mirar que haya corrido sola. Si no, el paso 6 alcanza para
   tener la copia del día mientras se mira por qué.

## Cómo se restaura una copia

Nunca sobre producción directamente: primero a una rama nueva de Neon, se
mira, y recién después se decide.

1. En el repositorio privado: Actions → la corrida del día → descargar el
   archivo `oido-…`.
2. Descifrar: `gpg --decrypt oido-AAAA-MM-DD.dump.gpg > oido.dump` (pide la
   frase).
3. En Neon, crear una rama nueva vacía o un proyecto de prueba y copiar su
   cadena de conexión.
4. `pg_restore --no-owner --no-privileges --dbname "<cadena de la rama nueva>" oido.dump`
5. Revisar los datos ahí. Pasar algo a producción es una decisión aparte.

## Límites

- Guarda dos copias por día: lo que pase entre dos copias y quede fuera de
  las 6 horas de Neon no se recupera.
- No cubre los archivos de Cloudinary (fotos, CV), sólo la base.
- La copia sola gasta unos pocos minutos por día y pocos megas: con cupo propio
  sobra. Si la base crece mucho, bajar los días de retención.
