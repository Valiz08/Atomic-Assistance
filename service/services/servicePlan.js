// Resolve customer language and validate durations against the supplied business documents.
const normalize = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/diagnostico electronico/g, 'diagnosis electronica').replace(/pre[ -]?itv/g, 'pre-itv').replace(/\s+/g, ' ').trim();
function vehicle(value) {
  const s = String(value || '').trim();
  return /\bpolo\b/i.test(s) && !/\bvolkswagen\b/i.test(s) ? s.replace(/\b(?:un |mi )?polo\b/i, 'Volkswagen Polo') : s;
}
function plan(items, context) {
  if (!Array.isArray(items) || !items.length || items.length > 30) return null;
  const source = normalize(context); const seen = new Set();
  if (items.some(i => typeof i?.name !== 'string' || !normalize(i.name) || !source.includes(normalize(i.name)))) return null;
  return items.filter(i => typeof i?.name === 'string' && normalize(i.name) && source.includes(normalize(i.name))).flatMap(i => {
    const name = i.name.trim().slice(0, 150), key = normalize(name);
    if (seen.has(key)) return []; seen.add(key);
    let quote = normalize(i.durationSource);
    // Prefer a complete literal sentence from the source when it contains a time.
    // This avoids relying on the model to copy punctuation or numeric JSON fields.
    const position = source.indexOf(key);
    const sentence = source.slice(position).split(/[\n.!?]/)[0];
    if (sentence.length <= 300 && /\b\d+\s*(minutos?|min\b|horas?|h\b)/.test(sentence)) quote = sentence;
    const times = [...quote.matchAll(/\b(\d+(?:[.,]\d+)?)\s*(minutos?|min\b|horas?|h\b)/g)].map(m => Number(m[1].replace(',', '.')) * (/^h/.test(m[2]) ? 60 : 1));
    const duration = times.length === 1 ? times[0] : null;
    const valid = quote && quote.length <= 300 && source.includes(quote) && quote.includes(key) && times.length === 1 && Number.isInteger(duration) && duration > 0;
    // Per-unit work needs a customer-specified quantity; never assume four tyres.
    const perUnit = /por rueda|por unidad|cada rueda/.test(quote);
    return [{ name, durationMinutes: valid && !perUnit ? duration : null, durationSource: valid ? quote : '' }];
  });
}
function enrich(decision, previous, text, context) {
  const updates = { ...decision.updates };
  if (updates.vehicle) updates.vehicle = vehicle(updates.vehicle);
  else if (/\bpolo\b/i.test(text)) {
    const year = text.match(/\b(?:19|20)\d{2}\b/)?.[0] || previous.vehicle?.match(/\b(?:19|20)\d{2}\b/)?.[0];
    updates.vehicle = 'Volkswagen Polo' + (year ? ' ' + year : '');
  }
  if (updates.vehicle && previous.vehicle && /\bpolo\b/i.test(updates.vehicle) && !/\b(?:19|20)\d{2}\b/.test(updates.vehicle)) {
    const year = previous.vehicle.match(/\b(?:19|20)\d{2}\b/)?.[0]; if (year) updates.vehicle += ' ' + year;
  }
  const candidates = updates.services || (!updates.service || updates.service === previous.service ? previous.services : null);
  const selection = plan(candidates, context);
  if (selection?.length) { updates.services = selection; updates.service = selection.map(s => s.name).join(' + '); }
  else { delete updates.services; if (candidates?.length) updates.durationUnknown = true; }
  const all = /\b(todos los servicios|todo|un completo|hazme un completo)\b/i.test(text) && decision.intent === 'booking';
  if (all && !selection?.length) { updates.service = 'Todos los servicios solicitados'; updates.services = []; updates.durationUnknown = true; }
  return { ...decision, updates, ...(all || (/\bpolo\b/i.test(text) && previous.proposedDay) ? { intent: 'booking' } : {}) };
}
module.exports = { vehicle, plan, enrich };
