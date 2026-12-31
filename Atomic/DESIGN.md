# Atomic — dirección visual

Interfaz de trabajo para talleres: sobria, legible y centrada en conversaciones y citas.

- Fondo gris verdoso, superficies blancas y acento verde petróleo. Variante oscura equivalente. Los colores viven en `src/index.css`; `--accent` sirve de fondo con texto blanco y `--accent-ink` de texto sobre superficies.
- Tipografía del sistema, sin descargas externas. Titulares de peso medio, textos descriptivos de 14–17 px, cifras tabulares. Reservar mayúsculas para abreviaturas.
- Navegación superior consistente; en móvil ocupa una segunda fila y conserva los cuatro destinos.
- Indicadores agrupados; acciones como filas de trabajo, sin repetir tarjetas decorativas. Color semántico para estados, acompañado siempre de texto.
- Movimiento limitado a feedback de controles: color a 160 ms y presión de los CTA a 160 ms con `--ease-out`. Los mensajes y datos permanecen quietos. Respetar `prefers-reduced-motion`.
- Portada centrada en talleres. Todos los ejemplos están identificados como ilustrativos; no publicar testimonios, métricas o promesas comerciales sin validación.
- Conservar tema elegido; nuevos visitantes comienzan con tema claro.

Referencias de estudio: [Linear](https://linear.app), [Jobber](https://www.getjobber.com), [Fresha](https://www.fresha.com/for-business). Se estudiaron la relación entre producto y explicación y la organización de tareas; no se incorporaron sus recursos gráficos.

## Verificación

Desde `Atomic`: `npm run build`.

Desde la raíz: `node service/scripts/verify-ui.js`. Requiere `ATOMIC_UI_USER` y `ATOMIC_UI_PASSWORD` en el entorno. Usa Edge y la aplicación local en el puerto 5173 (configurable mediante `ATOMIC_UI_URL`). Revisa portada, acceso, resumen, conversaciones, agenda y ajustes en 320, 390, 768 y 1440 px, ambos temas, navegación y retorno de foco. Guarda capturas en una carpeta temporal; no envía mensajes ni modifica citas. Cierra su propia sesión al terminar.

La revisión del panel de administración se limita al sistema global de colores; requiere una cuenta de administrador para su comprobación funcional.
