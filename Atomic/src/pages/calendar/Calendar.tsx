import { io } from 'socket.io-client';
import { useSelector } from "react-redux";
import Header from "../../components/header/header";
import { useAppointments } from "../../hooks/useAppointments";
import { useWorkers } from "../../hooks/useWorkers";
import type { Worker } from "../../hooks/useWorkers";
import { useBusinessHours } from "../../hooks/useBusinessHours";
import type { DaySchedule } from "../../hooks/useBusinessHours";
import styles from "./calendar.module.css";
import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { RootState } from "../../store/store";

const FALLBACK_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const SERVICES_TALLER = [
  'Revisión general', 'Cambio de aceite', 'Cambio de frenos',
  'Cambio de neumáticos', 'Diagnóstico eléctrico', 'Reparación motor',
  'ITV (preparación)', 'Aire acondicionado', 'Otro',
];
const SERVICES_CLINICA = [
  'Sesión fisioterapia', 'Consulta psicología', 'Consulta nutrición',
  'Masaje terapéutico', 'Osteopatía', 'Rehabilitación',
  'Primera visita', 'Revisión', 'Otro',
];
const DURATIONS = [
  { label: '30 min', value: 30 }, { label: '1 hora', value: 60 },
  { label: '1.5 horas', value: 90 }, { label: '2 horas', value: 120 },
  { label: '3 horas', value: 180 }, { label: '4 horas', value: 240 },
];

interface Appointment {
  _id: string;
  clientName: string;
  clientPhone: string;
  service: string;
  date: string;
  duration: number;
  status: 'pending' | 'confirmed' | 'cancelled';
  notes: string;
  workerId: string | null;
  workerName: string | null;
  source: string;
  vehicle?: string;
  notification?: string;
  decidedAt?: string;
  reminderState?: string;
}

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  d.setHours(0, 0, 0, 0);
  return d;
}

function getWeekDates(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

const statusLabel: Record<string, string> = {
  confirmed: 'Confirmada', pending: 'Pendiente', cancelled: 'Cancelada',
};

// Pill color per worker index (cycles)
const WORKER_COLORS = [
  '#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899',
];

export default function CalendarPage() {
  const session = useSelector((state: RootState) => state.user.session);
  const isRestaurant = session?.businessType === 'restaurante';
  const isClinica = session?.businessType === 'clinica';
  const SERVICES = isRestaurant ? ['Reserva de mesa'] : isClinica ? SERVICES_CLINICA : SERVICES_TALLER;
  const workerLabel = isRestaurant ? 'empleado' : isClinica ? 'especialista' : 'mecánico';
  const workersLabel = isRestaurant ? 'empleados' : isClinica ? 'especialistas' : 'mecánicos';

  const { getAppointments, getPending, createAppointment, updateAppointment, deleteAppointment } = useAppointments();
  const { getWorkers } = useWorkers();
  const { getHours } = useBusinessHours();

  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [pending, setPending] = useState<Appointment[]>([]);
  const [error, setError] = useState('');
  const actionLock = useRef(false);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [businessHours, setBusinessHours] = useState<DaySchedule[]>([]);
  const [timeZone, setTimeZone] = useState('Europe/Madrid');
  const [closedDates, setClosedDates] = useState<Record<string, string>>({});
  const [calendarReady, setCalendarReady] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [creating, setCreating] = useState<{ date: Date; worker: Worker | null } | null>(null);
  const [form, setForm] = useState({
    clientName: '', clientPhone: '', service: SERVICES[0],
    duration: 60, notes: '', vehicle: '', workerId: '', workerName: '',
    formDate: '', formTime: '',
  });
  const [saving, setSaving] = useState(false);

  const weekDates = getWeekDates(weekStart);
  const today = new Date();

  // Workers as effective columns (1 fallback if none configured)
  const effectiveWorkers: (Worker | null)[] = workers.length > 0 ? workers : [null];
  const numCols = effectiveWorkers.length;

  const loadAll = useCallback(async () => {
    if (!session?.id) return;
    try {
      const [workerList, hoursList] = await Promise.all([
        getWorkers(session.id),
        getHours(session.id),
      ]);
      setWorkers(workerList);
      setBusinessHours(hoursList);
      const start = new Date(weekStart);
      const end = new Date(weekStart);
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      const years = [...new Set([start.getFullYear(), end.getFullYear()])];
      const calendarData = await Promise.all(years.map(async year => {
        const r = await fetch('/api/calendar-settings?year=' + year);
        if (!r.ok) throw new Error('No se pudo cargar el calendario de festivos.');
        return r.json();
      }));
      const config = calendarData[0].calendar;
      setTimeZone(config.timeZone || 'Europe/Madrid');
      const closed: Record<string, string> = {};
      for (const date of getWeekDates(weekStart)) {
        const key = dayKey(date);
        const holiday = calendarData.flatMap(c => c.holidays).find(h => h.date === key);
        const closure = config.closures?.find((c: { start: string; end: string; name: string }) => c.start <= key && c.end >= key);
        if (!config.municipality || !config.country) closed[key] = 'Ubicación del taller pendiente de configurar';
        else if (closure || holiday) closed[key] = (closure || holiday).name;
      }
      setClosedDates(closed); setCalendarReady(true);
      const data = await getAppointments(session.id, dayKey(start), dayKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1)));
      const requests = await getPending(session.id);
      setAppointments(data);
      setPending(requests);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Error al cargar la agenda.'); }
  }, [session?.id, weekStart, getWorkers, getHours, getAppointments, getPending]);

  useEffect(() => {
    const socket = io(window.location.origin);
    socket.on('connect', loadAll);
    socket.on('appointment_created', loadAll);
    socket.on('calendar_changed', loadAll);
    void loadAll();
    return () => { socket.disconnect(); };
  }, [loadAll]);

  const getApptsAt = (day: Date, hour: number, worker: Worker | null): Appointment[] =>
    appointments.filter(a => {
      if (a.status !== 'confirmed') return false;
      const d = civilDate(a.date);
      const slot = new Date(day);
      slot.setHours(hour, 0, 0, 0);
      const hourMatch = +d < +slot + 3600000 && +d + a.duration * 60000 > +slot;
      if (!hourMatch) return false;
      if (worker === null) return !a.workerId; // unassigned slot
      return a.workerId === worker.id || (!a.workerId && workers.length === 0);
    });

  const openCreateModal = (date: Date, worker: Worker | null) => {
    setError('');
    const pad = (n: number) => n.toString().padStart(2, '0');
    const formDate = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const formTime = `${pad(date.getHours())}:00`;
    setEditingId(null);
    setCreating({ date, worker });
    setForm({
      clientName: '', clientPhone: '', service: SERVICES[0], duration: 60, notes: '', vehicle: '',
      workerId: worker?.id || '',
      workerName: worker?.name || '',
      formDate,
      formTime,
    });
  };

  const handleCellClick = (day: Date, hour: number, worker: Worker | null) => {
    const existing = getApptsAt(day, hour, worker)[0];
    if (existing) {
      setSelected(existing);
    } else {
      const date = new Date(day);
      date.setHours(hour, 0, 0, 0);
      openCreateModal(date, worker);
    }
  };

  const handleNewApptBtn = () => {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    openCreateModal(now, workers[0] ?? null);
  };

  const handleCreate = async () => {
    if (!form.clientName || !session?.id || !form.formDate || !form.formTime) return;
    if (actionLock.current) return;
    actionLock.current = true;
    setError('');
    setSaving(true);
    try {
      const [h, m] = form.formTime.split(':').map(Number);
      const apptDate = new Date(form.formDate);
      apptDate.setHours(h, m, 0, 0);
      const payload = {
        userId: session.id,
        clientName: form.clientName,
        clientPhone: form.clientPhone,
        service: form.service,
        date: apptDate.toISOString(),
        day: form.formDate, time: form.formTime,
        duration: form.duration,
        notes: form.notes,
        vehicle: form.vehicle,
        workerId: form.workerId || undefined,
        workerName: form.workerName || undefined,
      };
      if (editingId) await updateAppointment(editingId, payload); else await createAppointment(payload);
      setCreating(null);
      await loadAll();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Error al guardar.'); }
    finally { actionLock.current = false; setSaving(false); }
  };

  const dayKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  const civilDate = (value: string) => new Date(new Date(value).toLocaleString('sv-SE', { timeZone }).replace(' ', 'T'));
  const editSelected = () => {
    if (!selected) return;
    const date = civilDate(selected.date);
    openCreateModal(date, workers.find(w => w.id === selected.workerId) || null);
    setEditingId(selected._id);
    setForm({ clientName: selected.clientName, clientPhone: selected.clientPhone, service: selected.service, duration: selected.duration, notes: selected.notes, vehicle: selected.vehicle || '', workerId: selected.workerId || '', workerName: selected.workerName || '', formDate: dayKey(date), formTime: date.toTimeString().slice(0, 5) });
    setSelected(null);
  };

  const handleStatusChange = async (status: string) => {
    if (!selected || actionLock.current) return;
    actionLock.current = true;
    setSaving(true);
    setError('');
    try {
      const data = await updateAppointment(selected._id, {
        status, expectedStatus: selected.status,
        ...(status === 'confirmed' && selected.status === 'pending' && {
          duration: selected.duration, workerId: selected.workerId,
        }),
      });
      setSelected(data);
      await loadAll();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Error al actualizar.'); }
    finally { actionLock.current = false; setSaving(false); }
  };

  const handleDelete = async () => {
    if (!selected || actionLock.current) return;
    actionLock.current = true;
    setSaving(true);
    setError('');
    try {
      await deleteAppointment(selected._id);
      setSelected(null);
      await loadAll();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Error al eliminar.'); }
    finally { actionLock.current = false; setSaving(false); }
  };

  // Rango de horas visible = unión de todos los días activos
  const visibleHours = (() => {
    const enabled = businessHours.filter(s => s.enabled);
    if (enabled.length === 0) return FALLBACK_HOURS;
    const min = Math.min(...enabled.map(s => s.open));
    const max = Math.max(...enabled.map(s => s.close));
    return Array.from({ length: max - min }, (_, i) => min + i);
  })();

  const scheduleFor = (day: Date): DaySchedule | undefined =>
    businessHours.find(s => s.day === day.getDay());

  // Día entero cerrado (enabled=false en la config)
  const isDayClosed = (day: Date): boolean => {
    if (!calendarReady || closedDates[dayKey(day)]) return true;
    if (businessHours.length === 0) return false;
    const s = scheduleFor(day);
    return !s || !s.enabled;
  };

  // Celda concreta fuera del rango horario (pero el día sí está abierto)
  const isOutsideHours = (day: Date, hour: number): boolean => {
    if (businessHours.length === 0) return false;
    const s = scheduleFor(day);
    if (!s || !s.enabled) return false; // isDayClosed ya lo gestiona
    return hour < s.open || hour >= s.close;
  };

  const workerColor = (workerId: string | null) => {
    if (!workerId) return WORKER_COLORS[0];
    const idx = workers.findIndex(w => w.id === workerId);
    return WORKER_COLORS[idx >= 0 ? idx % WORKER_COLORS.length : 0];
  };

  const weekLabel = `${weekDates[0].getDate()} ${MONTH_NAMES[weekDates[0].getMonth()]} – ${weekDates[6].getDate()} ${MONTH_NAMES[weekDates[6].getMonth()]} ${weekDates[6].getFullYear()}`;

  return (
    <>
      <Header />
      <section className={styles.page}>

        {/* ── HEADER ── */}
        <div className={styles.pageHeader}>
          <div>
            <h2 className={styles.pageTitle}>Agenda</h2>
            <p className={styles.pageSubtitle}>
              {workers.length > 0
                ? `${workers.length} ${workers.length > 1 ? workersLabel : workerLabel}: ${workers.map(w => w.name).join(', ')}`
                : `Configura ${workersLabel} en Ajustes para ver sub-columnas`}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div className={styles.weekNav}>
              <button className={styles.navBtn} onClick={() => { const d = new Date(weekStart); d.setDate(d.getDate() - 7); setWeekStart(d); }}>‹</button>
              <span className={styles.weekLabel}>{weekLabel}</span>
              <button className={styles.navBtn} onClick={() => { const d = new Date(weekStart); d.setDate(d.getDate() + 7); setWeekStart(d); }}>›</button>
              <button className={styles.todayBtn} onClick={() => setWeekStart(getWeekStart(new Date()))}>Hoy</button>
            </div>
            <button className={styles.btnPrimary} onClick={handleNewApptBtn}>+ Nueva cita</button>
          </div>
        </div>

        {error && <p role="alert">{error} <button type="button" onClick={() => { setError(''); void loadAll(); }}>Actualizar agenda</button></p>}
        <section className={styles.requests} aria-label="Solicitudes pendientes">
          <h3>Reservas anteriores sin agendar · {pending.length}</h3>
          {pending.length === 0 && <p>Las nuevas citas se confirman automáticamente.</p>}
          <div className={styles.requestList}>
            {pending.map(request => <button key={request._id} className={styles.requestCard} onClick={() => { setError(''); setSelected(request); }}>
              <strong>{request.clientName} · {request.service}</strong>
              <span>{request.vehicle || request.clientPhone}</span>
              <span>{new Date(request.date).toLocaleString('es-ES', { timeZone })} · {timeZone}</span>
              <span>Revisar y reprogramar</span>
            </button>)}
          </div>
        </section>
        {appointments.some(a => a.notification === 'failed' || a.notification === 'pending') && <section className={styles.requests} aria-label="Avisos de notificación">
          <h3>Avisos al cliente por revisar</h3>
          {appointments.filter(a => a.notification === 'failed' || a.notification === 'pending').map(a => <button className={styles.requestCard} key={a._id} onClick={() => { setError(''); setSelected(a); }}>{a.clientName} · {a.service} · Revisar aviso</button>)}
        </section>}

        {/* ── LEGEND ── */}
        <div className={styles.legend}>
          <span className={styles.legendItem}><span className={`${styles.dot} ${styles.dotConfirmed}`} />Confirmada</span>
          <span className={styles.legendItem}><span className={`${styles.dot} ${styles.dotPending}`} />Pendiente</span>
          <span className={styles.legendItem}><span className={`${styles.dot} ${styles.dotCancelled}`} />Cancelada</span>
          {workers.length > 0 && workers.map((w, i) => (
            <span key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span className={styles.dot} style={{ background: WORKER_COLORS[i % WORKER_COLORS.length] }} />
              {w.name}
            </span>
          ))}
        </div>

        {/* ── CALENDAR ── */}
        <div className={styles.calendarWrap}>
          <div
            className={styles.calendar}
            style={{ gridTemplateColumns: `56px repeat(${7 * numCols}, 1fr)` }}
          >
            {/* ── Corner ── */}
            <div
              className={styles.corner}
              style={workers.length > 0 ? { gridRow: '1 / 3', gridColumn: '1' } : {}}
            />

            {/* ── Day headers — forced to row 1, each spans numCols ── */}
            {weekDates.map((day, i) => {
              const dayClosed = isDayClosed(day);
              return (
                <div
                  key={i}
                  className={`${styles.dayHeader} ${sameDay(day, today) ? styles.dayHeaderToday : ''} ${dayClosed ? styles.dayHeaderClosed : ''}`}
                  style={{ gridRow: 1, gridColumn: `span ${numCols}` }}
                >
                  <span className={styles.dayName}>{DAY_NAMES[i]}</span>
                  <span className={`${styles.dayNum} ${sameDay(day, today) ? styles.dayNumToday : ''}`}>
                    {day.getDate()}
                  </span>
                  {dayClosed && <span className={styles.closedBadge} title={closedDates[dayKey(day)]}>Cerrado</span>}
                </div>
              );
            })}

            {/* ── Worker sub-headers — forced to row 2, no extra corner div ── */}
            {workers.length > 0 && weekDates.flatMap((day, di) =>
              workers.map((w, wi) => (
                <div
                  key={`wh-${di}-${wi}`}
                  className={`${styles.workerHeader} ${isDayClosed(day) ? styles.workerHeaderClosed : ''}`}
                  style={{ gridRow: 2, borderTopColor: isDayClosed(day) ? 'transparent' : WORKER_COLORS[wi % WORKER_COLORS.length] }}
                >
                  {w.name}
                </div>
              ))
            )}

            {/* ── Hour rows ── */}
            {visibleHours.map(hour => (
              <React.Fragment key={hour}>
                <div className={styles.timeCell}>
                  {`${hour.toString().padStart(2, '0')}:00`}
                </div>
                {weekDates.flatMap((day, di) =>
                  effectiveWorkers.map((worker, wi) => {
                    const cellAppointments = getApptsAt(day, hour, worker);
                    const isPast = day < today && !sameDay(day, today);
                    const dayClosed = isDayClosed(day);
                    const hourOutside = !dayClosed && isOutsideHours(day, hour);
                    const blocked = isPast || dayClosed || hourOutside;
                    return (
                      <div
                        key={`${di}-${wi}`}
                        className={`${styles.cell} ${isPast ? styles.cellPast : ''} ${dayClosed ? styles.cellDayClosed : ''} ${hourOutside ? styles.cellHourOutside : ''} ${!cellAppointments.length && !blocked ? styles.cellEmpty : ''}`}
                        onClick={() => !blocked && handleCellClick(day, hour, worker)}
                      >
                        {cellAppointments.map(appt => (
                          <div key={appt._id} role="button" tabIndex={0}
                            onClick={event => { event.stopPropagation(); setError(''); setSelected(appt); }}
                            onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); setError(''); setSelected(appt); } }}
                            className={`${styles.appt} ${styles[`appt_${appt.status}`]}`}
                            style={appt.status !== 'cancelled'
                              ? { borderLeftColor: workerColor(appt.workerId) }
                              : undefined}
                          >
                            <span className={styles.apptTime}>
                              {`${civilDate(appt.date).getHours().toString().padStart(2, '0')}:00`}
                              {appt.duration !== 60 ? ` · ${appt.duration < 60 ? `${appt.duration}m` : `${appt.duration / 60}h`}` : ''}
                              {appt.source === 'whatsapp' && ' · WA'}
                            </span>
                            <span className={styles.apptName}>{appt.clientName}</span>
                            <span className={styles.apptService}>{appt.service}</span>
                            {appt.clientPhone && <span className={styles.apptPhone}>{appt.clientPhone}</span>}
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
              </React.Fragment>
            ))}
          </div>
        </div>

        {appointments.some(a => a.status === 'cancelled') && <section className={styles.requests}>
          <h3>Solicitudes rechazadas o canceladas de esta semana</h3>
          <div className={styles.requestList}>{appointments.filter(a => a.status === 'cancelled').map(a =>
            <button key={a._id} className={styles.requestCard} onClick={() => { setError(''); setSelected(a); }}>
              {a.clientName} · {a.service} · {new Date(a.date).toLocaleString('es-ES')}
            </button>
          )}</div>
        </section>}

        {/* ── CREATE MODAL ── */}
        {creating && (
          <div className={styles.overlay} onClick={() => { if (!saving) setCreating(null); }}>
            <div className={styles.modal} onClick={e => e.stopPropagation()}>
              <div className={styles.modalHeader}>
                <span className={styles.modalTitle}>{editingId ? 'Modificar cita' : 'Nueva cita'}</span>
              </div>

              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Fecha *</label>
                  <input type="date" className={styles.formInput} value={form.formDate}
                    onChange={e => setForm(f => ({ ...f, formDate: e.target.value }))} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel} htmlFor="appointment-time">Hora *</label>
                  <input id="appointment-time" type="time" step="900" className={styles.formInput} value={form.formTime} onChange={e => setForm(f => ({ ...f, formTime: e.target.value }))} />
                </div>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel} htmlFor="appointment-name">Nombre del cliente *</label>
                <input id="appointment-name" className={styles.formInput} value={form.clientName}
                  onChange={e => setForm(f => ({ ...f, clientName: e.target.value }))}
                  placeholder="Ej: María García" autoFocus />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Teléfono</label>
                <input className={styles.formInput} value={form.clientPhone}
                  onChange={e => setForm(f => ({ ...f, clientPhone: e.target.value }))}
                  placeholder="Ej: 612 345 678" />
              </div>

              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Servicio</label>
                  <select className={styles.formInput} value={form.service}
                    onChange={e => setForm(f => ({ ...f, service: e.target.value }))}>
                    {SERVICES.map(s => <option key={s}>{s}</option>)}
                  </select>
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Duración</label>
                  <select className={styles.formInput} value={form.duration}
                    onChange={e => setForm(f => ({ ...f, duration: Number(e.target.value) }))}>
                    {DURATIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                </div>
              </div>

              {workers.length > 0 && (
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Mecánico</label>
                  <select className={styles.formInput} value={form.workerId}
                    onChange={e => {
                      const w = workers.find(w => w.id === e.target.value);
                      setForm(f => ({ ...f, workerId: e.target.value, workerName: w?.name || '' }));
                    }}>
                    <option value="">Sin asignar</option>
                    {workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
              )}

              {!isClinica && !isRestaurant && <div className={styles.formGroup}><label className={styles.formLabel}>Vehículo</label><input className={styles.formInput} value={form.vehicle} onChange={e => setForm(f => ({ ...f, vehicle: e.target.value }))} placeholder="Marca y modelo" /></div>}
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Notas</label>
                <textarea className={`${styles.formInput} ${styles.formTextarea}`} value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  placeholder="Observaciones opcionales…" />
              </div>

              {error && <p role="alert">{error}</p>}
              <div className={styles.modalActions}>
                <button className={styles.btnSecondary} disabled={saving} onClick={() => { if (!saving) setCreating(null); }}>Cancelar</button>
                <button className={styles.btnPrimary} onClick={handleCreate}
                  disabled={!form.clientName || !form.formDate || !form.formTime || saving}>
                  {saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Crear cita'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── DETAIL MODAL ── */}
        {selected && (
          <div className={styles.overlay} onClick={() => { if (!saving) setSelected(null); }}>
            <div className={styles.modal} onClick={e => e.stopPropagation()}>
              <div className={styles.modalHeader}>
                <span className={styles.modalTitle}>{selected.clientName}</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {selected.source === 'whatsapp' && (
                    <span className={styles.sourceBadge}>WhatsApp</span>
                  )}
                  <span className={`${styles.statusBadge} ${styles[`badge_${selected.status}`]}`}>
                    {statusLabel[selected.status]}
                  </span>
                </div>
              </div>

              {selected.reminderState === 'uncertain' && <p role="alert">No se pudo confirmar el envío del recordatorio. Comprueba WhatsApp antes de enviarlo manualmente.</p>}
              {selected.reminderState === 'sent' && <p>Recordatorio enviado.</p>}
              {selected.notification === 'failed' && <p role="alert">La decisión está guardada. No se pudo confirmar el aviso al cliente. Comprueba WhatsApp y contacta con él desde el chat.</p>}
              {selected.notification === 'pending' && <p role="status">La decisión está guardada y su aviso está pendiente de confirmación. Comprueba WhatsApp antes de repetirlo.</p>}
              {selected.notification === 'accepted' && <p role="status">WhatsApp ha aceptado el aviso al cliente.</p>}
              {selected.decidedAt && <p>Decisión registrada el {new Date(selected.decidedAt).toLocaleString('es-ES')}</p>}


              <div className={styles.detailGrid}>
                {selected.vehicle && <><span className={styles.detailLabel}>Vehículo</span><span className={styles.detailValue}>{selected.vehicle}</span></>}
                <span className={styles.detailLabel}>Servicio</span>
                <span className={styles.detailValue}>{selected.service}</span>

                <span className={styles.detailLabel}>Fecha</span>
                <span className={styles.detailValue}>
                  {new Date(selected.date).toLocaleDateString('es-ES', { timeZone, weekday: 'long', day: 'numeric', month: 'long' })}
                  {' · '}
                  {new Date(selected.date).toLocaleTimeString('es-ES', { timeZone, hour: '2-digit', minute: '2-digit' })}
                </span>

                <span className={styles.detailLabel}>Duración</span>
                <span className={styles.detailValue}>
                  {selected.duration < 60
                    ? `${selected.duration} min`
                    : selected.duration % 60 === 0
                      ? `${selected.duration / 60}h`
                      : `${Math.floor(selected.duration / 60)}h ${selected.duration % 60}min`}
                </span>

                {selected.workerName && (
                  <>
                    <span className={styles.detailLabel}>Mecánico</span>
                    <span className={styles.detailValue}
                      style={{ color: workerColor(selected.workerId), fontWeight: 600 }}>
                      {selected.workerName}
                    </span>
                  </>
                )}

                {selected.clientPhone && (
                  <>
                    <span className={styles.detailLabel}>Teléfono</span>
                    <span className={styles.detailValue}>{selected.clientPhone}</span>
                  </>
                )}

                {selected.notes && (
                  <>
                    <span className={styles.detailLabel}>Notas</span>
                    <span className={styles.detailValue}>{selected.notes}</span>
                  </>
                )}
              </div>

              {error && <p role="alert">{error}</p>}
              <div className={styles.modalActions}>
                {selected.source !== 'whatsapp' && selected.status !== 'confirmed' && <button disabled={saving} className={styles.btnDanger} onClick={handleDelete}>Eliminar</button>}
                <div className={styles.actionGroup}>
                  {selected.status !== 'cancelled' && (
                    <button className={styles.btnWarning} disabled={saving} onClick={() => handleStatusChange('cancelled')}>
                      Cancelar cita
                    </button>
                  )}
                  {selected.status !== 'cancelled' && <button className={styles.btnPrimary} disabled={saving} onClick={editSelected}>Modificar cita</button>}
                  {selected.status === 'cancelled' && (
                    <button className={styles.btnPrimary} disabled={saving} onClick={() => handleStatusChange('confirmed')}>
                      Reactivar
                    </button>
                  )}
                  <button className={styles.btnSecondary} disabled={saving} onClick={() => { if (!saving) setSelected(null); }}>Cerrar</button>
                </div>
              </div>
            </div>
          </div>
        )}

      </section>
    </>
  );
}
