import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import Icon from '../components/Icon';

const fmt = (ms) => (ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '—');

export default function Attendance() {
  const [records, setRecords] = useState(null);
  const [err, setErr] = useState('');

  const load = () => api('/me/attendance').then((r) => setRecords(r.records)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  if (err)
    return (
      <div className="form">
        <div className="status bad"><Icon name="x" /><div><b>Couldn't load attendance</b>{err}</div></div>
        <button className="btn" onClick={load}>Retry</button>
      </div>
    );
  if (!records) return <div className="form"><div className="skel" style={{ height: 120 }} /><div className="skel" style={{ height: 240 }} /></div>;

  const done = records.filter((r) => r.status === 'LEFT');
  const present = done.filter((r) => r.attended).length;
  const pct = done.length ? Math.round((present / done.length) * 100) : null;
  const tone = pct === null ? '' : pct < 75 ? 'bad' : pct < 80 ? 'warn' : 'ok';
  const canMiss = done.length ? Math.max(0, Math.floor(present / 0.75 - done.length)) : 0;

  return (
    <div>
      <div className="band" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
        <div>
          <div className="label">Overall attendance</div>
          <div className="tnum" style={{ fontSize: 96, fontWeight: 900, lineHeight: 0.9, letterSpacing: '-.04em' }}>
            {pct === null ? '—' : `${pct}%`}
          </div>
        </div>
        <div className="label" style={{ textAlign: 'right' }}>{present} / {done.length} sessions</div>
      </div>
      {pct !== null && (
        <div className="form" style={{ paddingBottom: 0 }}>
          {tone === 'ok' ? (
            <div className="status ok"><Icon name="check" /><div><b>On track</b>You can miss {canMiss} more session{canMiss === 1 ? '' : 's'} and stay above 75%.</div></div>
          ) : (
            <div className={`status ${tone}`}><Icon name="alert" /><div><b>{tone === 'bad' ? 'Below 75%' : 'Close to 75%'}</b>{tone === 'bad' ? 'Attend every upcoming class to recover.' : `You can miss only ${canMiss} more session${canMiss === 1 ? '' : 's'}.`}</div></div>
          )}
        </div>
      )}
      <div style={{ padding: '0 16px 16px' }}>
        <div className="label" style={{ padding: '16px 0 4px' }}>History</div>
        {records.length === 0 && <div className="empty">No sessions yet · your gate scans appear here</div>}
        {records
          .sort((a, b) => (b.entryAt ?? 0) - (a.entryAt ?? 0))
          .map((r) => (
            <div key={r.sessionId} className="lrow">
              <div className="grow">
                <div className="nm">{r.sessionTitle || 'Session'}</div>
                <div className="meta tnum">IN {fmt(r.entryAt)} · OUT {fmt(r.exitAt)}{r.durationMin !== undefined ? ` · ${r.durationMin} MIN` : ''}</div>
              </div>
              {r.status === 'INSIDE' ? (
                <span className="chip sig">Inside</span>
              ) : r.attended ? (
                <span className="chip ok"><Icon name="check" size={12} /> Present</span>
              ) : (
                <span className="chip bad"><Icon name="x" size={12} /> Too short</span>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
