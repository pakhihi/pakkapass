import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { captureVideoBlob, compressFile } from '../lib/image';
import Icon from '../components/Icon';

export default function Profile({ me, onDone, signOut }) {
  const p = me.profile ?? {};
  const [name, setName] = useState(p.name ?? '');
  const [rollNo, setRollNo] = useState(p.rollNo ?? '');
  const [dept, setDept] = useState(p.dept ?? '');
  const [photo, setPhoto] = useState(me.photoUrl);
  const [preview, setPreview] = useState(null); // { url, blob }
  const [camOn, setCamOn] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const video = useRef(null);
  const stream = useRef(null);
  const firstTime = !p.name || !p.photoKey;

  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  async function startCam() {
    setErr('');
    setPreview(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      setCamOn(true);
      setTimeout(() => {
        video.current.srcObject = stream.current;
        video.current.play();
      });
    } catch {
      setErr('Camera blocked. Allow camera access, or upload a photo instead.');
    }
  }

  function stopCam() {
    stream.current?.getTracks().forEach((t) => t.stop());
    setCamOn(false);
  }

  async function snap() {
    const blob = await captureVideoBlob(video.current);
    stopCam();
    setPreview({ url: URL.createObjectURL(blob), blob });
  }

  async function onFile(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    const blob = await compressFile(f);
    setPreview({ url: URL.createObjectURL(blob), blob });
  }

  async function usePhoto() {
    setBusy('Uploading…');
    setErr('');
    try {
      const { url } = await api('/me/photo-url', { method: 'POST' });
      const put = await fetch(url, { method: 'PUT', body: preview.blob, headers: { 'content-type': 'image/jpeg' } });
      if (!put.ok) throw new Error('Upload failed, please try again');
      setBusy('Checking face…');
      const r = await api('/me/photo-confirm', { method: 'POST' });
      setPhoto(r.photoUrl);
      setPreview(null);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  }

  async function save(e) {
    e.preventDefault();
    setBusy('Saving…');
    setErr('');
    try {
      await api('/me', { method: 'PUT', body: { name, rollNo, dept } });
      await onDone();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div>
      <section className="hero">
        <div className="label">{firstTime ? 'Step 1 of 2 · face registration' : 'Your profile'}</div>
        <h1 className="title" style={{ fontSize: 30, marginTop: 6 }}>{firstTime ? 'Register your face' : me.profile?.name}</h1>
      </section>

      <div className="camframe">
        {camOn ? (
          <video ref={video} playsInline muted className="mirror" />
        ) : preview ? (
          <img src={preview.url} alt="Photo preview" />
        ) : photo ? (
          <img src={photo} alt="Your registered face" />
        ) : (
          <div className="cam-empty">NO PHOTO YET</div>
        )}
        <div className="brackets"><i /></div>
      </div>
      <div className="strip">
        <div><div className="label">Tip 1</div><div className="v">Good light</div></div>
        <div><div className="label">Tip 2</div><div className="v">No mask</div></div>
        <div><div className="label">Tip 3</div><div className="v">Look straight</div></div>
      </div>

      <div className="form" style={{ alignItems: 'stretch' }}>
        {camOn ? (
          <div className="row" style={{ justifyContent: 'center', gap: 16 }}>
            <button className="shutter" onClick={snap} aria-label="Capture photo"><span /></button>
            <button className="btn sec" onClick={stopCam}>Cancel</button>
          </div>
        ) : preview ? (
          <div className="row">
            <button className="btn grow sig" onClick={usePhoto} disabled={!!busy}><Icon name="check" /> Use this photo</button>
            <button className="btn sec" onClick={startCam} disabled={!!busy}>Retake</button>
          </div>
        ) : (
          <div className="row">
            <button className="btn grow sig" onClick={startCam} disabled={!!busy}>
              <Icon name="camera" /> {photo ? 'Retake photo' : 'Open camera'}
            </button>
            <label className="btn sec">
              Upload
              <input type="file" accept="image/*" capture="user" hidden onChange={onFile} />
            </label>
          </div>
        )}
        <p className="label muted" style={{ textTransform: 'none', fontWeight: 500 }}>
          Stored privately. Used only to verify you at the gate.
        </p>
        {busy && <div className="status info"><Icon name="refresh" className="spin" /><div><b>{busy}</b></div></div>}
        {err && <div className="status bad"><Icon name="x" /><div><b>Try again</b>{err}</div></div>}
      </div>

      <form onSubmit={save} className="form" style={{ borderTop: 'var(--gp-rule)' }}>
        {firstTime && <div className="label">Step 2 of 2 · your details</div>}
        <label className="field"><span>Full name</span><input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <div className="form-grid">
          <label className="field"><span>Roll / employee no.</span><input value={rollNo} onChange={(e) => setRollNo(e.target.value)} placeholder="2205123" /></label>
          <label className="field"><span>Department</span><input value={dept} onChange={(e) => setDept(e.target.value)} placeholder="CSE" /></label>
        </div>
        <button type="submit" className="btn sig" disabled={!!busy || !photo}>
          {firstTime ? 'Save and show my pass' : 'Save changes'} <Icon name="arrow" />
        </button>
        {!photo && <span className="field"><span className="hint">Register your face first.</span></span>}
      </form>

      <div className="form" style={{ borderTop: 'var(--gp-rule)' }}>
        <div className="label muted">Signed in as {me.email} · {me.role}</div>
        <button className="btn sec" onClick={signOut}>Sign out</button>
      </div>
    </div>
  );
}
