# Diez puestos nuevos y el aviso «Sumamos puestos nuevos»

**Pedido:** Julieta, 2026-12-11. «Bachero» figuraba en la portada y en la
descripción para Google, pero no se podía publicar un turno de bachero.
Pidió sumarlo junto con los otros oficios gastronómicos que faltaban, que
quien ya tiene la app los pueda tildar y destildar, y que se avise que hay
puestos nuevos.

**Qué cambió:** de 10 puestos a 20. Los nuevos: bachero/a, parrillero/a,
pizzero/a, pastelero/a, panadero/a, sushiman, ayudante de barra, sommelier,
encargado/a de salón y maestranza y limpieza.

- Se eligen al publicar un turno, se tildan y destildan en «Editar perfil»
  y filtran en Buscar. La lista va agrupada: salón, barra, cocina y lo
  demás (antes iba en el orden en que se sumaron).
- `backend/app/modules/worker/domain/value_objects.py`: `WorkerSkill` y sus
  nombres. Sin migración: el puesto se guarda como texto. El asistente que
  arma un turno desde un mensaje los reconoce solo (`_POSITIONS`).
- Frontend: `lib/types.ts` (lista y nombres), `lib/skill-style.tsx` (ícono,
  tono del banner y riel de cada uno, todos con más de 10:1 con blanco),
  `app/buscar/page.tsx` (nombre corto bajo el ícono) y
  `lib/pedido-natural.ts` (la comanda de la portada: «parrillero» ya no cae
  en «Cocina» y los específicos van antes que los generales).
- **El aviso:** tipo `new_positions`. `backend/scripts/novedades.py` lo manda
  una vez por persona, a las cuentas activas de cada rol, y corre solo en el
  arranque del contenedor (`scripts/startup_seed.py`). No hace falta correr
  nada en Render. A quien trabaja: «Sumamos puestos nuevos» → «Editar
  perfil»; al comercio: «Ya podés pedir más puestos» → «Publicar turno».
  Queda en la campanita y, a quien tiene las notificaciones prendidas, le
  llega como push.
- Pruebas: `backend/tests/test_puestos_nuevos.py` (nombres, tildar y
  destildar, publicar un turno de cada puesto nuevo, el aviso una vez por
  persona y con el link de su rol, nada a suspendidas, nada pasada la fecha
  tope); `e2e/editar-perfil-suave.spec.ts` (los nuevos aparecen sin tildar,
  se tilda uno, se guarda, se destilda y se guarda); `lib/pedido-natural.test.ts`;
  `e2e/buscar-suave.spec.ts` actualizado a 20 rubros y al orden nuevo.
- Docs: `DOMAIN.md`, `NOTIFICATIONS.md`, `QUE_EXISTE_HOY.md`, `llms.txt` y el
  tablero de la etapa 6.

**Por qué así:** el aviso sale con el deploy y no con un comando a mano
porque así no depende de que alguien entre a Render. Para no repetirlo, la
marca es el `link` del aviso (con `?novedad=puestos-2026-12`): a quien ya lo
tiene no se le manda otro. Con la fecha tope (15/1/2027), si la limpieza de
avisos viejos borrara el primero, no vuelve a salir meses después. Quedó
afuera «repartidor/delivery»: es otro rubro, con otras reglas.

**Queda abierto:** las páginas públicas por puesto (etapa 6), que suman los
nuevos.
