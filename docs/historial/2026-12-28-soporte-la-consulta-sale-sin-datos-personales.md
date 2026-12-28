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
