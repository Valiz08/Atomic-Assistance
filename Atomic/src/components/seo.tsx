import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const titles: Record<string, string> = {
  '/': 'Atomic Assistance | Atención al cliente para tu negocio',
  '/login': 'Acceder | Atomic Assistance',
  '/dashboard': 'Resumen | Atomic Assistance',
  '/chat': 'Conversaciones | Atomic Assistance',
  '/calendar': 'Agenda | Atomic Assistance',
  '/settings': 'Configuración | Atomic Assistance',
  '/admin': 'Administración | Atomic Assistance',
};
export default function Seo() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = titles[pathname] || 'Página no encontrada | Atomic Assistance';
    document.querySelector('meta[name="robots"]')?.setAttribute('content', pathname === '/' ? 'index, follow' : 'noindex, nofollow');
    if (pathname !== '/') document.querySelector('link[rel="canonical"]')?.remove();
  }, [pathname]);
  return null;
}
