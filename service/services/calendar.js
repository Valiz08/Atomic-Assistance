const Holidays = require('date-holidays');

const invalid = message => { throw Object.assign(new Error(message), { status: 400 }); };
const dateKey = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+new Date(value)) && new Date(value).toISOString().slice(0, 10) === value;
const zone = user => user.calendar?.timeZone || 'Europe/Madrid';
const cache = new Map();

function options(country = 'ES') {
  const hd = new Holidays();
  return { countries: hd.getCountries('es'), states: hd.getStates(country, 'es') || {} };
}

function validateCalendar(input) {
  if (!input || typeof input !== 'object') invalid('Indica la ubicación del taller.');
  const { country, state, municipality, timeZone, reviewedYears, closures } = input;
  const choices = options(country);
  if (!choices.countries[country] || (Object.keys(choices.states).length && !choices.states[state])) invalid('Selecciona un país y una región válidos.');
  if (typeof municipality !== 'string' || !municipality.trim() || municipality.length > 120) invalid('Indica el municipio.');
  try { new Intl.DateTimeFormat('es', { timeZone }).format(); } catch { invalid('Zona horaria inválida.'); }
  if (typeof timeZone !== 'string' || !timeZone) invalid('Indica la zona horaria.');
  if (!Array.isArray(reviewedYears) || reviewedYears.some(y => !Number.isInteger(y) || y < 2020 || y > 2100)) invalid('Años de calendario inválidos.');
  if (!Array.isArray(closures) || closures.length > 500) invalid('Lista de cierres inválida.');
  const clean = closures.map(c => {
    if (!dateKey(c.start) || !dateKey(c.end) || c.end < c.start || typeof c.name !== 'string' || !c.name.trim() || c.name.length > 200) invalid('Revisa las fechas y el nombre de cada cierre.');
    return { start: c.start, end: c.end, name: c.name.trim() };
  });
  return { country, state: state || '', municipality: municipality.trim(), timeZone, reviewedYears: [...new Set(reviewedYears)], closures: clean };
}

function holidays(user, year) {
  const c = user.calendar;
  if (!c?.country) return [];
  const key = JSON.stringify([c.country, c.state, year]);
  if (!cache.has(key)) {
    const hd = new Holidays(c.country, c.state || undefined, { languages: ['es'] });
    const days = hd.getHolidays(year).filter(h => h.type === 'public').map(h => ({ date: h.date.slice(0, 10), name: h.name }));
    if (cache.size > 200) cache.clear();
    cache.set(key, days);
  }
  return cache.get(key);
}

function closureReason(user, day) {
  const c = user.calendar;
  if (!c?.country || !c.municipality) return 'El taller debe configurar su ubicación antes de reservar.';
  const closure = c.closures?.find(d => d.start <= day && d.end >= day);
  if (closure) return 'El taller está cerrado por ' + closure.name + '.';
  const holiday = holidays(user, Number(day.slice(0, 4))).find(h => h.date === day);
  return holiday ? 'El taller está cerrado por ' + holiday.name + '.' : null;
}

module.exports = { options, validateCalendar, holidays, closureReason, zone };
