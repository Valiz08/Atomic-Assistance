import { useEffect, useState, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { io } from 'socket.io-client';
import type { RootState } from '../store/store';
export interface Notice { _id: string; kind: 'reservation' | 'order'; contactId: string; contactName: string; text: string; readAt: string | null; createdAt: string }
export function useNotifications(unreadOnly = false) {
  const session = useSelector((s: RootState) => s.user.session);
  const enabled = session?.businessType === 'restaurante' && session?.role !== 'superroot';
  const [data, setData] = useState<{ items: Notice[]; unread: number }>({ items: [], unread: 0 });
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const r = await fetch('/api/notifications' + (unreadOnly ? '?unread=true' : ''));
      if (!r.ok) throw new Error();
      setData(await r.json()); setError('');
    } catch { setError('No se pudieron cargar las notificaciones.'); }
    finally { setLoading(false); }
  }, [enabled, unreadOnly, session?.id]);
  useEffect(() => {
    if (!enabled) { setData({ items: [], unread: 0 }); setLoading(false); return; }
    setLoading(true); void refresh();
    const socket = io(window.location.origin);
    socket.on('notifications_changed', refresh); socket.on('connect', refresh);
    const timer = setInterval(refresh, 30000);
    return () => { clearInterval(timer); socket.disconnect(); };
  }, [refresh, enabled]);
  return { ...data, enabled, loading, error, refresh };
}
