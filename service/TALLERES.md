# Reservas y documentación de talleres

## Puesta en marcha

En Configuración → Ubicación, festivos y cierres, selecciona el país, comunidad o región, municipio y zona horaria del taller. Añade los festivos municipales y las vacaciones como fechas o intervalos. La revisión anual recuerda comprobar los festivos locales y no bloquea las reservas de un año sin revisar. Los cierres incluyen las fechas de inicio y fin.

Los festivos nacionales y autonómicos se calculan con [date-holidays](https://www.npmjs.com/package/date-holidays). El catálogo no cubre todos los municipios. Por eso los festivos municipales se introducen expresamente y la falta de revisión solo muestra un aviso. Conviene contrastar el calendario con la publicación oficial correspondiente. Cambiar de ubicación reinicia los avisos de revisión. Añadir vacaciones conserva la revisión existente.

La disponibilidad de WhatsApp, las nuevas reservas y las modificaciones en el panel comparten la validación del calendario. Las citas confirmadas anteriormente se conservan cuando se añade un cierre, para que el taller pueda reprogramarlas.

## Reservas

Cuando están completos los datos de una petición, el servidor reserva el hueco y la IA comunica la confirmación. El taller puede consultar, modificar o cancelar la cita sin un paso de aceptación. Las restricciones de horario, mecánico y solapamiento se comprueban en el servidor, con un índice único para las reservas simultáneas.

Las solicitudes pendientes del sistema anterior siguen visibles como reservas anteriores sin agendar. Se pueden cancelar o reprogramar. No se convierten silenciosamente en citas que podrían estar fuera de horario o coincidir con otra reserva.

Cada conversación conserva una petición persistente con servicio, vehículo, fecha, hora y última propuesta. La IA recibe hasta sesenta mensajes recientes y los datos de esa petición aunque queden fuera de esa ventana. Los datos del cliente se conservan al cambiar documentos, sin reutilizar respuestas antiguas del catálogo. La búsqueda de huecos abarca sesenta días para encontrar disponibilidad después de vacaciones. El servidor asigna un mecánico disponible y redacta la confirmación solo tras guardar la cita.

## Documentos

Se admiten PDF con texto seleccionable, DOCX, TXT UTF-8 y Markdown. La interfaz permite seleccionar hasta diez archivos por lote, con un máximo de 15 MB por archivo. Cada archivo muestra su procesamiento y se incorpora automáticamente a las respuestas al terminar. Puedes dejar de usarlo y volver a incluirlo desde su ficha. La IA consulta conjuntamente los documentos activos del taller.

«Subir nueva versión» conserva el documento anterior hasta que termine de procesarse el nuevo. La incorporación automática sustituye la referencia anterior en una única escritura. Desactivar o eliminar un documento lo retira de las consultas. Los PDF se previsualizan y los demás formatos pueden descargarse. Los PDF escaneados sin texto requieren OCR previo.

## Recordatorios e indicadores

El servicio comprueba cada minuto las citas confirmadas y envía el recordatorio el día civil anterior a la misma hora, según la zona del taller. Recupera los pendientes tras reinicios mientras la cita siga en el futuro. Las citas de última hora reciben el aviso en la siguiente comprobación. Las canceladas quedan excluidas.

Cada cita, fecha y teléfono tiene un registro único de envío. Si WhatsApp acepta el mensaje se registra el identificador y se añade al historial. Un timeout de resultado incierto se señala para revisión y no se reenvía automáticamente. Para Meta sigue siendo necesaria la plantilla de notificación cuando corresponda.

El dashboard muestra conversaciones con actividad hoy, citas confirmadas de lunes a domingo y recordatorios aceptados por WhatsApp en los últimos siete días. «Enviado» indica aceptación del proveedor, no lectura por el destinatario. Los envíos antiguos sin registro fechado no se reconstruyen. Las actualizaciones llegan por socket y se refrescan también cada treinta segundos.

## Comprobaciones

Desde `service`, `npm test` ejecuta las pruebas automatizadas. Desde `Atomic`, `npm run build` comprueba TypeScript y genera el panel.

`node scripts/verify-workshop.js` ejecuta la integración con una base MongoDB temporal aislada y Edge. Usa `MONGO_URI` de la configuración local, simula los envíos de WhatsApp y la generación de embeddings, y elimina exclusivamente sus datos temporales al terminar. Comprueba reservas concurrentes, festivos, documentos, sustitución, recordatorios persistentes, formularios y vistas de escritorio y móvil. `VERIFY_BROWSER=0` omite el navegador.

`node scripts/verify-booking-conversation.js` reproduce una reserva de pre-ITV con el modelo OpenAI configurado y una base MongoDB temporal. Comprueba vacaciones, petición de tarde, rechazo de la hora de cierre, memoria más allá de sesenta mensajes, asignación de mecánico y ausencia de citas duplicadas. No envía mensajes de WhatsApp ni crea citas en las cuentas reales.
