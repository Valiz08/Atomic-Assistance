# Atomic Assistance · Primer piloto para talleres

El foco inicial pasa a talleres por indicación del usuario. La referencia de producto sigue siendo Atomic_Assistance.docx, con esta prioridad actualizada.

## Objetivo

Un cliente consulta por WhatsApp, describe el servicio que necesita y su vehículo, y elige una fecha. El sistema guarda una solicitud pendiente. El taller revisa el mecánico y el tiempo reservado, acepta o rechaza y comunica su decisión. El propietario puede intervenir por conversación.

## Implementado en local

- Sesiones verificadas y acceso a los datos limitado al negocio.
- Publicación de documentos por versiones y consulta de la documentación vigente.
- Pausa por conversación e intervención humana, con interruptor general.
- Recepción de lotes de WhatsApp, deduplicación y recuperación de entradas pendientes.
- Solicitudes de cita con servicio, marca y modelo, contacto, fecha, mecánico propuesto e identificador del mensaje de origen.
- Bandeja de solicitudes pendientes en la agenda, independiente de la semana visible.
- Revisión del mecánico y de la duración antes de aceptar.
- Validación del horario y de los solapamientos en el servidor. Índice único por minuto, negocio y mecánico para impedir confirmaciones concurrentes del mismo hueco.
- Conservación de la decisión y de la persona que la tomó. Cancelación con conservación del registro.
- Aviso al cliente después de guardar la decisión. Si falla la comunicación, el panel pide revisar WhatsApp.
- Recordatorios limitados a citas confirmadas.

## Decisiones iniciales

La agenda del servidor usa Europe/Madrid. Las solicitudes automáticas reservan inicialmente 60 minutos, que el taller puede revisar antes de aceptarlas. Este tiempo corresponde al espacio reservado en agenda. Los horarios y mecánicos se toman de la configuración del negocio.

El bot recoge el motivo de la visita y consulta documentación. Las dudas sobre diagnóstico, seguridad para circular, piezas y presupuestos que requieran valoración se derivan al taller.

Los mensajes de aceptación del proveedor se muestran como aceptados por WhatsApp. Un envío cuyo resultado sea incierto requiere comprobación humana antes de repetirlo.

## Verificación local

Ejecutar desde la raíz del proyecto:

```powershell
node --test --test-timeout=11000 service/test/isolation.test.js service/test/menu.test.js service/test/appointments.test.js service/test/whatsappProviders.test.js
```

Las pruebas usan HTTP local para las rutas existentes y operaciones de MongoDB, OpenAI y WhatsApp simuladas. El nuevo flujo cubre solicitudes repetidas, decisiones simultáneas, horarios, cambios de hora, duraciones, separación de talleres y fallos al avisar. La compilación y comprobación de tipos corresponden al panel web.

## Comprobación con navegador y MongoDB reales

La agenda se comprobó en Edge con el servidor de la aplicación y una base temporal aislada de MongoDB. Pasaron el inicio de sesión, la visualización de solicitudes, la aceptación, el rechazo, el aviso de fallo al cliente, la deduplicación, el aislamiento entre talleres y dos aceptaciones simultáneas con resultados 200 y 409. Se verificaron los índices únicos reales. La base temporal se eliminó al terminar.

La vista de 390 píxeles pasó después de corregir el ajuste de la leyenda. El navegador terminó sin excepciones de JavaScript. Los envíos de esta prueba usaron un proveedor simulado con contactos ficticios.

La clave actualizada de OpenAI supera la autenticación y devuelve credit_balance_exhausted. Se necesita saldo para validar las respuestas reales de la IA. La integración con Meta se completará después de la primera prueba con WhatsApp Web.

## Integraciones de WhatsApp preparadas

Ajustes permite seleccionar WhatsApp Web, Meta Cloud API o Desactivado. WhatsApp Web incluye QR, LocalAuth por negocio, desconexión, eliminación de la sesión y un modo de prueba limitado a un número. Se ha comprobado el QR real, el panel en Edge y su vista móvil con MongoDB temporal. La vinculación de un teléfono y el intercambio real de mensajes se harán con el usuario.

Meta incluye credenciales por negocio, webhook firmado, comprobación del acceso al número, versión configurable de Graph API y plantilla opcional para avisos. Los dos proveedores comparten la bandeja de entrada, el chat, las citas y los recordatorios. Las comprobaciones de Meta se han simulado hasta disponer de sus datos reales.

La preparación y los campos pendientes están descritos en [service/WHATSAPP.md](service/WHATSAPP.md). El archivo service/.env.example contiene las variables del servidor sin secretos.

## Próxima validación del piloto

1. Crear dos talleres de prueba con horarios y mecánicos diferentes en una base de pruebas.
2. Comprobar en el entorno de despliegue las citas antiguas y los horarios propios del taller. Los índices y la concurrencia ya pasaron en MongoDB real con datos ficticios.
3. Publicar un documento real del taller y comprobar las respuestas sobre sus servicios.
4. Revisar con el propietario la agenda y el chat con datos del taller. El recorrido de la agenda en Edge con datos ficticios ya pasó.
5. Vincular por QR el WhatsApp del taller y comprobar desde el número de prueba la recepción, intervención y notificación.
6. Repetir mensajes, interrumpir una conexión y comprobar que el taller ve los avisos pendientes.
7. Medir solicitudes recibidas y aceptadas, intervenciones, errores, latencia y consumo para preparar el piloto.

## Guion de aceptación

| Situación | Resultado esperado |
|---|---|
| Solicitar cambio de aceite sin vehículo | Pide los datos necesarios antes de registrar la solicitud. |
| Aceptar el resumen de servicio, vehículo y fecha | Guarda una solicitud pendiente y comunica ese estado. |
| Repetir el mismo evento | Conserva una única solicitud. |
| Dos solicitudes para el mismo mecánico y horario | El taller puede aceptar una. La otra muestra conflicto. |
| Cita anterior de 90 minutos | Bloquea todos los minutos coincidentes. |
| Otro mecánico disponible | Permite aceptar sin invadir el horario del primero. |
| Rechazar una solicitud | Guarda la decisión y avisa al cliente. |
| WhatsApp falla al enviar la decisión | Conserva la decisión y muestra el aviso de revisión. |
| Solicitud pendiente para mañana | Queda excluida del recordatorio de cita confirmada. |
| Mismo cliente en dos talleres | Cada taller accede a sus solicitudes e historial. |
