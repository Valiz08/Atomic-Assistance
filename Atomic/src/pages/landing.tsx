import { Link } from 'react-router-dom';
import { useTheme } from '../hooks/useTheme';
import styles from './landing.module.css';

export default function Landing() {
  const { theme, toggle } = useTheme();
  return (
    <div className={styles.root}>
      <header className={styles.nav}>
        <Link className={styles.brand} to="/" aria-label="Atomic, inicio">Atomic<span>Assistance</span></Link>
        <nav aria-label="Navegación principal" className={styles.links}>
          <a href="#producto">El producto</a><a href="#funcionamiento">Cómo funciona</a>
          <button onClick={toggle} className={styles.theme} aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>{theme === 'dark' ? 'Claro' : 'Oscuro'}</button>
          <Link className={styles.access} to="/login">Acceder</Link>
        </nav>
      </header>
      <main>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.context}>Atención al cliente para talleres</p>
            <h1>Tu taller en marcha.<br /><span>Tu WhatsApp, atendido.</span></h1>
            <p className={styles.lead}>Conversaciones, citas y recordatorios en un mismo lugar. Atomic atiende las consultas mientras tú te ocupas de los vehículos.</p>
            <div className={styles.actions}><Link className={styles.primary} to="/login">Entrar en Atomic</Link><a className={styles.textLink} href="#producto">Conocer el producto</a></div>
          </div>
          <div className={styles.preview} aria-label="Ejemplo ilustrativo de conversación y cita">
            <div className={styles.previewHeader}><strong>Recepción del taller</strong><span>Ejemplo ilustrativo</span></div>
            <div className={styles.thread}>
              <p className={styles.customer}>Hola, necesito una revisión pre-ITV para mi Volkswagen Polo.</p>
              <p className={styles.assistant}>Podemos ayudarte. ¿Qué día te vendría bien traerlo?</p>
              <p className={styles.customer}>El jueves por la mañana.</p>
              <p className={styles.assistant}>Tenemos un hueco a las 9:00. ¿Te viene bien?</p>
              <p className={styles.customer}>Sí, perfecto.</p>
            </div>
            <div className={styles.booking}><div><span>Cita de ejemplo</span><strong>Revisión pre-ITV</strong><p>Volkswagen Polo · Jueves, 9:00</p></div><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-13 5 3 3 5-5"/></svg></div>
          </div>
        </section>
        <section id="producto" className={styles.overview}>
          <h2>De la primera consulta<br />a la próxima visita.</h2>
          <p>Un espacio de trabajo conectado con la actividad de tu taller. Revisa lo que está ocurriendo y actúa cuando haga falta.</p>
          <div className={styles.workflow}><span>Conversación</span><span>Disponibilidad</span><span>Cita</span><span>Recordatorio</span></div>
        </section>
        <section className={styles.detail}>
          <div><p className={styles.context}>Conversaciones</p><h2>Cada cliente,<br />con su contexto.</h2><p>Consulta el historial de WhatsApp, revisa las respuestas del asistente y toma el relevo cuando una consulta necesite atención personal.</p></div>
          <div className={styles.inbox}><div className={styles.inboxHead}>Bandeja de conversaciones <span>Ejemplo</span></div>{[['Consulta sobre servicios', 'Revisión pre-ITV y mantenimiento'], ['Solicitud de cita', 'Día, hora y vehículo en la conversación'], ['Atención personal', 'Pausa el asistente y responde tú']].map(([title,desc]) => <div className={styles.inboxRow} key={title}><strong>{title}</strong><p>{desc}</p></div>)}</div>
        </section>
        <section className={`${styles.detail} ${styles.reversed}`}>
          <div><p className={styles.context}>Agenda</p><h2>Una cita tiene que<br />encajar en tu taller.</h2><p>Organiza el trabajo por mecánico y disponibilidad. Configura los horarios, festivos y cierres para que las reservas respeten tu calendario.</p></div>
          <div className={styles.agenda}><div className={styles.inboxHead}>Una mañana en el taller <span>Ejemplo</span></div>{[['09:00','Revisión pre-ITV','Volkswagen Polo'],['10:30','Cambio de aceite','Seat Ibiza'],['12:00','Diagnóstico','Renault Clio']].map(([time,service,car]) => <div className={styles.agendaRow} key={time}><time>{time}</time><div><strong>{service}</strong><span>{car}</span></div></div>)}</div>
        </section>
        <section className={styles.documents}>
          <div><p className={styles.context}>Información del taller</p><h2>Respuestas que parten<br />de tus documentos.</h2><p>Sube los servicios, tarifas y condiciones de tu taller. Revisa los documentos disponibles para el asistente y actualízalos cuando cambie la información.</p></div>
          <div className={styles.fileList}>{[['PDF','Servicios y tarifas'],['DOCX','Información del taller'],['TXT / MD','Indicaciones y condiciones']].map(([type,title]) => <div key={type}><span>{type}</span><strong>{title}</strong></div>)}</div>
        </section>
        <section className={styles.reminder}><p className={styles.context}>Recordatorios</p><h2>La cita de mañana,<br />presente hoy.</h2><p>Atomic envía un recordatorio por WhatsApp el día anterior a la cita. Desde el panel puedes revisar los envíos y detectar los que requieren atención.</p></section>
        <section id="funcionamiento" className={styles.setup}>
          <div><p className={styles.context}>Puesta en marcha</p><h2>Preparado para<br />tu forma de trabajar.</h2></div>
          <ol><li><h3>Configura tu taller</h3><p>Añade el equipo, los horarios y el calendario de apertura.</p></li><li><h3>Incorpora tu información</h3><p>Sube y revisa los documentos con los que responderá el asistente.</p></li><li><h3>Conecta y comprueba</h3><p>Vincula WhatsApp y prueba las conversaciones antes de incorporarlo al día a día.</p></li></ol>
        </section>
        <section className={styles.faq}><h2>El control sigue<br />en tus manos.</h2><div><details><summary>¿Puedo responder personalmente?</summary><p>Sí. Puedes pausar el asistente en una conversación y responder desde el panel.</p></details><details><summary>¿Puedo revisar las citas?</summary><p>Sí. La agenda reúne las citas y su asignación al equipo. Puedes revisar sus detalles y gestionar los cambios.</p></details><details><summary>¿Qué pasa cuando cerramos por vacaciones?</summary><p>Puedes configurar los periodos de cierre en el calendario del taller para excluir esas fechas de la disponibilidad.</p></details></div></section>
        <section className={styles.final}><h2>Menos interrupciones.<br />Más tiempo para el taller.</h2><Link className={styles.primary} to="/login">Acceder a mi panel</Link></section>
      </main>
      <footer className={styles.footer}><Link className={styles.brand} to="/">Atomic<span>Assistance</span></Link><span>© {new Date().getFullYear()} Atomic Assistance</span><a href="#producto">Volver al producto</a></footer>
    </div>
  );
}
