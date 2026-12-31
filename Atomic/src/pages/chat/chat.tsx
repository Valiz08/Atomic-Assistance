import Header from '../../components/header/header';
import styles from './chat.module.css';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store/store';
import { useCallback, useEffect, useState, useRef } from 'react';
import { useRecord, type RecordEntry as Record } from '../../hooks/useRecord';
import { useSocket } from '../../hooks/useSocket';
import { getIAState } from '../../hooks/useUser';

function formatDate(dateStr: string) {
  try {
    return new Date(dateStr).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

export default function Chat() {
  const session = useSelector((state: RootState) => state.user.session);
  const businessId = session?.id;
  const { records, reload, refresh, setPause, sendReply } = useRecord(businessId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Map<string, string>>(new Map());
  const [notice, setNotice] = useState<{ chatId: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const locked = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Al reordenar la lista por actividad, el editor debe seguir en el contacto elegido.
  const firstContact = records[0]?.userId;
  useEffect(() => {
    if (firstContact) setSelectedId(previous => previous ?? firstContact);
  }, [firstContact]);
  const selectedRecord = records.find(chat => chat.userId === selectedId);
  const messages = selectedRecord?.messages || [];
  const inputValue = selectedRecord ? drafts.get(selectedRecord.userId) || '' : '';
  const iaActive = enabled !== false && !selectedRecord?.aiPaused;
  const canWrite = enabled !== null && !iaActive && !busy;

  const sync = useCallback(() => {
    if (!businessId) return;
    void reload();
    getIAState(businessId).then(result => setEnabled(result.failed ? null : result.ia));
  }, [businessId, reload]);

  useSocket(sync, refresh, setEnabled);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'instant', block: 'nearest' });
  }, [selectedRecord?._id, messages.length]);

  if (!session) return null;

  const handleToggleIA = async () => {
    if (locked.current || busy || !selectedRecord) return;
    const chatId = selectedRecord.userId;
    locked.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await setPause(chatId, !selectedRecord.aiPaused);
    } catch (error) {
      setNotice({ chatId, text: error instanceof Error ? error.message : 'No se pudo actualizar el chat.' });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const handleSend = async () => {
    if (locked.current || !canWrite || !inputValue.trim() || !selectedRecord) return;
    const chatId = selectedRecord.userId;
    locked.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await sendReply(chatId, inputValue.trim());
      setDrafts(old => {
        const updated = new Map(old);
        updated.delete(chatId);
        return updated;
      });
      if (result.warning) setNotice({ chatId, text: result.warning });
    } catch (error) {
      setNotice({ chatId, text: error instanceof Error ? error.message : 'Error al enviar el mensaje.' });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const getPreview = (record: Record) => {
    if (!record.messages || record.messages.length === 0) return 'Sin mensajes';
    const last = record.messages[record.messages.length - 1];
    if (last.deliveryFailed) return 'Error de envío: ' + last.text;
    const prefix = last.from === 'assistant' ? 'IA: ' : '';
    return prefix + (last.text.length > 40 ? last.text.slice(0, 40) + '…' : last.text);
  };

  // Nombre a mostrar cuando no hay clientName
  const displayName = (record: Record) =>
    record.userId === 'panel' ? 'Pruebas del panel' : record.clientName || record.clientPhone || record.userId || 'Cliente';

  return (
    <>
      <Header />
      <section className={styles.chatContainer}>

        {/* ─── SIDEBAR ─── */}
        <div className={styles.conversationsList}>
          <p className={styles.header}>Conversaciones</p>

          {records.length === 0 ? (
            <div className={styles.emptyState}>Sin registros</div>
          ) : (
            records.map((record: Record) => (
              <div
                key={record._id}
                className={`${styles.conversationItem} ${selectedRecord?._id === record._id ? styles.active : ''}`}
                onClick={() => setSelectedId(record.userId)}
              >
                {/* Avatar inicial */}
                <div className={styles.conversationAvatar}>
                  {displayName(record).charAt(0).toUpperCase()}
                </div>
                <div className={styles.conversationMeta}>
                  <div className={styles.conversationTopRow}>
                    <span className={styles.conversationName}>{displayName(record)}</span>
                    <span className={styles.conversationTime}>{formatDate(record.updateDate)}</span>
                  </div>
                  {record.clientPhone && (
                    <div className={styles.conversationPhone}>{record.clientPhone}</div>
                  )}
                  <div className={styles.conversationPreview}>{getPreview(record)}</div>
                  {(record.aiPaused || record.needsAttention) && (
                    <span className={styles.chatState}>{record.needsAttention ? 'Revisar envío' : record.humanRequested ? 'Solicita una persona' : 'Atención humana'}</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* ─── CHAT VIEW ─── */}
        <div className={styles.chatView}>
          {selectedRecord ? (
            <>
              {/* Header del chat */}
              <div className={styles.chatHeader}>
                <div className={styles.clientInfo}>
                  <div className={styles.clientAvatar}>
                    {displayName(selectedRecord).charAt(0).toUpperCase()}
                  </div>
                  <div className={styles.clientDetails}>
                    <div className={styles.clientName}>{displayName(selectedRecord)}</div>
                    {selectedRecord.clientPhone && (
                      <div className={styles.clientPhone}>{selectedRecord.clientPhone}</div>
                    )}
                  </div>
                </div>
                <button type="button"
                  className={`${styles.toggleIAButton} ${iaActive ? styles.toggleIAActive : styles.toggleIABlocked}`}
                  onClick={handleToggleIA}
                  disabled={busy || enabled !== true}
                  aria-pressed={selectedRecord.aiPaused || false}
                  title="Solo afecta a esta conversación"
                >
                  {enabled === null ? 'Comprobando IA…' : enabled === false ? 'IA pausada en el negocio'
                    : iaActive ? 'Pausar IA en este chat' : 'Reanudar IA en este chat'}
                </button>
              </div>

              {/* Mensajes */}
              <div className={styles.messagesContainer}>
                {messages.length === 0 ? (
                  <div className={styles.emptyState}>Sin mensajes</div>
                ) : (
                  messages.map((msg, idx) => {
                    const side = msg.from === 'user' ? 'client' : 'user';
                    const label = msg.from === 'assistant' ? 'IA' : msg.from === 'operator' ? 'Propietario' : null;
                    return (
                      <div key={idx} className={`${styles.message} ${styles[side]}`}>
                        <div className={`${styles.messageBubble} ${styles[side]}`}>
                          <div className={styles.messageText}>{msg.text}</div>
                          {label && <div className={styles.messageLabel}>{label}</div>}
                          {msg.deliveryFailed && <div className={styles.deliveryError}>WhatsApp rechazó el envío</div>}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input */}
              {selectedRecord.humanRequested && (
                <p className={styles.handoff} role="status">El cliente ha solicitado atención humana. La IA está pausada en este chat.</p>
              )}
              {selectedRecord.needsAttention && (
                <p className={styles.deliveryError} role="alert">Hay un envío sin confirmar. Comprueba WhatsApp antes de repetirlo.</p>
              )}
              {notice?.chatId === selectedRecord.userId && (
                <p className={styles.deliveryError} role="alert">{notice.text}</p>
              )}
              {enabled === null && <button className={styles.sendButton} onClick={sync}>Volver a consultar el estado de la IA</button>}
              <div className={styles.inputContainer}>
                <textarea
                  className={styles.messageInput}
                  placeholder={iaActive ? 'La IA está gestionando esta conversación…' : 'Escribe una respuesta...'}
                  value={inputValue}
                  disabled={!canWrite}
                  maxLength={4096}
                  onChange={e => setDrafts(previous => new Map(previous).set(selectedRecord.userId, e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  rows={1}
                />
                <button
                  className={styles.sendButton}
                  disabled={!canWrite || !inputValue.trim()}
                  onClick={handleSend}
                >
                  {busy ? "Espera…" : "Enviar"}
                </button>
              </div>
            </>
          ) : (
            <div className={styles.emptyState}>
              <p>Selecciona una conversación</p>
            </div>
          )}
        </div>

      </section>
    </>
  );
}
