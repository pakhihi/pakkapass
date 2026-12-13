import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { StatusPill } from './Kiosk';
import Icon from '../components/Icon';

const localInput = (ms) => new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const when = (ms) => new Date(ms).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

export default function Sessions({ me, go }) {
  const [sessions, setSessions] = useState(null);
  const [faculty, setFaculty] = useState([]);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    title: '',
    type: 'class',
    dept: me.profile?.dept ?? '',
    venue: '',
    assignedFacultyId: me.role === 'faculty' ? me.userId : '',
    start: localInput(Date.now()),
    durationMin: 60,
    minDurationMin: 50,
  });

  const load = () => api('/sessions').then((r) => setSessions(r.sessions)).catch((e) => setErr(e.message));

  useEffect(() => {
    load();
    api('/users?role=faculty').then((r) => setFaculty(r.users)).catch(() => {});
  }, []);

  async function create(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const start = new Date(f.start).getTime();
      const s = await api('/sessions', {
        method: 'POST',
        body: {
          title: f.title,
          type: f.type,
          dept: f.dept,
          venue: f.venue,
          assignedFacultyId: f.type === 'class' ? f.assignedFacultyId : undefined,
          scheduledStart: start,
          scheduledEnd: start + Number(f.durationMin) * 60000,
          minDurationMin: Number(f.minDurationMin),
        },
      });
      setShow(false);
      go({ page: 'dashboard', id: s.sessionId });
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <div>
      <section className="hero row between">
        <div>
          <div className="label">{me.role} · {me.profile?.name}</div>
          <h1 className="title" style={{ fontSize: 32, marginTop: 6 }}>Sessions</h1>
        </div>
        <button className={`btn ${show ? 'sec' : ''}`} onClick={() => setShow(!show)}>
          {show ? 'Cancel' : <><Icon name="plus" /> New session</>}
        </button>
      </section>
      {err && <div className="form" style={{ paddingBottom: 0 }}><div className="status bad"><Icon name="x" /><div><b>Something went wrong</b>{err}</div></div></div>}

      {show && (
        <form className="form" onSubmit={create} style={{ borderBottom: 'var(--gp-rule)', background: 'var(--gp-white)' }}>
          <label className="field"><span>Title</span><input value={f.title} onChange={set('title')} placeholder="Data Structures · Lecture 12" required /></label>
          <div className="form-grid">
            <label className="field"><span>Type</span>
              <select value={f.type} onChange={set('type')}>
                <option value="class">Class</option>
                <option value="event">Event</option>
                <option value="exam">Exam</option>
                <option value="hostel">Hostel</option>
              </select>
            </label>
            <label className="field"><span>Department</span><input value={f.dept} onChange={set('dept')} placeholder="CSE" /></label>
          </div>
          {f.type === 'class' && (
            <label className="field"><span>Assigned faculty</span>
              <select value={f.assignedFacultyId} onChange={set('assignedFacultyId')} required>
                <option value="">Select faculty…</option>
                {faculty.map((u) => <option key={u.userId} value={u.userId}>{u.name}{u.dept ? ` (${u.dept})` : ''}</option>)}
              </select>
              <span className="hint">Students can enter only after this faculty member face-scans in.</span>
            </label>
          )}
          <label className="field"><span>Venue</span><input value={f.venue} onChange={set('venue')} placeholder="C 211" /></label>
          <div className="form-grid">
            <label className="field"><span>Starts</span><input type="datetime-local" value={f.start} onChange={set('start')} /></label>
            <label className="field"><span>Length (min)</span><input type="number" min="5" value={f.durationMin} onChange={set('durationMin')} /></label>
          </div>
          <label className="field"><span>Minimum minutes inside for attendance</span>
            <input type="number" min="1" value={f.minDurationMin} onChange={set('minDurationMin')} />
          </label>
          <button type="submit" className="btn sig" disabled={busy}>{busy ? 'Creating…' : 'Create session'}</button>
        </form>
      )}

      {sessions === null && !err && <div className="form"><div className="skel" style={{ height: 72 }} /><div className="skel" style={{ height: 72 }} /></div>}
      {sessions?.length === 0 && <div className="form"><div className="empty">No sessions yet · create one to open a gate</div></div>}
      {sessions?.map((s) => (
        <div key={s.sessionId} className="srow">
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ marginBottom: 4 }}>
              <h3>{s.title}</h3>
              <StatusPill status={s.status} type={s.type} />
            </div>
            <div className="meta mono" style={{ fontSize: 12 }}>
              {s.type.toUpperCase()} · {s.venue || '—'} · {when(s.scheduledStart)}{s.assignedFacultyName ? ` · ${s.assignedFacultyName}` : ''}
            </div>
          </div>
          <div className="row">
            <button className="btn sm" onClick={() => go({ page: 'kiosk', id: s.sessionId })}><Icon name="scanFace" size={16} /> Kiosk</button>
            <button className="btn sec sm" onClick={() => go({ page: 'dashboard', id: s.sessionId })}>Live</button>
          </div>
        </div>
      ))}
    </div>
  );
}
