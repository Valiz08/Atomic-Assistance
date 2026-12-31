import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Landing from './pages/landing';

export const render = () => renderToString(<MemoryRouter><Landing /></MemoryRouter>);
