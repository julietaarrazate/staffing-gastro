# 2026-12-19 · El dictado de los asistentes muestra lo que entiende y por qué no anda

**Pedido:** Julieta («tiene que quedar bien configurado por voz, que el micrófono funcione»).

## Qué cambió

- Los dos asistentes (comercio y trabajador) ya tenían el botón del micrófono, pero
  no mostraban nada mientras se hablaba y, si el navegador negaba el permiso, el
  dictado se apagaba sin explicar. Ahora tienen lo mismo que «Publicar turno»:
  - «Escuchando… «texto»» con lo que se va entendiendo (`data-testid="dictado-en-vivo"`).
  - El motivo cuando no anda (sin permiso, no se oyó nada, otro error), con la
    salida «escribilo» (`data-testid="dictado-error"`).
- El texto de los errores vive en una sola función, `mensajeDeErrorDeDictado`
  (`frontend/lib/use-voice-dictation.ts`), que usan «Publicar turno» y los asistentes.
- `use-ai-assistant.ts` y `use-worker-ai-assistant.ts` exponen `dictadoEnVivo` y
  `errorDeDictado`.

El dictado es el del navegador (Chrome, Edge, Android): no gasta cupo de Gemini. En
iPhone (Safari) no existe y el botón no se muestra.

## Pruebas

- `e2e/asistente-dictado.spec.ts` (nueva): comercio y trabajador, texto en vivo,
  texto final en el campo y error de permiso. Con `e2e/shift-ai-parse.spec.ts`: 7 pasan.
- Tipos en verde; tests unitarios de `lib/` y del asistente: 1149 pasan.

## Revisión y arreglos

La revisión (otro agente) marcó dos cosas, ya arregladas:

- Un aviso viejo del micrófono tapaba el error del envío. Ahora el error del
  envío tiene prioridad, y al enviar se borra el aviso del micrófono.
- Enviar con el micrófono abierto dejaba el dictado andando y sumaba texto a un
  pedido ya mandado. `useVoiceDictation` suma `detener()`, que los dos asistentes
  llaman al enviar.
