import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useUser } from '../../hooks/useUser';
import styles from './login.module.css';

const Login = () => {
    const { login } = useUser();
    const [params] = useSearchParams();
    const clientId = params.get('cliente') || undefined;
    const [brand, setBrand] = useState<{businessName: string; logo: string} | null>(null);
    const [brandError, setBrandError] = useState(false);
    useEffect(() => {
      setBrand(null); setBrandError(false);
      if (!clientId) return;
      const controller = new AbortController();
      fetch('/api/branding/' + encodeURIComponent(clientId), { signal: controller.signal }).then(async r => {
        if (!r.ok) throw new Error();
        setBrand(await r.json());
      }).catch(() => { if (!controller.signal.aborted) setBrandError(true); });
      return () => controller.abort();
    }, [clientId]);
    const [showPassword, setShowPassword] = useState(false);
    const [password, setPassword] = useState('');
    const [username, setUsername] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    const handlerAuth = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            const mssg = await login(username, password, clientId);
            if (mssg) {
                navigate(mssg === '__superroot__' ? '/admin' : '/dashboard');
            } else {
                setError('No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.');
            }
        } catch { setError('No se pudo conectar. Inténtalo de nuevo.'); }
        finally { setBusy(false); }
    };

    return (
        <div className={styles.container}>
            <aside className={styles.intro}>
                <Link to="/" className={styles.brand}>Atomic <span>Assistance</span></Link>
                <div><p>El día a día de tu taller, conectado.</p><h2>Todo en su sitio.<br />También tu tiempo.</h2><p>Gestiona las conversaciones, revisa la agenda y mantén a tu equipo al día desde un mismo espacio.</p></div>
                <span className={styles.introFooter}>Conversaciones · Agenda · Equipo</span>
            </aside>
            <form className={styles.form} onSubmit={handlerAuth}>
                <div className={styles.formHead}>
                    <Link to="/" className={styles.back}>Volver a Atomic</Link>
                    {brand?.logo && <img src={brand.logo} alt={brand.businessName} style={{ maxWidth: 160, maxHeight: 100, objectFit: 'contain' }} />}
                    <h1 className={styles.title}>{brand?.businessName || 'Iniciar sesión'}</h1>
                    {brandError && <p role="alert">Este acceso no está disponible. Contacta con Atomic.</p>}
                    <p className={styles.subtitle}>Accede a tu panel de Atomic Assistance</p>
                </div>

                <div className={styles.field}>
                    <label className={styles.label} htmlFor="username">Usuario</label>
                    <input
                        id="username"
                        className={styles.input}
                        type="text"
                        placeholder="Tu nombre de usuario"
                        autoComplete="username"
                        required
                        value={username}
                        onChange={e => setUsername(e.target.value)}
                    />
                </div>

                <div className={styles.field}>
                    <label className={styles.label} htmlFor="password">Contraseña</label>
                    <div className={styles.passwordWrap}>
                        <input
                            id="password"
                            className={styles.input}
                            type={showPassword ? 'text' : 'password'}
                            placeholder="••••••••"
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                        />
                        <button
                            type="button"
                            className={styles.eyeBtn}
                            onClick={() => setShowPassword(v => !v)}
                            aria-pressed={showPassword}
                            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        >
                            {showPassword ? (
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                                    <line x1="1" y1="1" x2="23" y2="23"/>
                                </svg>
                            ) : (
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                                    <circle cx="12" cy="12" r="3"/>
                                </svg>
                            )}
                        </button>
                    </div>
                </div>

                {error && <p role="alert" className={styles.error}>{error}</p>}
                <button type="submit" className={styles.submitBtn} disabled={busy || !!(clientId && !brand)}>{busy ? 'Accediendo…' : 'Entrar en mi panel'}</button>
            </form>
        </div>
    );
};

export default Login;
