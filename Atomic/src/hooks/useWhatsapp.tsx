export type WhatsAppProvider = 'web' | 'meta' | 'disabled';
export interface WhatsAppConfig {
  provider: WhatsAppProvider;
  phoneNumberId: string;
  hasToken: boolean;
  hasVerifyToken: boolean;
  appSecretConfigured: boolean;
  graphVersion: string;
  webhookUrl: string;
  publicUrlConfigured: boolean;
  metaStatus: string;
  metaCheckedAt: string | null;
  notificationTemplate: string;
  templateLanguage: string;
  webEnabled: boolean;
  testMode: boolean;
  testNumber: string;
  web: { state: string; qr: string | null; error: string; number: string };
}

async function request(path: string, body?: object) {
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.message || 'No se pudo completar la operación de WhatsApp.');
  return result;
}

const getConfig = (id: string): Promise<WhatsAppConfig> => request('whatsapp-config/' + encodeURIComponent(id));
const saveConfig = (id: string, settings: object) => request('whatsapp-config/' + encodeURIComponent(id), settings);
const connect = (id: string) => request('whatsapp/' + encodeURIComponent(id) + '/connect', {});
const disconnect = (id: string, logout = false) => request('whatsapp/' + encodeURIComponent(id) + '/disconnect', { logout });
const check = (id: string) => request('whatsapp/' + encodeURIComponent(id) + '/check', {});
export const useWhatsapp = () => ({ getConfig, saveConfig, connect, disconnect, check });
