import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { api } from '../lib/api';
import { captureVideoBase64 } from '../lib/image';
import NetStatus from '../components/NetStatus';
import Icon from '../components/Icon';

const GRANTED_MS = 2500;
const DENIED_MS = 4000;
const hhmm = (ms = Date.now()) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

function speak(text) {
  // Phase 2 swaps this for Amazon Polly audio; the browser voice also works offline.
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {}
}

export default function Kiosk({ sessionId, onBack }) {
  const [session, setSession] = useState(null);
  const [phase, setPhase] = useState('scan'); // scan | face | checking
  const [facing, setFacing] = useState('user');
  const [result, setResult] = useState(null);
  const [count, setCount] = useState(3);
  const [counts, setCounts] = useState(null);
  const [recent, setRecent] = useState([]);
  const [clock, setClock] = useState(hhmm());
  const [err, setErr] = useState('');
  const scanner = useRef(null);
  const video = useRef(null);
  const stream = useRef(null);
  const qrText = useRef('');
  const kioskId = useRef(localStorage.getItem('pp-kiosk') || `kiosk-${Math.random().toString(36).slice(2, 8)}`);

  const loadStats = () =>
    api(`/sessions/${sessionId}/dashboard`)
      .then((d) => {
        setSession(d.session);
        setCounts(d.counts);
      })
      .catch((e) => setErr(e.message));

  useEffect(() => {
    localStorage.setItem('pp-kiosk', kioskId.current);
    loadStats();
    const s = setInterval(loadStats, 10000);
    const c = setInterval(() => setClock(hhmm()), 5000);
    return () => { clearInterval(s); clearInterval(c); };
  }, [sessionId]);

  const stopAll = async () => {
    try {
      if (scanner.current?.isScanning) await scanner.current.stop();
    } catch {}
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => () => void stopAll(), []);

  // Phase 1: scan the QR.
  useEffect(() => {
    if (phase !== 'scan' || result) return;
    let cancelled = false;
    (async () => {
      await stopAll();
      if (cancelled) return;
      scanner.current = new Html5Qrcode('qr-reader', { verbose: false });
      try {
        await scanner.current.start(
          { facingMode: facing },
          { fps: 12, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
          (text) => {
            if (!text.startsWith('PP1.')) return;
            qrText.current = text;
            setPhase('face');
          },
          () => {},
        );
        setErr('');
      } catch {
        setErr('Camera not available. Allow camera access (the site must be HTTPS).');
      }
    })();
    return () => { cancelled = true; };
  }, [phase, facing, result]);

  // Phase 2: capture the face, then verify.
  useEffect(() => {
    if (phase !== 'face') return;
    let timer;
    (async () => {
      await stopAll();
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
      video.current.srcObject = stream.current;
      await video.current.play();
      let n = 3;
      setCount(n);
      timer = setInterval(async () => {
        n -= 1;
        setCount(n);
        if (n > 0) return;
        clearInterval(timer);
        const image = captureVideoBase64(video.current);
        await stopAll();
        setPhase('checking');
        let r;
        try {
          r = await api('/gate/scan', { method: 'POST', body: { sessionId, qr: qrText.current, image, kioskId: kioskId.current } });
        } catch (e) {
          r = { result: 'DENY', reason: e.message };
        }
        r.capture = `data:image/jpeg;base64,${image}`;
        r.at = Date.now();
        const first = (r.name || '').split(' ')[0];
        speak(r.result === 'ALLOW' ? (r.reason ? `${first}, ${r.reason}` : `Welcome, ${first}`) : `Access denied. ${r.reason || ''}`);
        setResult(r);
        setRecent((x) => [r, ...x].slice(0, 3));
        if (r.sessionStatus) setSession((s) => (s ? { ...s, status: r.sessionStatus } : s));
        setPhase('scan');
        setTimeout(() => { setResult(null); loadStats(); }, r.result === 'ALLOW' ? GRANTED_MS : DENIED_MS);
      }, 700);
    })();
    return () => clearInterval(timer);
  }, [phase]);

  const waitingForFaculty = session?.type === 'class' && session?.status === 'SCHEDULED';

  return (
    <div className="kiosk">
      <div className="k-top">
        <button className="btn sec sm" style={{ background: 'transparent', color: '#fff' }} onClick={async () => { await stopAll(); onBack(); }} aria-label="Back to sessions">
          <Icon name="back" />
        </button>
        <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          GATE / {session?.title ?? '…'} {session?.venue ? `/ ${session.venue}` : ''}
        </span>
        <span className="tnum" style={{ fontSize: 26 }}>{clock}</span>
      </div>

      <div className="k-stage">
        <div className="k-cam">
          {phase === 'face' ? <video ref={video} playsInline muted /> : <div id="qr-reader" />}
          <div className="brackets"><i /></div>
          {phase === 'face' && <div className="k-count tnum">{count > 0 ? count : ''}</div>}
          {phase === 'checking' && (
            <div className="cam-empty" style={{ background: 'rgba(10,10,10,.7)', fontSize: 28 }}>
              <span><Icon name="refresh" size={40} className="spin" /> VERIFYING…</span>
            </div>
          )}
        </div>
        <div className="k-caption">
          {phase === 'face' ? 'Look at the camera' : phase === 'checking' ? 'Checking face…' : waitingForFaculty ? 'Faculty: scan to open class' : 'Show your pass'}
        </div>
        {err && <div className="status bad"><Icon name="x" /><div><b>Kiosk problem</b>{err}</div></div>}
      </div>

      <aside className="k-side">
        <div className={waitingForFaculty ? 'sigcell' : ''}>
          <div className="label">Session</div>
          <div style={{ fontSize: 22, fontWeight: 900, textTransform: 'uppercase', marginTop: 4 }}>
            {session?.type ?? ''} · {statusText(session)}
          </div>
          {session?.assignedFacultyName && <div className="label" style={{ marginTop: 6 }}>Faculty: {session.actualFacultyName || session.assignedFacultyName}</div>}
        </div>
        <div className="label" style={{ fontSize: 13 }}>Mode: auto entry / exit by presence</div>
        <div className="kc">
          <div><div className="label">In</div><div className="n">{counts?.inside ?? '–'}</div></div>
          <div><div className="label">Out</div><div className="n">{counts?.left ?? '–'}</div></div>
          <div style={{ background: counts?.denied ? 'var(--gp-danger)' : undefined }}><div className="label">Denied</div><div className="n">{counts?.denied ?? '–'}</div></div>
        </div>
        <div style={{ flex: 1 }}>
          <div className="label" style={{ marginBottom: 6 }}>Last scans</div>
          {recent.length === 0 && <div className="label muted" style={{ color: '#aaa' }}>None yet</div>}
          {recent.map((r) => (
            <div key={r.at} className="last">
              <span style={{ color: r.result === 'ALLOW' ? 'var(--gp-ok)' : 'var(--gp-danger)' }}>{r.result === 'ALLOW' ? '✓' : '✕'} {(r.name || 'UNKNOWN').toUpperCase()}</span>
              <span>{hhmm(r.at)}</span>
            </div>
          ))}
        </div>
        <div style={{ padding: 0, display: 'flex', justifyContent: 'space-between', borderBottom: 0 }}>
          <button className="btn sec sm" style={{ background: 'transparent', color: '#fff', border: 0 }} onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}>
            <Icon name="refresh" size={16} /> Switch camera
          </button>
          <div style={{ color: 'var(--gp-ink)', background: 'var(--gp-paper)', display: 'flex' }}><NetStatus /></div>
        </div>
      </aside>

      {result && <Verdict r={result} session={session} />}
    </div>
  );
}

function statusText(s) {
  if (!s) return '…';
  if (s.status === 'SCHEDULED') return s.type === 'class' ? 'Waiting for faculty' : 'Scheduled';
  return s.status === 'OPEN' ? 'Open' : 'Closed';
}

function Verdict({ r, session }) {
  const ok = r.result === 'ALLOW';
  const first = (r.name || '').split(' ')[0];
  const line = ok
    ? r.reason
      ? r.reason
      : r.direction === 'EXIT'
        ? `Exit · ${r.durationMin} min · ${r.attended ? 'attendance marked' : 'too short for attendance'}`
        : 'Entry recorded'
    : r.reason;
  return (
    <div className={`verdict ${ok ? 'granted' : 'denied'}`} role="alert" aria-live="assertive">
      <div className="v-top">
        <span>{ok ? r.direction || 'ENTRY' : 'DENIED'} / {session?.title ?? ''}</span>
        <span className="tnum">{hhmm(r.at)}</span>
      </div>
      <div className="v-main">
        <Icon name={ok ? 'check' : 'x'} size={140} stroke={3.2} label={ok ? 'Access granted' : 'Access denied'} />
        <div>
          <div className="v-word">{ok ? 'GRANTED' : 'DENIED'}</div>
          {ok ? (
            <>
              <div className="v-who">{r.name}{r.rollNo ? ` — ${r.rollNo}` : ''}</div>
              <div className="v-who" style={{ fontSize: 'clamp(18px,2.2vw,26px)', marginTop: 8 }}>{line}</div>
            </>
          ) : (
            <>
              <div className="v-reason">{line}</div>
              {r.name && <div className="v-who" style={{ fontSize: 'clamp(18px,2.2vw,26px)' }}>Pass owner: {r.name}</div>}
            </>
          )}
        </div>
      </div>
      <div className="v-photos">
        <div>{r.photoUrl && <img src={r.photoUrl} alt="Registered photo" />}<span className="lbl">{ok ? 'Pass photo' : `Pass owner${r.name ? ` · ${r.name}` : ''}`}</span></div>
        <div>{r.capture && <img src={r.capture} alt="Live capture" />}<span className="lbl">{ok ? 'Live capture' : 'Captured face'}</span></div>
      </div>
      <div className="v-foot" style={{ '--drain': `${ok ? GRANTED_MS : DENIED_MS}ms` }}>
        <span className="tnum">{r.similarity !== undefined ? `MATCH ${r.similarity}%` : 'NO MATCH SCORE'}</span>
        <span>{ok ? `“WELCOME, ${first.toUpperCase()}.”` : 'LOGGED AS DENIED ATTEMPT'}</span>
        <span>NEXT SCAN IN {Math.round((ok ? GRANTED_MS : DENIED_MS) / 1000)} S</span>
        <div className="drain" />
      </div>
    </div>
  );
}

export function StatusPill({ status, type }) {
  if (status === 'OPEN') return <span className="chip ok"><Icon name="check" size={12} /> Open</span>;
  if (status === 'SCHEDULED')
    return <span className="chip sig">{type === 'class' ? 'Waiting for faculty' : 'Scheduled'}</span>;
  return <span className="chip">Closed</span>;
}
