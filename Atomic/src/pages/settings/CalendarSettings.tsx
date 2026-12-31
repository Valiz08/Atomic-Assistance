import { useEffect, useState } from 'react';
import styles from './settings.module.css';

type Closure = { start: string; end: string; name: string };
type Config = { country: string; state: string; municipality: string; timeZone: string; reviewedYears: number[]; closures: Closure[] };
const empty: Config = { country: 'ES', state: '', municipality: '', timeZone: 'Europe/Madrid', reviewedYears: [], closures: [] };

export default function CalendarSettings() {
  const [config, setConfig] = useState<Config>(empty);
  const [countries, setCountries] = useState<Record<string, string>>({});
  const [states, setStates] = useState<Record<string, string>>({});
  const [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]);
  const [year, setYear] = useState<number | null>(null);
  const [currentYear, setCurrentYear] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [closure, setClosure] = useState<Closure>({ start: '', end: '', name: '' });
  useEffect(() => {
    let active = true;
    fetch('/api/calendar-settings' + (year === null ? '' : '?year=' + year)).then(async r => {
      if (!r.ok) throw new Error('No se pudo cargar el calendario.');
      const data = await r.json();
      if (!active) return;
      if (!loaded) { setConfig({ ...empty, ...data.calendar }); setCountries(data.countries); setStates(data.states); setLoaded(true); }
      setCurrentYear(data.currentYear);
      if (year === null) setYear(data.year);
      setHolidays(data.holidays);
    }).catch(e => { if (active) setMessage(e.message); });
    return () => { active = false; };
  }, [year]);
  const change = (patch: Partial<Config>) => {
    setMessage('');
    const locationChanged = ['country', 'state', 'municipality', 'timeZone'].some(key => key in patch);
    if (locationChanged) setHolidays([]);
    setConfig(c => ({ ...c, ...patch, reviewedYears: locationChanged ? [] : c.reviewedYears }));
  };
  return <section className={styles.whatsappPanel}>
    <h3>Ubicación, festivos y cierres</h3>
    <p>Los festivos nacionales y autonómicos se calculan según la ubicación. Añade los festivos municipales y cierres del taller y revisa los festivos locales de cada año.</p>
    {!config.reviewedYears.includes(year ?? 0) && <p role="status">Revisa los festivos locales de {year}. Este aviso no bloquea las reservas; solo se cierran los festivos registrados y los intervalos de cierre.</p>}
    <fieldset disabled={busy || !loaded} style={{ border: 0, padding: 0, display: 'grid', gap: 12 }}>
      <label>País <select className={styles.formInput} value={config.country} onChange={async e => {
        const country = e.target.value;
        change({ country, state: '' }); setBusy(true);
        try { const r = await fetch('/api/calendar-settings?country=' + encodeURIComponent(country)); if (!r.ok) throw new Error('No se pudieron cargar las regiones.'); setStates((await r.json()).states); }
        catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
      }}>{Object.entries(countries).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label>Comunidad o región <select className={styles.formInput} value={config.state} onChange={e => change({ state: e.target.value })}>
        <option value="">Selecciona una región</option>{Object.entries(states).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Municipio <input className={styles.formInput} value={config.municipality} onChange={e => change({ municipality: e.target.value })} /></label>
      <label>Zona horaria <input className={styles.formInput} list="timezones" value={config.timeZone} onChange={e => change({ timeZone: e.target.value })} /></label>
      <datalist id="timezones"><option>Europe/Madrid</option><option>Atlantic/Canary</option><option>Europe/Lisbon</option></datalist>
      <label>Año del calendario <select className={styles.formInput} value={year ?? ""} onChange={e => setYear(Number(e.target.value))}>{currentYear !== null && [currentYear, currentYear + 1].map(y => <option key={y} value={y}>{y}{y === currentYear ? " · Año actual" : " · Próximo año"}</option>)}</select></label>
      {holidays.length > 0 && <details><summary>Festivos nacionales y autonómicos de {year}</summary><ul>{holidays.map(h => <li key={h.date + h.name}>{h.date} · {h.name}</li>)}</ul></details>}
      <p>Festivos municipales, vacaciones y otros cierres. Las fechas de inicio y fin están incluidas en el cierre.</p>
      {config.closures.map((c, i) => <div key={i}>{c.start} — {c.end} · {c.name} <button type="button" onClick={() => change({ closures: config.closures.filter((_, n) => n !== i) })}>Quitar</button></div>)}
      <label>Desde <input className={styles.formInput} type="date" value={closure.start} onChange={e => setClosure(c => ({ ...c, start: e.target.value, end: c.end || e.target.value }))} /></label>
      <label>Hasta <input className={styles.formInput} type="date" min={closure.start} value={closure.end} onChange={e => setClosure(c => ({ ...c, end: e.target.value }))} /></label>
      <label>Motivo <input className={styles.formInput} value={closure.name} placeholder="Festivo local, vacaciones…" onChange={e => setClosure(c => ({ ...c, name: e.target.value }))} /></label>
      <button type="button" className={styles.uploadBtn} disabled={!closure.start || !closure.end || !closure.name.trim() || closure.end < closure.start} onClick={() => { change({ closures: [...config.closures, closure] }); setClosure({ start: '', end: '', name: '' }); }}>Añadir cierre</button>
      <label><input type="checkbox" checked={config.reviewedYears.includes(year ?? 0)} onChange={e => setConfig(c => ({ ...c, reviewedYears: e.target.checked ? [...c.reviewedYears, year ?? 0] : c.reviewedYears.filter(y => y !== year) }))} /> He comprobado e incorporado los festivos locales de {year}</label>
      <button className={styles.uploadBtn} onClick={async () => {
        setBusy(true); setMessage('');
        try {
          const r = await fetch('/api/calendar-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ calendar: config }) });
          const result = await r.json(); if (!r.ok) throw new Error(result.message || 'No se pudo guardar.');
          setConfig({ ...empty, ...result.calendar }); setMessage('Calendario guardado.');
          const refreshed = await fetch('/api/calendar-settings?year=' + year); if (refreshed.ok) setHolidays((await refreshed.json()).holidays);
        } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? 'Guardando…' : 'Guardar calendario'}</button>
    </fieldset>
    {message && <p role="status">{message}</p>}
  </section>;
}
