# Dos cuentas, un repo: cada sesión se pone al día antes de empezar

**Pedido:** Julieta, 2026-12-15: cuando Abril mergea desde su cuenta, los PRs
que Julieta tenía en curso quedan atrás o en conflicto y las sesiones no se
enteran. Que toda sesión, de cualquiera de las dos cuentas, arranque sabiendo
qué se mergeó último, quién lo pidió y qué quedó desactualizado.

**Qué cambió:**
- `.claude/hooks/ponerse-al-dia.sh` + hook `SessionStart` en
  `.claude/settings.json`: al abrir (o retomar) una sesión imprime los últimos
  10 merges a `main` con el «Pedido:» de su entrada de bitácora, si la rama
  actual está atrás de `main`, los PRs abiertos con cuántos merges les faltan,
  y la lista «Quién está en qué». Tarda unos 2 s y nunca corta la sesión: si
  GitHub no responde, lo dice y sigue.
- `CLAUDE.md` → sección nueva «Dos cuentas, un repo» (seis reglas) y el paso 2
  del protocolo de sesión apunta a ella.
- `docs/STATUS.md` → sección «Quién está en qué», con los tres PRs abiertos.

**Por qué así:** una regla escrita sola depende de que la sesión se acuerde de
cumplirla; el hook lo corre Claude Code, sin depender de nadie, en las sesiones
de las dos cuentas porque vive en el repo. En GitHub las dos cuentas figuran
como `julietaarrazate`, así que el autor no sirve: quién pidió sale de la
bitácora. Se descartó una Action que comente en los PRs al mergear: gasta
minutos del cupo mensual y nadie la lee hasta abrir la sesión, que es cuando
el hook ya lo muestra.

**Queda abierto:** decidir si se cierran los borradores #450 (384 merges atrás)
y #768 (81 atrás).
