import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { StatusPill } from './Kiosk';
import Icon from '../components/Icon';

const t = (ms) => (ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '—');

export default function Dashboard({ sessionId, onBack, onKiosk }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [updated, setUpdated] = useState(null);

  async function load() {
    try {
      setD(await api(`/sessions/${sessionId}/dashboard`));
      setUpdated(Date.now());
      setErr('');
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    load();
    const i = setInterval(load, 4000);
    return () => clearInterval(i);
  }, [sessionId]);

  if (!d)
    return err ? (
      <div className="form">
        <div className="status bad"><Icon name="x" /><div><b>Couldn't load session</b>{err}</div></div>
        <button className="btn" onClick={load}>Retry</button>
      </div>
    ) : (
      <div className="form"><div className="skel" style={{ height: 90 }} /><div className="skel" style={{ height: 110 }} /><div className="skel" style={{ height: 260 }} /></div>
    );

  const { session: s, people, denied, counts } = d;
  const students = people.filter((p) => p.role !== 'faculty');
  const faculty = people.filter((p) => p.role === 'faculty');
  const inside = students.filter((p) => p.status === 'INSIDE' && (!q || `${p.name} ${p.rollNo}`.toLowerCase().includes(q.toLowerCase())));
  const left = students.filter((p) => p.status === 'LEFT');
  const lateMin = s.actualStartAt ? Math.round((s.actualStartAt - s.scheduledStart) / 60000) : null;

  return (
    <div>
      <div className="band row between" style={{ padding: '10px 16px' }}>
        <button className="btn sec sm" onClick={onBack}><Icon name="back" size={16} /> Sessions</button>
        <div className="row">
          <button className="btn sig sm" onClick={onKiosk}><Icon name="scanFace" size={16} /> Open kiosk</button>
          {s.status !== 'CLOSED' && (
            <button
              className="btn sec sm"
              onClick={async () => {
                if (!confirm('Close this session? Students will no longer be able to enter.')) return;
                await api(`/sessions/${sessionId}/close`, { method: 'POST' });
                load();
              }}
            >
              Close session
            </button>
          )}
        </div>
      </div>

      <section className="hero">
        <div className="row between">
          <div className="label">{s.type} · {s.dept} · {s.venue || 'No venue'}</div>
          <StatusPill status={s.status} type={s.type} />
        </div>
        <h1 className="title" style={{ fontSize: 32, marginTop: 6 }}>{s.title}</h1>
      </section>
      <div className="strip">
        <div><div className="label">Scheduled</div><div className="v tnum">{t(s.scheduledStart)}–{t(s.scheduledEnd)}</div></div>
        {s.type === 'class' && <div><div className="label">Faculty</div><div className="v">{s.actualFacultyName || s.assignedFacultyName || '—'}</div></div>}
        <div>
          <div className="label">Started</div>
          <div className="v tnum">{t(s.actualStartAt)} {lateMin !== null && lateMin > 2 && <span className="chip warn">Late +{lateMin} min</span>}</div>
        </div>
        <div><div className="label">Attendance needs</div><div className="v tnum">{s.minDurationMin} min</div></div>
      </div>

      <div className="counts">
        <div className="sig"><div className="label">Inside</div><div className="n">{counts.inside}</div></div>
        <div><div className="label">Left</div><div className="n">{counts.left}</div></div>
        <div><div className="label">Attendance ✓</div><div className="n">{counts.attended}</div></div>
        <div className={counts.denied ? 'bad' : ''}><div className="label">Denied</div><div className="n">{counts.denied}</div></div>
      </div>

      {err && <div className="form" style={{ paddingBottom: 0 }}><div className="status warn"><Icon name="wifiOff" /><div><b>Connection problem</b>Showing data from {t(updated)}. Retrying…</div></div></div>}

      <div className="panels">
        <Panel title={`Denied attempts · ${denied.length}`} tone={denied.length ? 'bad' : ''}>
          {denied.length ? (
            denied.map((e) => (
              <div key={e.sk} className="lrow">
                {e.captureUrl ? <img src={e.captureUrl} alt="Captured face" className="thumb" /> : <div className="thumb" />}
                <div className="grow">
                  <div className="nm">{e.name || 'Unknown person'}</div>
                  <div className="meta">{e.reason}{e.similarity !== undefined ? ` · MATCH ${e.similarity}%` : ''}</div>
                </div>
                <span className="meta tnum">{t(e.ts)}</span>
              </div>
            ))
          ) : (
            <div className="empty">No denied attempts</div>
          )}
        </Panel>

        <Panel title={`Inside · ${counts.inside}`}>
          <label className="field" style={{ padding: '12px 0 4px' }}>
            <span className="sr-only" style={{ display: 'none' }}>Search</span>
            <input placeholder="Search name or roll no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people inside" />
          </label>
          {inside.length ? inside.map((p) => <Person key={p.userId} p={p} />) : <div className="empty">{q ? 'No match' : 'Nobody inside yet'}</div>}
        </Panel>

        <Panel title={`Left · ${left.length}`}>
          {left.length ? left.map((p) => <Person key={p.userId} p={p} />) : <div className="empty">Nobody has left</div>}
        </Panel>

        <Panel title="Faculty">
          {faculty.length ? (
            faculty.map((p) => <Person key={p.userId} p={p} />)
          ) : (
            <div className="empty">{s.type === 'class' ? 'Faculty has not scanned in yet' : 'No faculty scans'}</div>
          )}
        </Panel>
      </div>
      <div className="label muted" style={{ padding: 16 }}>Live · updates every 4 s · last {t(updated)}</div>
    </div>
  );
}

function Panel({ title, tone, children }) {
  return (
    <section className="panel">
      <div className="panel-h" style={tone === 'bad' ? { background: 'var(--gp-danger)' } : undefined}><h3>{title}</h3></div>
      <div className="panel-b">{children}</div>
    </section>
  );
}

function Person({ p }) {
  return (
    <div className="lrow">
      <div className="grow">
        <div className="nm">{p.name} <span className="meta">{p.rollNo}</span></div>
        <div className="meta tnum">IN {t(p.entryAt)}{p.exitAt ? ` · OUT ${t(p.exitAt)} · ${p.durationMin} MIN` : ''} · MATCH {p.lastSimilarity ?? '—'}%</div>
      </div>
      {p.status === 'INSIDE' && <span className="chip sig">Inside</span>}
      {p.status === 'LEFT' && (p.attended ? <span className="chip ok"><Icon name="check" size={12} /> Present</span> : <span className="chip warn">! Left early</span>)}
    </div>
  );
}
