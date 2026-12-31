import { useEffect } from 'react';
import { io } from 'socket.io-client';

export function useSocket(
  onConnect: () => void,
  onChange: (contactId: string) => void,
  onAutomation: (enabled: boolean) => void,
) {
  useEffect(() => {
    const socket = io(window.location.origin, { reconnectionAttempts: 5 });
    socket.on('connect', onConnect);
    socket.on('receive_message', ({ from }) => onChange(from));
    socket.on('ia_reply', ({ to }) => onChange(to));
    socket.on('record_changed', ({ contactId }) => onChange(contactId));
    socket.on('automation_changed', ({ enabled }) => onAutomation(enabled));
    return () => { socket.disconnect(); };
  }, [onConnect, onChange, onAutomation]);
}
