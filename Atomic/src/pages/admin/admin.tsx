import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import type { RootState } from '../../store/store';
import styles from './admin.module.css';

type Stats = { conversations: number; appointments: number; cancelled: number; reminders: number; pendingCents: number; paidCents: number };
type Billing = { legalName: string; taxId: string; address: string; email: string; plan: string; feeCents: number; frequency: string };
type Client = { id: string; user: string; businessName: string; businessType: string; address?: string; contactEmail?: string; contactPhone?: string; logo?: string; accountStatus?: string; billing?: Billing; stats?: Stats };
type Bill = { _id: string; reference: string; amountCents: number; dueDate: string; status: string };
const labels: Record<string, string> = { taller: 'Taller', clinica: 'Clínica', restaurante: 'Restaurante', hosteleria: 'Hostelería', otro: 'Otro' };
const emptyBilling: Billing = { legalName: '', taxId: '', address: '', email: '', plan: '', feeCents: 0, frequency: 'monthly' };
const empty = { username: '', password: '', businessName: '', businessType: 'taller', address: '', contactEmail: '', contactPhone: '', logo: '', accountStatus: 'active', billing: emptyBilling };
const zero: Stats = { conversations: 0, appointments: 0, cancelled: 0, reminders: 0, pendingCents: 0, paidCents: 0 };
const money = (c: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(c / 100);
async function api(url: string, method = 'GET', body?: unknown) {
  const r = await fetch('/api/admin/clients' + url, { method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.message || 'No se pudo completar la operación. Revisa la conexión y tu sesión.');
  return data;
}
function Metrics({ stats }: { stats: Stats }) {
  return <dl className={styles.metrics}>{[['Conversaciones', stats.conversations], ['Citas', stats.appointments], ['Canceladas', stats.cancelled], ['Recordatorios', stats.reminders]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
export default function AdminPage() {
  const session = useSelector((s: RootState) => s.user.session);
  const { logout } = useAuth(); const navigate = useNavigate();
  const [clients, setClients] = useState<Client[]>([]); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState(''); const [kind, setKind] = useState(''); const [status, setStatus] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [period, setPeriod] = useState('');
  const [selected, setSelected] = useState<string | null>(null); const [editor, setEditor] = useState<string | null>(null);
  const [form, setForm] = useState(empty); const [bills, setBills] = useState<Bill[]>([]);
  const [bill, setBill] = useState({ reference: '', amount: '', dueDate: '' });
  useEffect(() => {
    const target = document.querySelector<HTMLElement>(editor ? 'section[aria-label="Editor de cliente"]' : 'section[aria-label="Ficha del cliente"]');
    target?.scrollIntoView({ block: 'start' });
  }, [editor, selected]);
  const load = async () => { const data = await api(period); setClients(data); };
  useEffect(() => { if (session?.role !== 'superroot') return; setLoading(true); load().catch(e => setError(e.message)).finally(() => setLoading(false)); }, [period, session?.role]);
  useEffect(() => {
    setBills([]); if (!selected) return;
    let live = true;
    api('/' + selected + '/bills').then(data => { if (live) setBills(data); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [selected]);
  if (session?.role !== 'superroot') return <Navigate to="/dashboard" replace />;
  const visible = clients.filter(c => (!kind || c.businessType === kind) && (!status || (c.accountStatus || 'active') === status) && `${c.user} ${c.businessName} ${c.address || ''}`.toLowerCase().includes(search.toLowerCase()));
  const totals = visible.reduce((sum, c) => Object.fromEntries(Object.keys(zero).map(k => [k, sum[k as keyof Stats] + (c.stats?.[k as keyof Stats] || 0)])) as Stats, { ...zero });
  const client = clients.find(c => c.id === selected);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Error inesperado'); } finally { setBusy(false); } };
  const open = (c?: Client) => { setError(''); setEditor(c?.id || 'new'); setForm(c ? { ...empty, ...c, username: c.user, password: '', address: c.address || '', contactEmail: c.contactEmail || '', contactPhone: c.contactPhone || '', logo: c.logo || '', accountStatus: c.accountStatus || 'active', billing: { ...emptyBilling, ...c.billing } } : { ...empty, billing: { ...emptyBilling } }); };
  const save = () => run(async () => { await api(editor === 'new' ? '' : '/' + editor, editor === 'new' ? 'POST' : 'PATCH', form); await load(); setEditor(null); });
  const logo = async (file?: File) => {
    if (!file) return;
    try {
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Selecciona un PNG o JPEG de hasta 5 MB');
      const image = await createImageBitmap(file); const canvas = document.createElement('canvas');
      const ratio = Math.min(1, 320 / Math.max(image.width, image.height)); canvas.width = Math.round(image.width * ratio); canvas.height = Math.round(image.height * ratio);
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height); image.close();
      let data = canvas.toDataURL('image/png'); if (data.length > 65000) data = canvas.toDataURL('image/jpeg', 0.75);
      if (data.length > 65000) throw new Error('Elige un logo más sencillo o pequeño');
      setForm(f => ({ ...f, logo: data }));
    } catch (e) { setError((e as Error).message); }
  };
  return <main className={styles.page}>
    <header className={styles.header}><div><a href="/">Atomic Assistance</a><h1>Clientes</h1><p>Administración de negocios y facturación</p></div><div className={styles.actions}><button onClick={() => open()}>Nuevo cliente</button><button onClick={() => run(async () => { await logout(); navigate('/login'); })}>Cerrar sesión</button></div></header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <section className={styles.filters} aria-label="Filtros de clientes">
      <label>Buscar<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Nombre, usuario o dirección" /></label>
      <label>Tipo de negocio<select value={kind} onChange={e => setKind(e.target.value)}><option value="">Todos</option>{Object.entries(labels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label>Estado<select value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option><option value="active">Activo</option><option value="suspended">Suspendido</option></select></label>
      <form className={styles.dates} onSubmit={e => { e.preventDefault(); if (!from || !to || from > to) { setError('Indica un intervalo válido'); return; } setError(''); setPeriod(`?from=${from}&to=${to}`); }}><label>Desde<input type="date" value={from} onChange={e => setFrom(e.target.value)} required /></label><label>Hasta<input type="date" value={to} onChange={e => setTo(e.target.value)} required /></label><button>Aplicar fechas</button><button type="button" onClick={() => { setFrom(''); setTo(''); setPeriod(''); }}>Todo el histórico</button></form>
    </section>
    <section aria-label="Resumen"><h2>{visible.length} negocios {period ? '· Periodo seleccionado' : '· Todo el histórico'}</h2><Metrics stats={totals} /><p className={styles.note}>Conversaciones por última actividad; citas y canceladas por fecha de cita; recordatorios por fecha de envío. Fechas en UTC. Se excluye el chat de prueba del panel.</p><p>Pendiente de cobro: <strong>{money(totals.pendingCents)}</strong> · Cobrado: <strong>{money(totals.paidCents)}</strong> <span className={styles.note}>(registro completo de los clientes filtrados)</span></p></section>
    {loading ? <p role="status">Cargando clientes…</p> : <div className={styles.tableWrap}><table><caption>Actividad por cliente</caption><thead><tr><th>Negocio</th><th>Estado</th><th>Conversaciones</th><th>Citas</th><th>Recordatorios</th><th>Cuota</th><th>Ficha</th></tr></thead><tbody>{visible.map(c => <tr key={c.id}><td><strong>{c.businessName || c.user}</strong><small>{labels[c.businessType]} · {c.user}</small></td><td>{c.accountStatus === 'suspended' ? 'Suspendido' : 'Activo'}</td><td>{c.stats?.conversations || 0}</td><td>{c.stats?.appointments || 0}</td><td>{c.stats?.reminders || 0}</td><td>{money(c.billing?.feeCents || 0)}<small>{c.billing?.frequency === 'yearly' ? 'al año' : 'al mes'}</small></td><td><button onClick={() => { setSelected(c.id); setEditor(null); }}>Ver ficha</button></td></tr>)}</tbody></table>{!visible.length && <p>No hay clientes que coincidan con los filtros.</p>}</div>}
    {client && <section className={styles.detail} aria-label="Ficha del cliente"><header className={styles.header}><div>{client.logo && <img className={styles.logo} src={client.logo} alt="" />}<h2>{client.businessName}</h2><p>{client.address || 'Sin dirección'} · {client.contactEmail || 'Sin email'} · {client.contactPhone || 'Sin teléfono'}</p></div><div className={styles.actions}><button onClick={() => open(client)}>Editar cliente</button><button onClick={() => setSelected(null)}>Cerrar ficha</button></div></header><Metrics stats={client.stats || zero} /><p><a href={'/login?cliente=' + encodeURIComponent(client.id)} target="_blank" rel="noreferrer">Abrir acceso personalizado</a></p><label>Enlace para el cliente<input readOnly value={`${location.origin}/login?cliente=${encodeURIComponent(client.id)}`} onFocus={e => e.target.select()} /></label>
      <h3>Facturación de Atomic</h3><p>{client.billing?.legalName || 'Sin razón social'} · {client.billing?.taxId || 'Sin NIF'} · {client.billing?.plan || 'Sin plan'}</p><p>{client.billing?.address} {client.billing?.email}</p><p>Cuota: {money(client.billing?.feeCents || 0)} / {client.billing?.frequency === 'yearly' ? 'año' : 'mes'} · Pendiente: {money(client.stats?.pendingCents || 0)} · Cobrado: {money(client.stats?.paidCents || 0)}</p><p className={styles.note}>Registro manual en EUR. No emite facturas fiscales ni realiza cargos automáticos. Los importes se registran como total a cobrar.</p>
      <form className={styles.filters} onSubmit={e => { e.preventDefault(); run(async () => { await api('/' + client.id + '/bills', 'POST', { reference: bill.reference, dueDate: bill.dueDate, amountCents: Math.round(Number(bill.amount) * 100) }); setBills(await api('/' + client.id + '/bills')); setBill({ reference: '', amount: '', dueDate: '' }); await load(); }); }}><label>Concepto<input required maxLength={150} value={bill.reference} onChange={e => setBill(b => ({ ...b, reference: e.target.value }))} /></label><label>Importe (€)<input type="number" min="0.01" max="1000000" step="0.01" required value={bill.amount} onChange={e => setBill(b => ({ ...b, amount: e.target.value }))} /></label><label>Vencimiento<input type="date" required value={bill.dueDate} onChange={e => setBill(b => ({ ...b, dueDate: e.target.value }))} /></label><button disabled={busy}>Registrar cuota</button></form>
      <div className={styles.tableWrap}><table><caption>Registro de cobros</caption><thead><tr><th>Concepto</th><th>Vencimiento</th><th>Importe</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{bills.map(b => <tr key={b._id}><td>{b.reference}</td><td>{b.dueDate}</td><td>{money(b.amountCents)}</td><td>{b.status === 'paid' ? 'Abonado' : 'Pendiente'}</td><td><button disabled={busy} onClick={() => run(async () => { await api(`/${client.id}/bills/${b._id}`, 'PATCH', { status: b.status === 'paid' ? 'pending' : 'paid' }); setBills(await api('/' + client.id + '/bills')); await load(); })}>{b.status === 'paid' ? 'Marcar pendiente' : 'Marcar abonado'}</button></td></tr>)}</tbody></table>{!bills.length && <p>No hay cuotas registradas.</p>}</div>
      <div className={styles.actions}><button disabled={busy} onClick={() => run(async () => { await api('/' + client.id, 'PATCH', { accountStatus: client.accountStatus === 'suspended' ? 'active' : 'suspended' }); await load(); })}>{client.accountStatus === 'suspended' ? 'Reactivar acceso' : 'Suspender cliente'}</button><button className={styles.danger} disabled={busy} onClick={() => { if (confirm(`¿Dar de baja a ${client.businessName}? Perderá el acceso y se detendrá la automatización. Se conserva el historial, incluido el de pagos.`)) run(async () => { await api('/' + client.id, 'DELETE'); setSelected(null); await load(); }); }}>Eliminar cliente</button></div><p className={styles.note}>Tras reactivar, el cliente debe activar la IA y reconectar WhatsApp desde Ajustes.</p>
    </section>}
    {editor && <section className={styles.detail} aria-label="Editor de cliente"><h2>{editor === 'new' ? 'Nuevo cliente' : 'Editar cliente'}</h2><form onSubmit={e => { e.preventDefault(); save(); }}><div className={styles.formGrid}>
      <label>Usuario<input required disabled={editor !== 'new'} maxLength={100} value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value }))} /></label><label>{editor === 'new' ? 'Contraseña (mínimo 12 caracteres)' : 'Nueva contraseña (opcional)'}<input type="password" autoComplete="new-password" required={editor === 'new'} minLength={12} value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} /></label>
      {([['businessName', 'Nombre del negocio'], ['address', 'Dirección'], ['contactEmail', 'Email de contacto'], ['contactPhone', 'Teléfono']] as const).map(([key, title]) => <label key={key}>{title}<input required={key === 'businessName'} maxLength={key === 'address' ? 500 : key === 'contactPhone' ? 40 : 200} type={key === 'contactEmail' ? 'email' : 'text'} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} /></label>)}
      <label>Tipo de negocio<select value={form.businessType} onChange={e => setForm(f => ({ ...f, businessType: e.target.value }))}>{Object.entries(labels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label><label>Logo (PNG o JPEG, hasta 5 MB)<input type="file" accept="image/png,image/jpeg" onChange={e => logo(e.target.files?.[0])} /></label>{form.logo && <div><img className={styles.logo} src={form.logo} alt="Vista previa del logo" /><button type="button" onClick={() => setForm(f => ({ ...f, logo: '' }))}>Quitar logo</button></div>}
      </div><h3>Datos fiscales y plan</h3><div className={styles.formGrid}>{([['legalName', 'Razón social'], ['taxId', 'NIF / CIF'], ['address', 'Dirección fiscal'], ['email', 'Email de facturación'], ['plan', 'Plan contratado']] as const).map(([key, title]) => <label key={key}>{title}<input maxLength={500} type={key === 'email' ? 'email' : 'text'} value={form.billing[key]} onChange={e => setForm(f => ({ ...f, billing: { ...f.billing, [key]: e.target.value } }))} /></label>)}<label>Cuota total (€)<input type="number" min="0" max="1000000" step="0.01" required value={form.billing.feeCents / 100} onChange={e => setForm(f => ({ ...f, billing: { ...f.billing, feeCents: Math.round(Number(e.target.value) * 100) } }))} /></label><label>Periodicidad<select value={form.billing.frequency} onChange={e => setForm(f => ({ ...f, billing: { ...f.billing, frequency: e.target.value } }))}><option value="monthly">Mensual</option><option value="yearly">Anual</option></select></label></div>{error && <p role="alert" className={styles.error}>{error}</p>}<div className={styles.actions}><button disabled={busy}>{busy ? 'Guardando…' : 'Guardar cliente'}</button><button type="button" disabled={busy} onClick={() => setEditor(null)}>Cancelar</button></div></form></section>}
  </main>;
}
