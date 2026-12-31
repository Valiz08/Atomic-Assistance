import { useCallback, useEffect, useRef, useState } from 'react';
import { useWhatsapp, type WhatsAppConfig, type WhatsAppProvider } from '../../hooks/useWhatsapp';
import styles from './settings.module.css';

const webLabels: Record<string, string> = {
  disconnected: 'Desconectado',
  connecting: 'Abriendo WhatsApp Web…',
  authenticated: 'Sincronizando la sesión…',
  qr: 'Escanea el QR con el teléfono del taller',
  ready: 'Conectado',
  error: 'Revisa la conexión',
};

export default function WhatsappSettings({ businessId }: { businessId: string }) {
  const { getConfig, saveConfig, connect, disconnect, check } = useWhatsapp();
  const [config, setConfig] = useState<WhatsAppConfig | null>(null);
  const [provider, setProvider] = useState<WhatsAppProvider>('web');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [token, setToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [testMode, setTestMode] = useState(true);
  const [testNumber, setTestNumber] = useState('');
  const [template, setTemplate] = useState('');
  const [language, setLanguage] = useState('es');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);

  const refresh = useCallback(async () => {
    const next = await getConfig(businessId);
    setConfig(next);
    return next;
  }, [businessId, getConfig]);

  const fillForm = useCallback((next: WhatsAppConfig) => {
      setProvider(next.provider);
      setPhoneNumberId(next.phoneNumberId);
      setTestMode(next.testMode);
      setTestNumber(next.testNumber);
      setTemplate(next.notificationTemplate);
      setLanguage(next.templateLanguage);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getConfig(businessId).then(next => {
      if (cancelled) return;
      setConfig(next);
      fillForm(next);
    }).catch(() => { if (!cancelled) setError('No se pudo cargar la configuración de WhatsApp.'); });
    return () => { cancelled = true; };
  }, [businessId, getConfig, fillForm]);

  useEffect(() => {
    if (config?.provider !== 'web' || !config.webEnabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await getConfig(businessId);
        if (!cancelled) setConfig(next);
      } catch {
        if (!cancelled) setError('No se pudo consultar la conexión. Comprueba el servidor.');
      }
      if (!cancelled) timer = setTimeout(poll, 2500);
    };
    timer = setTimeout(poll, 1000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [businessId, config?.provider, config?.webEnabled, getConfig]);

  const perform = async (operation: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo completar la operación.');
      try { await refresh(); } catch { /* El aviso original permanece visible. */ }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const save = async () => {
    await saveConfig(businessId, {
      provider, phoneNumberId: phoneNumberId.trim(), token, verifyToken,
      testMode, testNumber: testNumber.trim(), notificationTemplate: template.trim(), templateLanguage: language.trim(),
    });
    setToken('');
    setVerifyToken('');
  };

  return <section className={styles.whatsappPanel} aria-label="Conexión WhatsApp">
    <div className={styles.panelHeader}>
      <span className={styles.panelTitle}>Conexión WhatsApp</span>
      {config?.provider === 'web' && <span role="status">{webLabels[config.web.state] || config.web.state}</span>}
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!config && <button className={styles.uploadBtn} disabled={busy} onClick={() => void perform(async () => { fillForm(await refresh()); })}>Volver a cargar</button>}
    {config && <div className={styles.whatsappForm}>
      <div className={styles.formGroup}>
        <label className={styles.formLabel} htmlFor="whatsapp-provider">Proveedor</label>
        <select id="whatsapp-provider" className={styles.formInput} value={provider} disabled={busy} onChange={event => setProvider(event.target.value as WhatsAppProvider)}>
          <option value="web">WhatsApp Web · vinculación por QR</option>
          <option value="meta">Meta Cloud API</option>
          <option value="disabled">Desactivado</option>
        </select>
      </div>
      {provider === 'web' && <>
        <p>Vincula el WhatsApp del taller desde Dispositivos vinculados. La sesión se guarda en el servidor que ejecuta la aplicación.</p>
        <p>whatsapp-web.js es una integración no oficial y su funcionamiento depende de WhatsApp Web.</p>
        <label className={styles.formLabel}><input type="checkbox" checked={testMode} disabled={busy} onChange={event => setTestMode(event.target.checked)} /> Atender únicamente al número de prueba</label>
        {testMode && <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="whatsapp-test-number">Número autorizado, con prefijo internacional</label>
          <input id="whatsapp-test-number" className={styles.formInput} value={testNumber} disabled={busy} onChange={event => setTestNumber(event.target.value)} placeholder="+34 600 000 000" />
        </div>}
        {!testMode && <p>Se atenderán los chats individuales que escriban al número vinculado.</p>}
        {config.provider === 'web' && config.web.qr && <div className={styles.whatsappQr}>
          <img src={config.web.qr} width="280" height="280" alt="QR para vincular el WhatsApp del taller" />
          <p>WhatsApp → Dispositivos vinculados → Vincular un dispositivo.</p>
        </div>}
        {config.web.number && config.web.state === 'ready' && <p>Número vinculado · {config.web.number}</p>}
        {config.web.error && <p role="alert">{config.web.error}</p>}
        <div className={styles.whatsappActions}>
          <button className={styles.uploadBtn} disabled={busy || config.web.state === 'ready'} onClick={() => void perform(async () => { await save(); await connect(businessId); setNotice('Conexión iniciada. El QR aparecerá cuando esté disponible.'); })}>Conectar WhatsApp Web</button>
          <button className={styles.uploadBtn} disabled={busy || !config.webEnabled} onClick={() => void perform(async () => { await disconnect(businessId); setNotice('Sesión detenida. Puedes volver a conectar.'); })}>Desconectar</button>
          <button className={styles.uploadBtn} disabled={busy} onClick={() => void perform(async () => { await disconnect(businessId, true); setNotice('Sesión local eliminada. Vuelve a conectar para generar otro QR.'); })}>Desvincular</button>
        </div>
      </>}
      {provider === 'meta' && <>
        <p>Configura el número y el token de tu aplicación de Meta. Los campos secretos vacíos conservan los valores guardados.</p>
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meta-number">Phone Number ID</label>
          <input id="meta-number" className={styles.formInput} value={phoneNumberId} disabled={busy} onChange={event => setPhoneNumberId(event.target.value)} />
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meta-token">Access Token</label>
          <input id="meta-token" type="password" autoComplete="off" className={styles.formInput} placeholder={config.hasToken ? 'Token guardado' : 'Añade el token cuando esté disponible'} value={token} disabled={busy} onChange={event => setToken(event.target.value)} />
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meta-verify">Verify Token del webhook</label>
          <input id="meta-verify" type="password" autoComplete="off" className={styles.formInput} placeholder={config.hasVerifyToken ? 'Token de verificación guardado' : 'Token que indicarás en Meta'} value={verifyToken} disabled={busy} onChange={event => setVerifyToken(event.target.value)} />
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meta-webhook">URL del webhook</label>
          <input id="meta-webhook" readOnly className={styles.formInput} value={config.webhookUrl} />
          {!config.publicUrlConfigured && <p>Configura PUBLIC_BASE_URL con la dirección HTTPS del servidor antes de registrar el webhook.</p>}
          {!config.appSecretConfigured && <p>Falta META_APP_SECRET en el servidor para validar los mensajes entrantes.</p>}
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meta-template">Plantilla aprobada para avisos y recordatorios, opcional</label>
          <input id="meta-template" className={styles.formInput} value={template} disabled={busy} onChange={event => setTemplate(event.target.value)} placeholder="aviso_taller" />
          <p>La plantilla debe tener un parámetro de texto en el cuerpo. Permite enviar avisos fuera de la ventana de atención.</p>
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meta-language">Idioma de la plantilla</label>
          <input id="meta-language" className={styles.formInput} value={language} disabled={busy} onChange={event => setLanguage(event.target.value)} placeholder="es" />
        </div>
        <p role="status">{config.metaStatus === 'verified' ? 'Meta validó las credenciales del número.' : config.metaStatus === 'error' ? 'La última comprobación de Meta falló.' : 'Conexión de Meta pendiente de comprobar.'}</p>
        <button className={styles.uploadBtn} disabled={busy} onClick={() => void perform(async () => { await save(); const result = await check(businessId); setNotice(result.message); })}>Guardar y comprobar Meta</button>
      </>}
      <button className={styles.uploadBtn} disabled={busy} onClick={() => void perform(async () => { await save(); setNotice('Configuración guardada.'); })}>{busy ? 'Espera…' : 'Guardar configuración'}</button>
    </div>}
  </section>;
}
