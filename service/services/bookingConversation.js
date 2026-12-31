const Appointment = require('../models/appointment');
const { createRequest, localDate } = require('./appointments');
const { zone } = require('./calendar');

const fields = ['service', 'vehicle', 'day', 'time', 'notes'];
function mergeDraft(previous, decision) {
  const draft = decision.newRequest === true ? {} : { ...previous };
  if (decision.updates?.day && decision.updates.day !== previous.day && !decision.updates?.time) delete draft.time;
  for (const field of fields) {
    const value = decision.updates?.[field];
    if (typeof value === 'string' && value.trim() && value.length <= (field === 'notes' ? 1000 : 300)) draft[field] = value.trim();
  }
  if (decision.updates?.service && decision.updates.service !== previous.service) {
    delete draft.duration; delete draft.services; delete draft.durationUnknown;
  }
  if (Array.isArray(decision.updates?.services)) {
    draft.services = decision.updates.services;
    draft.durationUnknown = !draft.services.length || draft.services.some(s => !s.durationMinutes);
    if (!draft.durationUnknown) draft.duration = draft.services.reduce((sum, s) => sum + s.durationMinutes, 0);
    else delete draft.duration;
  }
  if (decision.updates?.durationUnknown) draft.durationUnknown = true;
  if (!draft.services?.length && /\+|todos los servicios|completo/i.test(draft.service || '')) draft.durationUnknown = true;
  if (draft.service && /^(todo|completo|servicio completo|todos los servicios)$/i.test(draft.service)) draft.durationUnknown = true;
  return draft;
}
function slotsList(slots) {
  const result = [];
  for (const [day, workers] of Object.entries(slots)) {
    const hours = [...new Set(Object.values(workers).flatMap(w => w.hours))].sort((a, b) => a - b);
    for (const hour of hours) result.push({ day, time: String(hour).padStart(2, '0') + ':00' });
  }
  return result.sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
}
function offer(draft, slots, preference) {
  const all = slotsList(slots);
  let choices = draft.day ? all.filter(s => s.day === draft.day) : all;
  const preferred = choices.filter(s => preference === 'afternoon' ? s.time >= '14:00' : preference === 'morning' ? s.time < '14:00' : true);
  const hasPreferred = preferred.length > 0;
  if (hasPreferred) choices = preferred;
  if (!choices.length) choices = all.filter(s => !draft.day || s.day >= draft.day);
  if (!choices.length) return 'No encuentro un hueco disponible en los próximos 60 días. ¿Quieres que te atienda una persona del taller?';
  const selected = draft.time && draft.day === choices[0].day
    ? choices.reduce((best, s) => Math.abs(minutes(s.time) - minutes(draft.time)) < Math.abs(minutes(best.time) - minutes(draft.time)) ? s : best)
    : choices[0];
  draft.proposedDay = selected.day;
  draft.proposedTime = selected.time;
  const when = selected.day.split('-').reverse().join('/');
  const prefix = !hasPreferred && preference === 'afternoon' ? 'No hay un hueco por la tarde para ese día. ' : '';
  return prefix + 'Tengo un hueco el ' + when + ' a las ' + selected.time + '. ¿Te viene bien?';
}
function minutes(time) { const [h, m] = time.split(':').map(Number); return h * 60 + m; }
function confirmation(appointment, user) {
  if (appointment.status !== 'confirmed') return 'Esa cita no está confirmada actualmente. ¿Quieres que busquemos otra fecha?';
  return 'Tu cita para ' + appointment.service + (appointment.vehicle ? ' (' + appointment.vehicle + ')' : '') + ' está confirmada para el ' + new Date(appointment.date).toLocaleString('es-ES', { timeZone: zone(user) }) + '. Si necesitas cambiarla o cancelarla, escríbenos.';
}
async function respond({ decision, previous = {}, slots, user, contactId, contactName, sourceMessageId, text = '' }) {
  decision = { ...decision, updates: { ...decision.updates } };
  const normalized = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const explicitTime = normalized.match(/\b(?:a las?|sobre las?)\s+(\d{1,2})(?::([0-5]\d))?\b/);
  const afternoon = /\b(?:por la tarde|de tarde)\b/.test(normalized);
  const morning = /\b(?:por la manana|de manana)\b/.test(normalized);
  if (afternoon || morning) {
    decision.intent = 'booking';
    decision.preference = afternoon ? 'afternoon' : 'morning';
    decision.acceptProposal = false;
    if (!explicitTime) delete decision.updates.time;
  }
  if (explicitTime) {
    let hour = Number(explicitTime[1]);
    if (afternoon && hour < 12) hour += 12;
    decision.updates.time = String(hour).padStart(2, '0') + ':' + (explicitTime[2] || '00');
    decision.preference = null;
  }
  if (text && decision.acceptProposal && !/\b(?:vale|si|ok|de acuerdo|perfecto|bien|adelante|reserva|reservala|me viene bien)\b/.test(normalized)) decision.acceptProposal = false;
  if (text && !explicitTime && !decision.acceptProposal && !previous.time && previous.proposedTime) delete decision.updates.time;
  const draft = decision.intent === 'booking' ? mergeDraft(previous, decision) : { ...previous };
  if ((afternoon || morning) && !explicitTime && !draft.appointmentId) delete draft.time;
  const result = reply => ({ reply, bookingDraft: draft });
  if (decision.intent !== 'booking') {
    let reply = typeof decision.reply === 'string' ? decision.reply.trim() : '';
    // Booking confirmations are produced exclusively from persisted appointments below.
    if (/(?:he|hemos)\s+(?:reservado|confirmado|agendado|registrado)|(?:cita|reserva)\s+(?:ya\s+)?(?:está|queda|ha quedado)\s+(?:confirmada|reservada|agendada)|te\s+(?:confirmo|reservo|agendo)|(?:cita|reserva)\s+confirmada/i.test(reply)) {
      if (draft.appointmentId) {
        const booked = await Appointment.findOne({ _id: draft.appointmentId, userId: user.id, clientPhone: contactId });
        if (booked) return result(confirmation(booked, user));
      }
      reply = 'Todavía no he confirmado una cita nueva. ' + (draft.day && draft.time ? 'Tengo anotado el ' + draft.day + ' a las ' + draft.time + '. ¿Quieres que la reserve?' : '¿Quieres que busquemos un hueco?');
    }
    return result(reply || '¿En qué puedo ayudarte?');
  }
  if (decision.acceptProposal === true && previous.proposedDay && previous.proposedTime) {
    if (!decision.updates?.day) draft.day = previous.proposedDay;
    if (!decision.updates?.time) draft.time = previous.proposedTime;
  }
  if (draft.appointmentId) {
    const booked = await Appointment.findOne({ _id: draft.appointmentId, userId: user.id, clientPhone: contactId });
    if (booked) {
      const requestedDate = draft.day && draft.time ? (() => { try { return +localDate(draft.day, draft.time, zone(user)); } catch { return NaN; } })() : +booked.date;
      const normalize = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
      const changed = decision.preference || requestedDate !== +new Date(booked.date) || normalize(draft.service) !== normalize(booked.service) || normalize(draft.vehicle) !== normalize(booked.vehicle);
      if (changed) return { reply: confirmation(booked, user) + ' El cambio solicitado todavía no se ha guardado. ¿Quieres que te atienda una persona del taller?', bookingDraft: previous };
      return result(confirmation(booked, user));
    }
    delete draft.appointmentId;
  }
  const missing = [];
  if (draft.durationUnknown) {
    delete draft.proposedDay; delete draft.proposedTime;
    return result('Tengo anotado ' + (draft.service || 'el conjunto de servicios') + (draft.vehicle ? ' para tu ' + draft.vehicle : '') + '. Falta confirmar la duración de ' + (draft.services?.filter(s => !s.durationMinutes).map(s => s.name).join(', ') || 'estos trabajos') + '. El taller debe indicar esos tiempos antes de que pueda ofrecerte un hueco suficiente. ¿Quieres que te atienda una persona del taller?');
  }
  if (draft.duration > 240) return result('Los servicios solicitados suman ' + draft.duration + ' minutos. El taller debe organizar esta intervención en varios bloques. ¿Quieres que te atienda una persona del taller?');
  if (!draft.service) missing.push('qué servicio necesitas');
  if (user.businessType !== 'clinica' && !draft.vehicle) missing.push('la marca y el modelo del vehículo');
  if (!draft.day || !draft.time || decision.preference) {
    const reply = offer(draft, slots, decision.preference);
    // A suggested slot is not treated as an accepted booking.
    return result(reply + (missing.length ? ' Indícame también ' + missing.join(' y ') + '.' : ''));
  }
  if (missing.length) return result('Tengo anotado el ' + draft.day.split('-').reverse().join('/') + ' a las ' + draft.time + '. Para reservarlo solo me falta ' + missing.join(' y ') + '.');
  try {
    localDate(draft.day, draft.time, zone(user));
    const appointment = await createRequest(user, contactId, contactName, draft, sourceMessageId);
    draft.appointmentId = String(appointment._id);
    delete draft.proposedDay; delete draft.proposedTime;
    return { ...result(confirmation(appointment, user)), appointment };
  } catch (error) {
    if (![400, 409].includes(error.status)) return result('No he podido guardar la cita. Tus datos siguen anotados. ¿Quieres que te atienda una persona del taller?');
    const alternatives = offer(draft, slots);
    delete draft.time;
    return result('No puedo reservar ese horario. ' + alternatives);
  }
}
module.exports = { respond, mergeDraft, slotsList };
