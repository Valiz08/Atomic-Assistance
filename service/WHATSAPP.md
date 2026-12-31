# WhatsApp del taller

En Ajustes, Conexión WhatsApp permite elegir WhatsApp Web o Meta Cloud API. Las respuestas automáticas, el chat del propietario, las decisiones sobre citas y los recordatorios utilizan el proveedor seleccionado.

## Primera prueba con WhatsApp Web

1. Ejecuta el servidor desde service con npm start y el panel web desde Atomic con npm run dev.
2. En Ajustes, selecciona WhatsApp Web.
3. Deja marcado el modo de prueba e introduce un número con prefijo internacional. Debe ser el teléfono que escribirá como cliente.
4. Pulsa Conectar WhatsApp Web.
5. En el teléfono del taller, abre WhatsApp, Dispositivos vinculados y Vincular un dispositivo. Escanea el QR del panel.
6. Espera al estado Conectado y escribe desde el número autorizado.

El servidor necesita MongoDB y un navegador compatible. En Windows se detectan Chrome o Edge. WHATSAPP_WEB_EXECUTABLE_PATH permite indicar otro ejecutable. En un servidor nuevo, instala el navegador de Puppeteer con npx puppeteer browsers install chrome desde service si no dispone de uno.

LocalAuth guarda cada sesión en service/.wwebjs_auth. WHATSAPP_WEB_DATA_PATH permite elegir un directorio persistente. El directorio contiene la sesión de WhatsApp y queda excluido de Git. Al reiniciar el servidor se recuperan las conexiones que estaban habilitadas. Desconectar cierra el navegador y conserva la sesión. Desvincular elimina la sesión local; también puedes retirar el dispositivo desde el teléfono.

El modo de prueba filtra entradas y salidas por el número indicado. Al desmarcarlo se habilitan los chats individuales. Los grupos, estados, mensajes propios y adjuntos se omiten. Los mensajes de texto se guardan en la bandeja de entrada antes de procesarlos, con un identificador por negocio, cuenta y mensaje.

WhatsApp Web debe ejecutarse en una única instancia del servicio con almacenamiento persistente para sus sesiones. Mantén activo ese proceso mientras dure la prueba. Ante una desconexión, el panel permite volver a conectar. Las solicitudes ya guardadas en MongoDB se recuperan al arrancar. Si MongoDB está temporalmente inaccesible, el proceso reintenta guardar los mensajes recibidos mientras siga ejecutándose.

whatsapp-web.js es una integración no oficial y depende del funcionamiento de WhatsApp Web. Se utilizan Client y LocalAuth para gestionar el navegador y conservar la sesión. [Documentación de whatsapp-web.js](https://docs.wwebjs.dev/) [Autenticación con LocalAuth](https://wwebjs.dev/guide/creating-your-bot/authentication.html)

## Preparación de Meta Cloud API

Completa PUBLIC_BASE_URL con la dirección pública HTTPS del servicio y META_APP_SECRET con el secreto de la aplicación de Meta, en service/.env. META_GRAPH_VERSION permite elegir la versión de Graph API y tiene v27.0 como valor predeterminado. [Versiones de Graph API](https://developers.facebook.com/documentation/development/graph-api/changelog)

En Ajustes, selecciona Meta Cloud API y guarda Phone Number ID, Access Token y Verify Token. El panel muestra la URL del webhook de ese negocio. Usa esa dirección y el mismo Verify Token en Meta y suscribe los eventos de mensajes. Guardar y comprobar Meta hace una consulta de lectura para validar el acceso al número.

La comprobación de credenciales verifica el acceso al número. La recepción se comprueba posteriormente enviando un mensaje de prueba al número del negocio. El servidor valida la firma del webhook, el número destinatario y la pertenencia al negocio antes de guardar sus eventos.

Los tokens se guardan en el servidor. La consulta de configuración devuelve indicadores de presencia y campos públicos. Dejar vacíos los campos secretos conserva los valores guardados.

Meta admite mensajes de texto libre dentro de la ventana de atención. Para avisos de citas y recordatorios fuera de ella, configura una plantilla aprobada con un único parámetro de texto en el cuerpo y su idioma exacto. El parámetro recibe el texto del aviso. Si falta la plantilla, el servicio intenta el texto libre y muestra el rechazo del proveedor cuando ocurra. [Mensajes y ventana de atención de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages)

## Cambio de proveedor

Guardar Meta o Desactivado detiene la sesión web. Los eventos antiguos conservan su proveedor y cuenta de origen. Se comprueba de nuevo la configuración antes de enviar una respuesta automática para evitar responder desde un proveedor distinto durante un cambio.

Los mensajes y citas permanecen asociados al negocio. Una aceptación de envío se muestra como aceptación del proveedor. Un resultado incierto requiere revisar WhatsApp antes de repetirlo.

## Datos pendientes para la prueba conjunta

- Saldo disponible en la cuenta de OpenAI.
- Número del taller que se vinculará por QR y número del cliente de prueba.
- Para Meta posteriormente, aplicación, secreto, identificador del número, token, Verify Token y dirección pública HTTPS.
- Plantilla de avisos de Meta si se van a enviar notificaciones fuera de la ventana de atención.
