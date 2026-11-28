import {request} from './api.js?v=1';

const key = 'hamster:student-session:v1';

function parse(value) {
  try {
    const session = JSON.parse(value);
    if (typeof session?.accessToken === 'string' && typeof session?.refreshToken === 'string'
        && Number.isFinite(session.expiresAt)) return session;
  } catch {}
}

function read(storage) {
  try { return parse(window[storage].getItem(key)); } catch {}
}

function write(storage, value) {
  try {
    if (value) {
      window[storage].setItem(key,JSON.stringify(value));
      return true;
    }
    window[storage].removeItem(key);
  } catch {}
  return false;
}

function fromApi(value,loginId) {
  return {accessToken:value.accessToken,refreshToken:value.refreshToken,
    expiresAt:Date.now()+value.expiresIn*1000,loginId};
}

function credentialFor(session, storage, persisted = false) {
  let refreshing;
  const currentForLogin = () => {
    const candidate = read(storage);
    return candidate?.loginId === session.loginId ? candidate : undefined;
  };
  const changed = () => Object.assign(new Error('此设备上的账号已切换，请重新打开题库。'),
    {code:'session_changed'});

  const credential = async () => {
    if (refreshing) return refreshing;
    const refresh = async () => {
      const saved = currentForLogin();
      if (persisted && !saved) throw changed();
      const current = saved || session;
      if (Date.now() < current.expiresAt-60_000) return current.accessToken;
      try {
        const next = await request('auth',undefined,'refresh',{refreshToken:current.refreshToken});
        const stored = currentForLogin();
        if (persisted && !stored) throw changed();
        if (stored && stored.refreshToken !== current.refreshToken) return stored.accessToken;
        session = fromApi(next,session.loginId);
        if (stored) write(storage,session);
        return session.accessToken;
      } catch (error) {
        if (error.denied && currentForLogin()?.refreshToken === current.refreshToken) write(storage);
        throw error;
      }
    };
    refreshing = (navigator.locks
      ? navigator.locks.request('hamster-student-refresh',refresh)
      : refresh()).finally(() => { refreshing = undefined; });
    return refreshing;
  };
  return {credential, persist() { persisted = write(storage,session); }};
}

export function createStudentSession(result, remember) {
  const storage = remember ? 'localStorage' : 'sessionStorage';
  const login = credentialFor(fromApi(result,crypto.randomUUID()),storage);
  return {
    credential:login.credential,
    save() {
      write(remember ? 'sessionStorage' : 'localStorage');
      login.persist();
    }
  };
}

export function restoreStudentSession() {
  for (const storage of ['sessionStorage','localStorage']) {
    let session = read(storage);
    if (!session) continue;
    if (!session.loginId) {
      session = {...session,loginId:crypto.randomUUID()};
      write(storage,session);
    }
    return credentialFor(session,storage,true).credential;
  }
}

export function clearStudentSession() {
  write('sessionStorage');
  write('localStorage');
}

export function watchStudentSignOut(onSignOut) {
  window.addEventListener('storage',event => {
    if (event.key === key && event.oldValue && !read('sessionStorage')
        && parse(event.oldValue)?.loginId !== parse(event.newValue)?.loginId) onSignOut();
  });
}
