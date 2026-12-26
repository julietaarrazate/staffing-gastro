# «Publicar para un evento» en tres pasos

**Pedido:** Julieta (2026-12-26). La pantalla de evento era una planilla larga;
tiene que andar como «Publicar turno».

**Qué cambió:** `/shifts/new-event` tiene tres pasos.

- **Qué necesitás:** los puestos se eligen tocando, sin desplegable. Cada uno
  es un renglón con «−», «+» y el pago por persona. Tocar de nuevo un puesto
  suma una persona; «Otro grupo» abre un segundo renglón del mismo puesto (otro
  pago u otro horario). «Otro horario para este puesto» sigue en el renglón. Al
  llegar a 25 personas el «+» se apaga y lo dice.
- **Cuándo y dónde:** inicio, fin y el lugar (el del local, con «Cambiar»).
- **Publicar:** nombre, vestimenta, propinas, comida, urgente y la comanda con
  el total. Si lo cargó el asistente, el chequeo previo va en este paso.

Además: lo escrito se guarda en la pestaña (`frontend/lib/borrador-evento.ts`),
el paso va en `?paso=`, y el rechazo del servidor se muestra en el paso donde
se arregla. El pedido a `POST /shifts/events` no cambió. Piezas nuevas en
`frontend/components/evento/` y lógica en `frontend/lib/evento.ts`.

**Por qué así:** mismas piezas y mismo recorrido que «Publicar turno»
(`PasosTachados`, `lib/paso-url.ts`, tarjetas y costado en la compu). El pago
queda vacío porque la aplicación no tiene un pago sugerido por puesto.

**Queda abierto:**

- El borrador no guarda nada en el servidor: si la respuesta de publicar se
  pierde y se reintenta mucho después, se puede publicar dos veces (igual que
  antes de este cambio).
- A 390 × 844, con tres puestos, los pasos 1 y 3 piden desplazar una vez.
