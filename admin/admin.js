const project = 'https://qjnqnchqqbuzjvlkytjl.supabase.co';
const publishableKey = 'sb_publishable_aIMDQatzimHuYaBz9v9E0Q_0ILIq4k4';
const sessionKey = 'study:invite-owner-session';
const pageSize = 25;
const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const byId = id => document.getElementById(id);
const signIn = byId('sign-in');
const signOut = byId('sign-out');
const status = byId('status');
const consolePanel = byId('console');
const formAdd = byId('add-invite');
const search = byId('search');
const emails = byId('emails');
const empty = byId('empty');
const pagination = byId('pagination');
const previous = byId('previous');
const next = byId('next');
const refresh = byId('refresh');
const formatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai'
});
const pendingControls = new WeakSet();

let token;
let query = '';
let page = 0;
let listRevision = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showStatus(text = '', error = false) {
  status.textContent = text;
  status.dataset.error = String(error);
  status.hidden = !text;
}

async function post(path, body) {
  let response;
  let data;
  try {
    response = await fetch(project + path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', apikey: publishableKey},
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(15_000)
    });
    data = await response.json();
  } catch {
    throw new Error('暂时无法连接，请稍后重试。');
  }
  if (!response.ok || data?.error) {
    const detail = {
      invalid_admin_login: '用户名或密码不正确。',
      auth_rate_limit: '尝试次数过多，请稍后重试。',
      access_denied: '请使用最高权限的管理员账号登录。',
      invalid_request: '请检查填写的邮箱地址。',
      conflicting_change: '该记录已更新，请刷新名单后重试。',
      not_found: '找不到这条邀请，请刷新名单。'
    };
    const error = new Error(detail[data?.error] || '暂时无法完成操作，请稍后重试。');
    error.code = data?.error;
    throw error;
  }
  return data;
}

function invite(session, action, body = {}) {
  return post('/rest/v1/rpc/hamster_invites', {p_token: session, p_action: action, p_body: body});
}

function revokeSession(session) {
  return post('/rest/v1/rpc/hamster_admin', {p_token: session, p_action: 'sign_out', p_body: {}});
}

function storeSession(value) {
  try {
    if (value) sessionStorage.setItem(sessionKey, value);
    else sessionStorage.removeItem(sessionKey);
  } catch {}
}

function clearSession() {
  token = undefined;
  query = '';
  page = 0;
  listRevision++;
  storeSession();
  emails.replaceChildren();
  emails.removeAttribute('aria-busy');
  formAdd.reset();
  search.reset();
  consolePanel.hidden = signOut.hidden = true;
  byId('sign-in-panel').hidden = false;
  signIn.elements.username.focus();
}

async function busy(button, operation) {
  if (button.disabled || pendingControls.has(button)) return;
  const session = token;
  pendingControls.add(button);
  button.setAttribute('aria-disabled', 'true');
  showStatus();
  try {
    await operation();
  } catch (error) {
    if (session !== token) return;
    if (error.code === 'access_denied') clearSession();
    showStatus(error.message, true);
  } finally {
    pendingControls.delete(button);
    button.removeAttribute('aria-disabled');
  }
}

function onSubmit(form, run) {
  form.addEventListener('submit', event => {
    event.preventDefault();
    void busy(event.submitter || form.querySelector('button[type="submit"]'), run);
  });
}

async function getRows(session, term, pageNumber) {
  const rows = await invite(session, 'list', {query: term, page: pageNumber});
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row.email !== 'string'
    || typeof row.active !== 'boolean' || row.version == null)) {
    throw new Error('暂时无法读取邀请名单，请稍后重试。');
  }
  return rows;
}

function render(rows) {
  empty.hidden = rows.length !== 0;
  empty.textContent = query ? '没有找到匹配的邮箱。' : '还没有邮箱邀请。';
  emails.replaceChildren(...rows.slice(0, pageSize).map(row => {
    const record = element('li', null, 'email-row');
    const description = element('div');
    const meta = element('p', null, 'email-meta');
    const state = element('span', row.active ? '已生效' : '已撤销', 'state');
    state.dataset.active = String(row.active);
    meta.append(state);
    const timestamp = new Date(row.updatedAt || row.createdAt || NaN);
    if (Number.isFinite(timestamp.getTime())) meta.append(element('span', '更新于 ' + formatter.format(timestamp)));
    description.append(element('strong', row.email, 'email-address'), meta);

    const toggle = element('button', row.active ? '撤销邀请' : '恢复邀请', row.active ? 'danger' : '');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', toggle.textContent + ' ' + row.email);
    toggle.addEventListener('click', () => {
      void busy(toggle, async () => {
        const verb = row.active ? '撤销' : '恢复';
        const effect = row.active ? '该邮箱将失去研习册的访问权限。' : '该邮箱将可以访问研习册。';
        if (!confirm('确认' + verb + ' ' + row.email + ' 的邀请？' + effect)) return;
        const session = token;
        await invite(session, 'set_active', {email: row.email, active: !row.active, version: row.version});
        await refreshAfterWrite(session, page, '邀请已' + verb + '。');
      });
    });
    record.append(description, toggle);
    return record;
  }));
  const hasNext = rows.length > pageSize;
  pagination.hidden = page === 0 && !hasNext;
  previous.disabled = page === 0;
  next.disabled = !hasNext;
  byId('page').textContent = '第 ' + (page + 1) + ' 页';
}

async function loadPage(pageNumber) {
  const session = token;
  const current = ++listRevision;
  const term = query;
  emails.setAttribute('aria-busy', 'true');
  try {
    const rows = await getRows(session, term, pageNumber);
    if (token !== session || listRevision !== current) return;
    if (!rows.length && pageNumber) return loadPage(pageNumber - 1);
    page = pageNumber;
    render(rows);
  } catch (error) {
    if (token === session && listRevision === current) throw error;
  } finally {
    if (listRevision === current) emails.removeAttribute('aria-busy');
  }
}

async function refreshAfterWrite(session, pageNumber, success) {
  if (session !== token) return;
  try {
    await loadPage(pageNumber);
    if (session === token) showStatus(success);
  } catch (error) {
    if (error.code === 'access_denied') throw error;
    if (session === token) showStatus(success + '名单刷新失败，请点击刷新。', true);
  }
}

async function enter(candidate) {
  if (typeof candidate !== 'string' || !tokenPattern.test(candidate)) {
    throw new Error('暂时无法登录，请稍后重试。');
  }
  const rows = await getRows(candidate, '', 0);
  token = candidate;
  storeSession(candidate);
  byId('sign-in-panel').hidden = true;
  signOut.hidden = consolePanel.hidden = false;
  render(rows);
  formAdd.elements.email.focus();
}

onSubmit(signIn, async () => {
  const {username, password} = signIn.elements;
  const body = {role: 'auth', action: 'admin_sign_in', username: username.value.trim(), password: password.value};
  password.value = '';
  const result = await post('/functions/v1/pharm-quiz', body);
  try {
    await enter(result?.token);
  } catch (error) {
    if (error.code === 'access_denied') void revokeSession(result.token).catch(() => {});
    throw error;
  }
});

onSubmit(formAdd, async () => {
  const input = formAdd.elements.email;
  const email = input.value.trim().toLowerCase();
  if (!email) throw new Error('请输入邮箱地址。');
  const session = token;
  const result = await invite(session, 'add', {email});
  if (session !== token) return;
  if (input.value.trim().toLowerCase() === email) formAdd.reset();
  const notice = result.active ? '该邮箱已获访问权限。' : '该邮箱的邀请已撤销，可搜索该邮箱后恢复邀请。';
  await refreshAfterWrite(session, 0, notice);
});

onSubmit(search, async () => {
  query = search.elements.query.value.trim().toLowerCase();
  await loadPage(0);
});
for (const [button, target] of [[refresh, () => page], [previous, () => page - 1], [next, () => page + 1]]) {
  button.addEventListener('click', () => { void busy(button, () => loadPage(target())); });
}

signOut.addEventListener('click', async () => {
  const session = token;
  clearSession();
  showStatus('已退出登录。');
  try {
    await revokeSession(session);
  } catch {
    if (!token) showStatus('已退出本页，服务器暂未确认会话撤销。', true);
  }
});

let saved;
try { saved = sessionStorage.getItem(sessionKey); } catch {}
if (saved) {
  void busy(signIn.querySelector('button'), async () => {
    try { await enter(saved); }
    catch (error) {
      storeSession();
      throw error;
    }
  });
}
