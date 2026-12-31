# Reservas con varios servicios

Corrección del 31/12/2026:

- Se reconoce Polo como Volkswagen Polo y se conserva el año durante las correcciones.
- «Todo» o «un completo» selecciona los servicios documentados indicados en la conversación; no se elimina la selección como antes.
- La selección y sus tiempos se guardan en bookingDraft. El servidor valida las fuentes y suma minutos; no acepta un tiempo inventado por el modelo.
- La disponibilidad y el guardado utilizan el total, incluyendo colisiones y cierre. La prueba real con OpenAI guardó una cita de 105 minutos (45 + 30 + 30).
- Si faltan tiempos, hay trabajos por unidad sin concretar o el total supera las cuatro horas admitidas por la agenda actual, se solicita intervención del taller en vez de reservar un bloque insuficiente.
- Las consultas del conjunto completo recuperan el catálogo activo para evitar limitar la selección a tres fragmentos relacionados con la última frase.

El documento activo del taller contiene algunos tiempos, pero no todos. Completar las duraciones en el documento permite calcular el conjunto sin inventarlas. Los tiempos pueden escribirse junto a cada nombre de servicio; para trabajos por rueda debe concretarse la cantidad y el tiempo total de la intervención.

Verificaciones: 56 pruebas con `node run-atomic.cjs service test`; `service/scripts/verify-multiple-services.js` usa el modelo real y MongoDB temporal, sin enviar WhatsApp ni crear citas reales.
