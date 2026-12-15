# Las dos en el mismo PR: cada sesión ve lo que subió la otra (#868)

**Pedido:** Julieta, para trabajar ella desde su cuenta y Abril desde la suya en el mismo borrador (la prueba de la landing, #866).

**Qué cambió:** `CLAUDE.md` → «Dos cuentas, un repo» suma la regla 7: cuando las dos trabajan en el mismo PR, la sesión usa la rama de ese PR (no la que le da la nube), hace `git pull --no-rebase` al empezar y antes de cada subida, y sube cambios chicos. El script de puesta al día (`.claude/hooks/ponerse-al-dia.sh`) ahora muestra, por cada PR abierto, la hora (de Argentina) y el título de la última subida, y avisa si la rama en la que arranca la sesión tiene subidas en GitHub que todavía no trajo.

**Por qué así:** en GitHub las dos cuentas figuran igual, así que la única forma de ver que la otra subió algo es mirar la rama. Con merge en vez de rebase nadie reescribe lo que subió la otra.

**Queda abierto:** nada.
