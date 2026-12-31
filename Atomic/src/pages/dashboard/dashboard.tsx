import Header from '../../components/header/header';
import styles from './dashboard.module.css';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import type { RootState } from '../../store/store';
import { io } from 'socket.io-client';
import { useEffect, useState } from 'react';
import { useUser } from '../../hooks/useUser';

export default function Dashboard() {
  const session = useSelector((s: RootState) => s.user.session) as any;
  const navigate = useNavigate();
  const { getIAState } = useUser();
  const [counts, setCounts] = useState<{ conversations: number; appointments: number; reminders: number; uncertainReminders: number } | null>(null);
  const [statsError, setStatsError] = useState('');
  useEffect(() => {
    let active = true;
    const refresh = async () => { try { const r = await fetch('/api/dashboard'); if (!r.ok) throw new Error(); const data = await r.json(); if (active) { setCounts(data); setStatsError(''); } } catch { if (active) setStatsError('No se pudieron actualizar los indicadores.'); } };
    const socket = io(window.location.origin);
    for (const event of ['connect', 'receive_message', 'record_changed', 'appointment_created', 'dashboard_changed', 'calendar_changed']) socket.on(event, refresh);
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; clearInterval(timer); socket.disconnect(); };
  }, [session?.id]);
  const [iaActive, setIaActive] = useState(true);

  useEffect(() => {
    if (session?.id) getIAState(session.id).then(r => setIaActive(r.ia));
  }, [session?.id]);

  const hour = new Date().getHours();
  const greet = hour < 13 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';


  const stats = [
    {
      label: 'Conversaciones hoy', value: counts?.conversations ?? '—', note: 'Conversaciones con actividad hoy',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
    },
    {
      label: session?.businessType === 'restaurante' ? 'Reservas esta semana' : 'Citas esta semana', value: counts?.appointments ?? '—', note: 'Confirmadas · lunes a domingo',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
    },
    {
      label: 'Recordatorios enviados', value: counts?.reminders ?? '—', note: 'Últimos 7 días',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
    },
  ];

  const quickActions = [
    {
      title: 'Chat con clientes',
      desc: 'Revisa y responde conversaciones de WhatsApp',
      path: '/chat',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
      ),
    },
    {
      title: 'Agenda de citas',
      desc: 'Gestiona y crea citas para esta semana',
      path: '/calendar',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/>
          <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
      ),
    },
    {
      title: 'Configuración',
      desc: 'Documentos, WhatsApp, horario y equipo',
      path: '/settings',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      ),
    },
  ];

  return (
    <>
      <Header />
      <section className={styles.page}>

        <div className={styles.pageHeader}>
          <div><h1 className={styles.greeting}>{session?.businessName || session?.username}</h1>
          <p>{greet}, {session?.username}</p>
          <p className={styles.subGreeting}>Aquí tienes un resumen de tu actividad</p>
          </div><time className={styles.date} dateTime={new Date().toISOString().slice(0, 10)}>{new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}</time>
        </div>

        {statsError && <p role="alert">{statsError}</p>}
        {!!counts?.uncertainReminders && <p role="status">{counts.uncertainReminders} recordatorios requieren revisión del envío en WhatsApp.</p>}
        <div className={styles.statsGrid}>
          {stats.map((s, i) => (
            <div key={i} className={styles.statCard}>
              <div className={styles.statHeader}>
                <span className={styles.statLabel}>{s.label}</span>
                <span className={styles.statIcon} aria-hidden="true">
                  {s.icon}
                </span>
              </div>
              <span className={styles.statValue}>
                {s.value}
              </span>
              <span className={styles.statNote}>{s.note}</span>
            </div>
          ))}
        </div>

        <h2 className={styles.sectionTitle}>Tu espacio de trabajo</h2>
        <div className={styles.quickGrid}>
          {quickActions.map((a, i) => (
            <button key={i} className={styles.quickCard} onClick={() => navigate(a.path)}>
              <span className={styles.quickIcon} aria-hidden="true">
                {a.icon}
              </span>
              <div className={styles.quickText}>
                <span className={styles.quickTitle}>{a.title}</span>
                <span className={styles.quickDesc}>{a.desc}</span>
              </div>
              <svg className={styles.quickArrow} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          ))}
        </div>

        <div className={styles.statusPanel}>
          <div className={styles.statusInfo}>
            <span className={styles.statusTitle}>Asistente IA</span>
            <span className={styles.statusDesc}>
              {iaActive
                ? 'Respondiendo automáticamente a los mensajes de WhatsApp'
                : 'Pausado — los mensajes no se responden automáticamente'}
            </span>
          </div>
          <span className={`${styles.statusBadge} ${iaActive ? styles.statusActive : styles.statusPaused}`}>
            <span className={styles.statusDot} />
            {iaActive ? 'IA activa' : 'IA pausada'}
          </span>
        </div>

      </section>
    </>
  );
}
