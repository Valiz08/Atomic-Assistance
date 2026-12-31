# Administración de clientes

Acceso: `/login` con una cuenta `superroot`; se abre `/admin`. Los clientes normales no pueden consultar ni modificar esta API. La cuenta administrativa existente es `superroot`; se conserva su contrase?a. No se ha cambiado el rol ni la contraseña de Pedro.

El panel permite crear y editar negocios, buscar por nombre/usuario/dirección, filtrar por sector y estado, registrar dirección y contacto, subir logo PNG/JPEG y copiar el enlace de acceso personalizado. El logo se reduce en el navegador; el servidor limita tamaño y formatos. El endpoint público solo devuelve nombre comercial y logo. El enlace personalizado admite únicamente credenciales del cliente correspondiente.

Cada cliente, incluido cualquier alta futura, tiene estadísticas calculadas de sus datos reales. Las conversaciones se cuentan por última actividad, excluido el chat de pruebas; las citas y las cancelaciones por fecha de cita; los recordatorios por su registro de envío confirmado. El intervalo es inclusivo en fechas UTC. Un negocio nuevo empieza en cero. Los totales globales corresponden a los negocios visibles por los filtros.

La ficha fiscal incluye razón social, NIF/CIF, dirección, email, plan, cuota total en EUR y periodicidad mensual/anual. El registro manual permite añadir cuotas con concepto, importe y vencimiento, y marcarlas pendientes o abonadas. No se emiten facturas fiscales ni se ejecutan cargos bancarios. Los totales de cobros abarcan todo el registro, independientemente del intervalo de actividad.

La suspensión revoca las sesiones, bloquea el acceso y detiene la automatización. La reactivación devuelve el acceso; IA y WhatsApp se activan desde Ajustes. Eliminar realiza una baja lógica: oculta la cuenta, bloquea acceso y automatización, conserva el historial operativo y de pagos. No equivale a una purga física de datos.

Los sectores sirven para clasificar clientes; seleccionar un sector no crea automáticamente flujos de IA específicos para ese sector.

Validación: `node run-atomic.cjs service test`, `node run-atomic.cjs Atomic build` y, desde service bajo Node 24, `node scripts/verify-admin.js`. La última prueba usa una base MongoDB temporal que elimina al terminar; verifica aislamiento, estadísticas por fechas, pagos, branding público, suspensión, baja y navegador móvil/escritorio. No envía WhatsApp ni ejecuta cobros reales.

## Notificaciones del restaurante

El panel del negocio muestra su nombre en cabecera y resumen. Para cuentas de tipo `restaurante`, `/notifications` ofrece avisos persistentes de mensajes de WhatsApp relacionados con reservas o pedidos, contador de no leídos, filtro y marcado individual como leído. Se reciben mediante Socket.IO con actualización periódica de respaldo. La API restringe por negocio y sector; no se muestra en el panel superroot ni en talleres.

La detección inicial usa términos de reserva/pedido y conserva el mensaje original. Puede incluir consultas o cancelaciones: son avisos para revisar, no pedidos ni reservas confirmados. No procesa retroactivamente mensajes anteriores y excluye el chat de pruebas. Cada identificador de mensaje genera como máximo un aviso por negocio, incluso con reintentos. Se muestra un máximo de 100 avisos del filtro; marcar como leído permite avanzar por los pendientes.

Verificación: `service/scripts/verify-notifications.js`, con MongoDB temporal y navegador, prueba identidad del negocio, aislamiento, permisos, duplicados, contador, lectura persistente y diseño móvil/escritorio. No envía mensajes externos.
