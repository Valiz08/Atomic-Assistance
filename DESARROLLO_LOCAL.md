# Arranque local de Atomic

Este proyecto requiere Node 24.24.x. El runtime local está en `.tools/node-runtime` y no cambia la instalación de Windows. `.node-version` indica la versión para otros gestores de Node.

Desde la raíz, en dos terminales:

```powershell
node run-atomic.cjs service start
node run-atomic.cjs Atomic dev
```

La web está en `http://localhost:5173` y el backend en `http://localhost:3088`. No arrancar una segunda instancia del backend mientras WhatsApp Web esté abierto: LocalAuth utiliza el perfil persistente existente.

Para verificar:

```powershell
node run-atomic.cjs service test
node run-atomic.cjs Atomic build
```

En una copia nueva del repositorio, instalar primero el runtime local:

```powershell
npm install --prefix .tools/node-runtime node@24.24.0
```

Después, instalar con `npm ci` las dependencias de `service` y `Atomic` bajo Node 24. El script `run-atomic.cjs` usa el ejecutable local y el CLI de npm existente; no usar el Node 20 global para esta versión de la aplicación.

La compilación incluye el prerenderizado de la portada y emite en `service/public`. Los logs del arranque realizado durante la revisión están en `.tools/logs`; pueden contener información operativa privada y están excluidos de Git.

Los overrides de seguridad están en ambos `package.json`. Al actualizarlos, ejecutar las pruebas unitarias, `verify-workshop.js`, `verify-booking-conversation.js` y `verify-public-site.js` con Node 24. Las dos primeras verificaciones de integración usan bases temporales; la de conversación consulta OpenAI y ninguna envía WhatsApp real.
