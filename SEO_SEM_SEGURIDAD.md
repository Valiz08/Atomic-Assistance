# Revisión de Atomic — actualizada el 30 de diciembre de 2026

## Icono y SEO implementados

- Monograma vectorial coherente con la identidad de Atomic: `Atomic/public/favicon.svg`. Versiones PNG de 48, 180 y 192 px para navegadores, dispositivos Apple y tarjetas sociales.
- Idioma español, título descriptivo, descripción, color de marca y Open Graph.
- Portada prerenderizada durante la compilación, disponible en HTML sin ejecutar JavaScript. Páginas privadas cargadas por separado para que el visor PDF no retrase la portada.
- Títulos por ruta; `noindex, nofollow` y cabecera `X-Robots-Tag` en páginas privadas. No se sirve la portada como contenido de esas rutas ni como respuesta 200 a una URL inexistente.
- `robots.txt`, sitemap, URL canónica e imagen social se generan desde `PUBLIC_BASE_URL`. Se exige un origen HTTPS sin rutas. Sin dominio configurado se bloquea la indexación del entorno y el sitemap devuelve 503, en lugar de publicar localhost o inventar un dominio.
- La protección de datos depende de la autenticación y del aislamiento entre cuentas; robots y noindex no son controles de acceso.

Dominio confirmado por el propietario: `https://atomic-assistance.es`. Configurado en `service/.env` y en la plantilla de entorno. La URL canónica es `https://atomic-assistance.es/` y el sitemap `https://atomic-assistance.es/sitemap.xml`.

Para publicación: comprobar HTTPS y las direcciones de proxy realmente utilizadas; reiniciar el servidor. Validar la URL pública y enviar el sitemap en Search Console. No se ha registrado la web en servicios externos ni se han modificado DNS o el alojamiento público.

## SEM: preparación y correcciones

La portada describe talleres y funcionalidades existentes, con ejemplos identificados. No promete resultados económicos, disponibilidad gratuita ni testimonios no verificados.

**Bloqueo de conversión:** la web permite entrar a una cuenta existente, pero todavía no tiene un canal comercial confirmado para solicitar una demostración. No conviene dirigir anuncios de captación a un formulario de acceso. Antes de activar campañas, confirmar un formulario, correo o WhatsApp comercial atendido; añadir una página de confirmación y medir solicitudes efectivas, no visitas ni inicios de sesión.

Borrador de campaña de búsqueda (no publicada, sin presupuesto asignado):

| Grupo | Búsquedas orientativas | Titulares de anuncio |
| --- | --- | --- |
| WhatsApp para talleres | asistente WhatsApp para talleres; automatizar WhatsApp taller | WhatsApp para tu taller / Atención con Atomic |
| Agenda del taller | agenda de citas para talleres; reservas WhatsApp taller | Agenda conectada al taller / Citas desde WhatsApp |
| Recordatorios | recordatorios de citas taller | Recordatorios para tus citas / Tu taller, más organizado |

Descripción propuesta: «Gestiona consultas, citas y recordatorios del taller en un mismo panel con Atomic.»

Negativas iniciales a revisar con los términos reales: empleo, curso, tutorial, descargar crack, reparación gratis. Excluir búsquedas de consumidores que quieren reservar en un taller cuando no buscan software. Validar geografía, volumen, costes y presupuesto antes de publicar.

Medición pendiente: consentimiento aplicable, cuenta de anuncios, destino comercial y conversión. No se añadieron rastreadores, etiquetas de terceros ni eventos falsos de conversión. Las recomendaciones no garantizan posicionamiento ni resultados publicitarios.

## Seguridad implementada

- Cabeceras CSP, protección contra inclusión en marcos, nosniff, política de referer, permisos de navegador restringidos y HSTS en producción. Se elimina `X-Powered-By`. La CSP permite estilos inline por compatibilidad con los componentes existentes, pero no scripts inline ni eval.
- Comprobación de origen en operaciones de escritura y rechazo de solicitudes cross-site. Se conservan cookies HttpOnly, SameSite Strict y Secure en producción, caducidad y revocación de sesiones.
- Límite de intentos de acceso, peticiones autenticadas, consultas de IA y subidas. Almacén de límites acotado en memoria. Un despliegue de varios procesos necesitará un almacén compartido.
- Validación de tipo y longitud de credenciales, campos administrativos, mensajes, mecánicos y horarios. Las nuevas contraseñas y cambios requieren al menos 12 caracteres y no exceder los 72 bytes admitidos por bcrypt. No se cambian contraseñas existentes.
- Límites de archivos, campos y tamaño de multipart. PDF/DOCX se procesan en trabajadores con tiempo y memoria limitados, concurrencia acotada y cola limitada. PDF de más de 150 páginas se rechaza; no se indexa silenciosamente una parte. El visor PDF deshabilita eval.
- Copia SFTP desactivada por defecto. Para habilitarla se exige una huella de servidor verificada y destino privado explícito. Se elimina el destino fijo bajo un árbol de alojamiento web y los registros detallados de errores de conexión. Los documentos locales se conservan.
- Exclusión de documentos y archivos de entorno en Git. Hay una referencia histórica a un PDF y a `Atomic/.env` ya seguida por Git; las reglas ignore no reescriben el historial. No se ha eliminado ni publicado ningún repositorio.

## Dependencias y límites de la revisión

Auditoría final del 30 de diciembre: **0 avisos conocidos en el servidor y 0 en la web**, incluyendo las dependencias de desarrollo instaladas. Se actualizaron los archivos de bloqueo y se verificó con `npm audit`, sin ocultar avisos mediante un umbral de severidad. Esto no constituye una certificación de ausencia de vulnerabilidades.

Se utiliza Node **24.24.0** instalado dentro de `.tools/node-runtime`; no se cambió el Node global de Windows. Mongoose pasó a **9.14.1**, OpenAI a **7.82.1** y Vite a **6.4.6**. Las operaciones de actualización con pipeline declaran `updatePipeline` y las consultas usan `returnDocument`, conforme a Mongoose 9. El visor PDF resuelve el worker desde su propia dependencia para evitar desajustes de versión.

WhatsApp Web conserva **1.34.8** y LocalAuth; sus dependencias se fijan mediante overrides a Puppeteer **26.3.0**, archiver **8.0.0**, unzipper **0.12.5** y minimatch **11.0.31** en readdir-glob. Se comprobó el arranque real y la recuperación de la sesión local. RemoteAuth no forma parte del flujo utilizado ni de las pruebas. Las herramientas de TypeScript también usan el parche de minimatch.

Se retiraron librerías web sin uso y las dependencias y comandos de Electron que no utiliza esta aplicación. Sus archivos fuente se conservan. Se retiró el visor PDF antiguo vulnerable y se mantiene el visor React PDF utilizado por el panel.

La producción queda pendiente por indicación del propietario: contraseñas de prueba, HTTPS, proxy, controles de acceso a MongoDB, copias privadas y permisos del alojamiento se revisarán antes de publicarla. No se han modificado DNS, Meta ni infraestructura pública.

## Verificación y fuentes

Pruebas: `npm test` desde `service` con Node 24; compilación con prerenderizado: `npm run build` desde `Atomic`. También se pueden ejecutar mediante `node run-atomic.cjs service test` y `node run-atomic.cjs Atomic build`.

Resultado: 53 pruebas aprobadas. Pruebas con MongoDB temporal aprobadas para reservas, festivos, concurrencia, subida múltiple, sustitución y retirada de documentos, indicadores y recordatorios. Conversación real con OpenAI aprobada: conserva memoria, respeta vacaciones y cierre, asigna mecánico y evita duplicar la reserva.

Edge verificó subida y creación de cita desde la interfaz, escritorio/móvil y ausencia de errores en las pantallas principales. La portada compilada, el acceso, las cabeceras CSP, el favicon, los 404 y la exclusión de indexación privada pasaron la comprobación en navegador.

El backend y Vite se arrancaron con Node 24. Se verificaron login de Pedro, indicadores, cabeceras de seguridad y estado `ready` de WhatsApp Web, sin errores. Las pruebas no enviaron mensajes de WhatsApp a clientes; el servicio recupera su funcionamiento normal. Los bloqueos de permisos de la revisión anterior ya no impiden estas comprobaciones.

Se corrigió el bloqueo de Ajustes en desarrollo: el worker PDF se resuelve como recurso y queda excluido del optimizador de dependencias de Vite. `service/scripts/verify-settings.js` comprueba la pantalla y el canvas real del PDF en móvil y escritorio, tanto en Vite como en el backend compilado; las cuatro comprobaciones pasaron.

Referencias: [Google: SEO con JavaScript](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [Google: favicon](https://developers.google.com/search/docs/appearance/favicon-in-search), [OWASP: Node.js](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html).
