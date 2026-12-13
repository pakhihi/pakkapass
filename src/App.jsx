import { useEffect, useState } from 'react';
import { Authenticator, SelectField } from '@aws-amplify/ui-react';
import '@aws-amplify/ui-react/styles.css';
import { api } from './lib/api';
import NetStatus from './components/NetStatus';
import Icon from './components/Icon';
import Profile from './pages/Profile';
import Pass from './pages/Pass';
import Attendance from './pages/Attendance';
import Sessions from './pages/Sessions';
import Kiosk from './pages/Kiosk';
import Dashboard from './pages/Dashboard';

const STAFF = ['organiser', 'faculty', 'hod', 'admin', 'warden'];

const formFields = {
  signIn: { username: { label: 'Email', placeholder: 'you@college.edu' } },
  signUp: {
    name: { label: 'Full name', placeholder: 'As on your college ID', order: 1, isRequired: true },
    email: { label: 'Email', order: 2 },
    password: { order: 3 },
    confirm_password: { order: 4 },
  },
};

const components = {
  Header: () => (
    <div className="auth-hero">
      <div className="label">KIIT · AWS CODE QUEST</div>
      <h1>Pakka<br />Pass</h1>
      <p>Faster entry, honest attendance.</p>
    </div>
  ),
  Footer: () => <div className="auth-note">Role is set at sign-up · face verified at every gate</div>,
  SignUp: {
    FormFields() {
      return (
        <>
          <Authenticator.SignUp.FormFields />
          <SelectField name="custom:role" label="I am a" defaultValue="student">
            <option value="student">Student</option>
            <option value="faculty">Faculty</option>
            <option value="organiser">Organiser / Invigilator</option>
            <option value="hod">HOD</option>
            <option value="warden">Warden</option>
          </SelectField>
        </>
      );
    },
  },
};

// Tiny hash router: #/pass, #/attend, #/sessions, #/profile, #/kiosk/<id>, #/dashboard/<id>
function useRoute() {
  const parse = () => {
    const [page, id] = window.location.hash.replace(/^#\/?/, '').split('/');
    return { page: page || '', id };
  };
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = ({ page, id }) => (window.location.hash = `/${page}${id ? `/${id}` : ''}`);
  return [route, go];
}

function Shell({ signOut }) {
  const [me, setMe] = useState(null);
  const [err, setErr] = useState('');
  const [route, go] = useRoute();

  const loadMe = () =>
    api('/me')
      .then((m) => { setMe(m); setErr(''); })
      .catch((e) => setErr(e.message));
  useEffect(() => {
    loadMe();
  }, []);

  if (!me)
    return (
      <div className="center-screen">
        {err ? (
          <div style={{ width: '100%', maxWidth: 420 }}>
            <div className="status bad"><Icon name="x" /><div><b>Can't load your account</b>{err}</div></div>
            <button className="btn block" style={{ marginTop: 12 }} onClick={loadMe}>Retry</button>
          </div>
        ) : (
          <div className="skel" style={{ width: 240, height: 240 }} />
        )}
      </div>
    );

  const isStaff = me.groups.some((g) => STAFF.includes(g));
  const needsProfile = !me.profile?.name || !me.profile?.photoKey;
  let page = route.page || (isStaff && !needsProfile ? 'sessions' : 'pass');
  if (needsProfile && page !== 'profile') page = 'profile';

  if (page === 'kiosk' && route.id) return <Kiosk sessionId={route.id} onBack={() => go({ page: 'sessions' })} />;

  const tabs = isStaff
    ? [['sessions', 'Sessions'], ['pass', 'Pass'], ['profile', 'Profile']]
    : [['pass', 'Pass'], ['attend', 'Attend.'], ['profile', 'Profile']];
  const active = page === 'dashboard' ? 'sessions' : page;
  const wide = page === 'dashboard' || page === 'sessions';

  return (
    <div className={`app ${wide ? '' : 'narrow'}`}>
      <header className="hdr">
        <div className="mark"><i />PAKKA PASS</div>
        <NetStatus />
      </header>
      <main className="content">
        {page === 'profile' && (
          <Profile me={me} signOut={signOut} onDone={async () => { await loadMe(); go({ page: isStaff ? 'sessions' : 'pass' }); }} />
        )}
        {page === 'pass' && <Pass me={me} />}
        {page === 'attend' && <Attendance me={me} />}
        {page === 'sessions' && isStaff && <Sessions me={me} go={go} />}
        {page === 'dashboard' && route.id && (
          <Dashboard sessionId={route.id} onBack={() => go({ page: 'sessions' })} onKiosk={() => go({ page: 'kiosk', id: route.id })} />
        )}
      </main>
      {!needsProfile && (
        <nav className="tabbar" aria-label="Main">
          {tabs.map(([p, label]) => (
            <a key={p} href={`#/${p}`} aria-current={active === p ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  return (
    <Authenticator formFields={formFields} components={components}>
      {({ signOut }) => <Shell signOut={signOut} />}
    </Authenticator>
  );
}
