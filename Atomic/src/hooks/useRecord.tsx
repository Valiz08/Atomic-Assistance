import { useCallback, useEffect, useRef, useState } from 'react';

export interface RecordEntry {
  _id: string;
  userId: string;
  clientId: string;
  clientName: string | null;
  clientPhone: string | null;
  aiPaused?: boolean;
  humanRequested?: boolean;
  needsAttention?: boolean;
  messages: {
    from: 'user' | 'assistant' | 'operator';
    text: string;
    deliveryFailed?: boolean;
  }[];
  updateDate: string;
}

async function submit(path: string, body: object) {
  let response: Response;
  try {
    response = await fetch('/api/record/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('No se pudo confirmar la operación. Revisa el chat antes de repetirla.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.message || 'No se pudo confirmar la operación. Actualiza el chat antes de repetirla.');
  }
  return data;
}

export function useRecord(businessId?: string) {
  const [records, setRecords] = useState<RecordEntry[]>([]);
  // Descartar respuestas de lectura que lleguen después de una actualización más reciente.
  const revision = useRef(new Map<string, number>());

  const reload = useCallback(async () => {
    if (!businessId) return;
    const previous = new Map(revision.current);
    try {
      const response = await fetch('/api/records/' + businessId);
      if (!response.ok) return;
      const data: RecordEntry[] = await response.json();
      setRecords(old => {
        const changed = old.filter(chat => revision.current.get(chat.userId) !== previous.get(chat.userId));
        const updated = data.filter(row => !changed.some(chat => chat._id === row._id));
        return [...changed, ...updated].sort((a, b) => Date.parse(b.updateDate) - Date.parse(a.updateDate));
      });
    } catch {
      console.error('Error al leer la lista de conversaciones');
    }
  }, [businessId]);

  useEffect(() => {
    const revisions = revision.current;
    void reload();
    return () => { revisions.clear(); };
  }, [reload]);

  const refresh = useCallback(async (contactId: string) => {
    if (!businessId || !contactId) return;
    const current = (revision.current.get(contactId) || 0) + 1;
    revision.current.set(contactId, current);
    try {
      const response = await fetch('/api/record/' + businessId + '/' + encodeURIComponent(contactId));
      if (!response.ok) return;
      const record: RecordEntry = await response.json();
      if (record.clientId !== businessId || record.userId !== contactId) return;
      setRecords(previous => {
        if (current !== revision.current.get(contactId)) return previous;
        return [record, ...previous.filter(row => row._id !== record._id)]
          .sort((a, b) => Date.parse(b.updateDate) - Date.parse(a.updateDate));
      });
    } catch {
      console.error('Error al actualizar la conversación');
    }
  }, [businessId]);

  const setPause = async (clientId: string, paused: boolean) => {
    await submit('pause', { userId: businessId, clientId, paused });
    await refresh(clientId);
  };

  const sendReply = async (clientId: string, message: string) => {
    const result = await submit('message', { userId: businessId, clientId, message });
    await refresh(clientId);
    return result;
  };

  return { records, reload, refresh, setPause, sendReply };
}
