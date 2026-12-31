// Opt-in: calls the configured OpenAI model, uses only a temporary MongoDB database and sends no WhatsApp.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/user');
const Record = require('../models/record');
const Appointment = require('../models/appointment');
const { receiveText, saveReply, getAvailableSlots } = require('../services/ai');
const database = 'atomic_verify_conversation_' + Date.now();
const id = 'conversation-regression';
const contact = 'test-contact';
async function main() {
  await mongoose.connect(process.env.MONGO_URI, { dbName: database });
  const end = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
  const user = await User.create({ id, businessType: 'taller', ia: true, whatsappProvider: 'disabled',
    workers: [{ id: 'm1', name: 'Ana', specialty: 'Pre ITV' }, { id: 'm2', name: 'Luis', specialty: 'Mecánica general' }],
    businessHours: [1, 2, 3, 4, 5].map(day => ({ day, enabled: true, open: 8, close: 14 })),
    calendar: { country: 'ES', state: 'VC', municipality: 'Alicante', timeZone: 'Europe/Madrid', reviewedYears: [], closures: [{ start: new Date().toISOString().slice(0, 10), end, name: 'Vacaciones' }] },
  });
  const slots = await getAvailableSlots(id, user.workers);
  const day = Object.keys(slots).find(day => Object.values(slots[day]).some(w => w.hours.length));
  assert.ok(day > end);
  let event = 0;
  async function send(text) {
    const result = await receiveText(user, contact, text, null, 'Cliente de prueba', 'event-' + (++event));
    assert.ok(result.reply, 'Respuesta vacía');
    assert.doesNotMatch(result.reply, /Asigna un mecánico|datos corregidos|SOLICITUD/);
    await saveReply(id, contact, result.reply, result.pdfId);
    console.log(JSON.stringify({ client: text, assistant: result.reply }));
    return result;
  }
  await send('Quiero una pre ITV para mi Volkswagen Polo. ¿Puedes indicarme la fecha más próxima para darme cita?');
  const afternoon = await send('El ' + day.split('-').reverse().join('/') + ' bien, ¿puede ser por la tarde?');
  assert.match(afternoon.reply, /No hay un hueco por la tarde/);
  const closed = await send('A las 14 bien');
  assert.match(closed.reply, /13:00/);
  assert.equal(await Appointment.countDocuments({ userId: id }), 0);
  // The essential data survives even when the conversational window no longer contains it.
  await Record.updateOne({ clientId: id, userId: contact }, { $push: { messages: { $each: Array.from({ length: 70 }, (_, i) => ({ from: i % 2 ? 'assistant' : 'user', text: i % 2 ? 'De acuerdo, seguimos con tu cita pendiente.' : 'Gracias por la información.' })) } } });
  const accepted = await send('Vale, reserva esa propuesta de las 13.');
  assert.match(accepted.reply, /confirmada/);
  const appointment = await Appointment.findOne({ userId: id, clientPhone: contact });
  assert.ok(appointment);
  assert.match(appointment.service, /pre.?itv/i);
  assert.match(appointment.vehicle, /Volkswagen Polo/i);
  assert.equal(appointment.workerId, 'm1');
  assert.equal(appointment.status, 'confirmed');
  assert.equal(appointment.date.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }), '13:00');
  await send('Sí, déjala reservada a las 13 como hemos dicho.');
  assert.equal(await Appointment.countDocuments({ userId: id }), 1);
  console.log('PASS conversación real con OpenAI, memoria persistente, vacaciones, cierre a las 14, asignación automática y una única cita guardada');
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(async () => {
  if (mongoose.connection.readyState === 1 && mongoose.connection.name === database && /^atomic_verify_conversation_\d+$/.test(database)) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
