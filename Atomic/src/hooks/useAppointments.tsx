export interface AppointmentData {
  userId: string;
  clientName: string;
  clientPhone: string;
  service: string;
  date: string;
  day?: string;
  time?: string;
  duration: number;
  notes: string;
  vehicle?: string;
  workerId?: string;
  workerName?: string;
}

async function request(path: string, method = 'GET', body?: object) {
  let res: Response;
  try {
    res = await fetch('/api/' + path, {
      method, headers: { 'Content-Type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('No se pudo confirmar la operación. Actualiza la agenda antes de repetirla.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || 'No se pudo completar la operación.');
  return data;
}

const getAppointments = (userId: string, start: string, end: string) =>
  request('appointments/' + userId + '?startDay=' + encodeURIComponent(start) + '&endDay=' + encodeURIComponent(end));
const getPending = (userId: string) => request('appointments/' + userId + '?status=pending');
const createAppointment = (data: AppointmentData) => request('appointments', 'POST', data);
const updateAppointment = (id: string, data: object) => request('appointments/' + id, 'PATCH', data);
const deleteAppointment = (id: string) => request('appointments/' + id, 'DELETE');

export const useAppointments = () => ({
  getAppointments, getPending, createAppointment, updateAppointment, deleteAppointment,
});
