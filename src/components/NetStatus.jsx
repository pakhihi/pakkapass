import { useEffect, useState } from 'react';
import Icon from './Icon';

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

/** Connection cell shown on every screen. `waiting` = queued offline scans (Phase 2). */
export default function NetStatus({ waiting = 0, syncing = false }) {
  const online = useOnline();
  if (syncing)
    return (
      <div className="conn syncing" role="status"><Icon name="refresh" size={14} className="spin" /> SYNCING…</div>
    );
  if (!online)
    return (
      <div className="conn offline" role="status">
        <Icon name="wifiOff" size={14} /> OFFLINE{waiting ? ` · ${waiting} WAITING` : ''}
      </div>
    );
  return <div className="conn" role="status"><span className="dot" /> ONLINE</div>;
}
