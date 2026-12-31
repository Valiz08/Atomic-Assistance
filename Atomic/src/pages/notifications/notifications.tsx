import { useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import Header from '../../components/header/header';
import { useNotifications } from '../../hooks/useNotifications';
import styles from './notifications.module.css';
export default function Notifications() {
  const [onlyUnread, setOnlyUnread] = useState(true);
  const { items, unread, enabled, loading, error, refresh } = useNotifications(onlyUnread);
  const [actionError, setActionError] = useState(''); const [busy, setBusy] = useState<string | null>(null);
  if (!enabled) return <Navigate to="/dashboard" replace />;
  const read = async (id: string) => {
    setBusy(id); setActionError('');
    try { const r = await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' }); if (!r.ok) throw new Error(); await refresh(); }
    catch { setActionError('No se pudo marcar el aviso como leído. Inténtalo de nuevo.'); }
    finally { setBusy(null); }
  };
  return <><Header /><main className={styles.page}><h1>Notificaciones</h1><p role="status">{unread} sin leer</p><p>Mensajes sobre posibles reservas y pedidos. Revisa la conversación antes de confirmar: estos avisos no crean una reserva ni un pedido.</p><div className={styles.controls}><label><input type="checkbox" checked={onlyUnread} onChange={e => setOnlyUnread(e.target.checked)} /> Solo sin leer</label><button onClick={refresh}>Actualizar</button></div>{(error || actionError) && <p role="alert">{error || actionError}</p>}{loading ? <p>Cargando…</p> : !items.length ? <p>{onlyUnread ? 'No tienes notificaciones pendientes de leer.' : 'Todavía no hay notificaciones.'}</p> : <ul className={styles.list}>{items.map(n => <li key={n._id} className={!n.readAt ? styles.unread : ''}><header><h2>{n.kind === 'reservation' ? 'Mensaje sobre reserva' : 'Mensaje sobre pedido'}</h2><span>{n.readAt ? 'Leída' : 'Nueva'}</span></header><p><strong>{n.contactName}</strong> · {n.contactId}</p><time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString('es-ES')}</time><p className={styles.message}>{n.text}</p><div className={styles.controls}><Link to="/chat">Ir a conversaciones</Link>{!n.readAt && <button disabled={busy !== null} onClick={() => read(n._id)}>{busy === n._id ? 'Guardando…' : 'Marcar como leída'}</button>}</div></li>)}</ul>}<p>Se muestran hasta 100 avisos recientes del filtro seleccionado.</p></main></>;
}
