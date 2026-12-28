# Soporte: la consulta sale hacia la IA sin mails ni números, y sin ejemplos viejos

**Pedido:** Abril (28/12), auditoría antes de la beta («arreglalo todo»): hallazgos S2 e
IA1 del repaso de Soporte y de la IA.

**Qué cambió:** cuando la administración pide una respuesta sugerida para una consulta,
el asunto y la conversación viajan al servicio de IA sin mails, teléfonos ni números
largos (DNI, CBU): en su lugar va `[dato]`, y la IA tiene dicho que no lo invente ni lo
complete. Los ejemplos de consultas ya resueltas que acompañan el pedido dejan afuera
las de cuentas eliminadas y las cerradas hace más de 90 días.

**Lo que no entra todavía:** decirlo con todas las letras en la página de Privacidad.
Va con la próxima versión de los textos legales.

**Cómo se probó:** tres pruebas del servidor nuevas (la consulta viaja sin mails ni
números; la de una cuenta eliminada no sale de ejemplo; la cerrada hace más de noventa
días tampoco). Fallan con el código de antes.

**Lo que encontró la revisión (otro agente, 2026-12-28):** el tapado dejaba pasar un
teléfono escrito con el guion largo que pone el teclado («11 4567–8901»), uno con barra
y un DNI de siete cifras sin puntos; y tapaba fechas, horarios y montos, que es justo lo
que se reclama. Ahora tapa desde siete dígitos con cualquiera de esos separadores, y deja
las fechas, los horarios y los montos dichos como monto («$ 1.500.000», «1.500.000
pesos»). Un número largo sin esa marca no se distingue de un documento y se tapa igual:
la IA tiene dicho que ahí pudo haber un monto. En la segunda vuelta de la revisión se
ajustó: la marca de plata sólo deja pasar algo con forma de monto (un teléfono seguido
de «mil gracias» se tapa), y cuando un dato viene pegado a una fecha o a un monto se
tapa el dato y queda lo demás («el 28/12 llamé al [dato]»). Veintinueve casos de prueba;
diecisiete fallan con el código de antes de este cambio.
