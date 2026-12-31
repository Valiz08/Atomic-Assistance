import { useState } from 'react';
import { useUser, type PdfEntry } from '../../hooks/useUser';
import styles from './settings.module.css';

export const pdfStatus = {
  legacy: 'Sin procesar',
  processing: 'Procesando…',
  ready: 'Listo',
  error: 'Error',
};

interface Props {
  pdf: PdfEntry;
  businessId: string;
  restaurant: boolean;
  onChange: () => Promise<void>;
}

export default function PdfReview({ pdf, businessId, restaurant, onChange }: Props) {
  const { ask } = useUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState('');

  const update = async (action: 'publish' | 'retry' | 'deactivate') => {
    setBusy(true);
    setError('');
    try {
      const result = await fetch('/api/user/' + businessId + '/pdf/' + pdf.id + '/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewed: restaurant && action === 'publish' }),
      });
      if (!result.ok) {
        const data = await result.json().catch(() => null);
        setError(data?.message || 'No se pudo actualizar el documento.');
      }
      await onChange();
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.review} aria-live="polite">
      {pdf.status === 'processing' && <p>{restaurant ? 'Estamos leyendo el documento. La versión publicada sigue vigente.' : 'Estamos leyendo el documento. La IA lo usará automáticamente cuando termine.'}</p>}
      {pdf.status === 'error' && <p role="alert">{pdf.error}</p>}
      {pdf.status === 'legacy' && <p>Procesa este documento para poder publicarlo.</p>}
      {(pdf.status === 'legacy' || pdf.status === 'error') && (
        <button className={styles.uploadBtn} disabled={busy} onClick={() => update('retry')}>
          {pdf.status === 'error' ? 'Reintentar' : 'Procesar documento'}
        </button>
      )}

      {restaurant && pdf.status === 'ready' && (
        <>
          <strong>{pdf.products.length} productos</strong>
          <div className={styles.menuList}>
            {pdf.products.map(product => (
              <div key={product.name}>
                <span>{product.name}</span>
                <b>{(product.priceCents / 100).toFixed(2).replace('.', ',')} €</b>
                <small>{product.ingredients || 'Ingredientes sin especificar'}</small>
              </div>
            ))}
          </div>
          {!pdf.active && <p>Comprueba que están todos los productos y que los precios e ingredientes coinciden con el documento. Si hay errores, sube una carta corregida.</p>}
        </>
      )}

      {!restaurant && pdf.active && <p>La IA ya consulta este documento al responder.</p>}
      {pdf.status === 'ready' && !pdf.active && (
        <button className={styles.uploadBtn} disabled={busy} onClick={() => update('publish')}>
          {restaurant ? 'He revisado la carta. Publicar' : 'Usar en las respuestas'}
        </button>
      )}
      {pdf.active && <button className={styles.uploadBtn} disabled={busy} onClick={() => update('deactivate')}>Dejar de usar este documento</button>}
      {pdf.active && (
        <form className={styles.testForm} onSubmit={async event => {
          event.preventDefault();
          if (!question.trim() || busy) return;
          setBusy(true);
          setReply('');
          try {
            setReply(await ask(question.trim(), businessId));
          } finally {
            setBusy(false);
          }
        }}>
          <label htmlFor="test-question">{restaurant ? 'Probar la carta vigente' : 'Probar los documentos activos'}</label>
          <div>
            <input id="test-question" className={styles.formInput} value={question} required
              onChange={event => setQuestion(event.target.value)}
              placeholder={restaurant ? '¿Qué cuesta menos de 12 €?' : 'Escribe una pregunta'} />
            <button type="submit" className={styles.uploadBtn} disabled={busy || !question.trim()}>
              {busy ? 'Consultando…' : 'Probar'}
            </button>
          </div>
          {reply && <output>{reply}</output>}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
