import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ensureCert, qrForWindow, currentWindow, WINDOW_MS, resetDevice } from '../lib/pass';
import { useOnline } from '../components/NetStatus';
import Icon from '../components/Icon';
import { api } from '../lib/api';

const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export default function Pass({ me }) {
  const online = useOnline();
  const [cert, setCert] = useState(null);
  const [qr, setQr] = useState('');
  const [left, setLeft] = useState(15);
  const [err, setErr] = useState('');
  const [next, setNext] = useState(null);
  const lastW = useRef(-1);

  async function load(force = false) {
    setErr('');
    try {
      setCert(await ensureCert({ force }));
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    load();
    api('/sessions')
      .then((r) => {
        const now = Date.now();
        const upcoming = r.sessions
          .filter((s) => s.status !== 'CLOSED' && s.scheduledEnd > now)
          .sort((a, b) => a.scheduledStart - b.scheduledStart)[0];
        setNext(upcoming ?? null);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!cert) return;
    let alive = true;
    const tick = async () => {
      const w = currentWindow();
      setLeft(Math.ceil((WINDOW_MS - (Date.now() % WINDOW_MS)) / 1000));
      if (w !== lastW.current) {
        lastW.current = w;
        const text = await qrForWindow(cert, w);
        const url = await QRCode.toDataURL(text, { errorCorrectionLevel: 'L', margin: 0, width: 520, color: { dark: '#0A0A0A', light: '#FFFFFF' } });
        if (alive) setQr(url);
      }
    };
    tick();
    const t = setInterval(tick, 500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [cert]);

  const p = me.profile ?? {};
  const [first, ...rest] = (p.name || 'You').split(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 118px)' }}>
      <section className="hero">
        <div className="label" style={{ fontSize: 12 }}>
          {me.role.toUpperCase()} / {p.rollNo || p.dept || 'NO ROLL NO.'}
        </div>
        <h1>{first}<br />{rest.join(' ')}</h1>
      </section>
      <div className="strip">
        <div><div className="label">Next</div><div className="v">{next ? next.title : '—'}</div></div>
        <div><div className="label">Room</div><div className="v">{next?.venue || '—'}</div></div>
        <div><div className="label">Time</div><div className="v tnum">{next ? fmtTime(next.scheduledStart) : '—'}</div></div>
      </div>

      <div className="pass-main">
        {err && (
          <div className="status bad" style={{ width: '100%' }}>
            <Icon name="x" /><div><b>Pass unavailable</b>{err}</div>
          </div>
        )}
        {!online && cert && <span className="chip warn"><Icon name="wifiOff" size={12} /> Offline pass</span>}
        <div className="qrwell">
          {qr ? (
            <img src={qr} role="img" alt="Rotating entry QR code, refreshes every 15 seconds" />
          ) : (
            <div className="ph" aria-label="Preparing pass" />
          )}
        </div>
        <div className="segs">
          <div className="segrow" aria-hidden="true">
            {Array.from({ length: 15 }, (_, i) => <div key={i} className={`seg ${i < left ? 'on' : ''}`} />)}
          </div>
          <div className="segcap tnum">
            <span aria-live="polite">NEW CODE IN {left}S</span>
            <span>NO SCREENSHOTS</span>
          </div>
        </div>
        <button
          className="btn sec sm"
          onClick={async () => {
            if (!confirm('Re-register this phone as your pass device?')) return;
            await resetDevice();
            lastW.current = -1;
            setQr('');
            load(true);
          }}
        >
          <Icon name="refresh" size={16} /> Pass not scanning? Reset device
        </button>
      </div>
    </div>
  );
}
