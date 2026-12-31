import React, { createContext, useContext, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { auth } from '../store/slices/app.slice';
import type { RootState } from '../store/store';

interface AuthContextType {
  isAuthenticated: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const dispatch = useDispatch();
  const session = useSelector((state: RootState) => state.user.session);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const restore = async () => {
      try {
        const response = await fetch('/api/session', { signal: controller.signal });
        if (response.ok) dispatch(auth(await response.json()));
      } catch {
        // La página de acceso sigue disponible si falla la conexión.
      } finally {
        if (!controller.signal.aborted) setReady(true);
      }
    };
    restore();
    return () => controller.abort();
  }, [dispatch]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => dispatch(auth(null)), Math.max(0, session.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [dispatch, session]);

  const logout = async () => {
    const response = await fetch('/api/logout', { method: 'POST' });
    if (!response.ok) throw new Error('No se pudo cerrar la sesión');
    dispatch(auth(null));
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated: !!session, logout }}>
      {ready && children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
