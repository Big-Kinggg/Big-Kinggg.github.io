import {project, publishableKey, request} from '../api.js?v=2';

const key = 'study:invite-owner-session';
const tokenPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const login = document.querySelector('#admin-login');
const button = login.querySelector('button');
const status = document.querySelector('#admin-status');

function setStatus(message = '', error = false) {
  status.textContent = message;
  status.hidden = !message;
  status.dataset.error = String(error);
}

function readSession() {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function clearSession() {
  try { sessionStorage.removeItem(key); } catch {}
}

function denied() {
  return Object.assign(new Error('此账号没有管理权限，或登录已过期。'), {denied:true});
}

async function openWorkspace(token) {
  if (typeof token !== 'string' || !tokenPattern.test(token)) throw denied();
  const response = await fetch(project + '/rest/v1/rpc/study_admin_view', {
    method:'POST', headers:{apikey:publishableKey,'Content-Type':'application/json'},
    body:JSON.stringify({p_token:token}), cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(20_000)
  });
  const data = await response.json().catch(() => ({}));
  if (data.error === 'access_denied' || response.status === 401 || response.status === 403) throw denied();
  if (!response.ok || typeof data.html !== 'string' || !/^<!doctype html>\s*<html\b/i.test(data.html)
    || !/<title>[^<]*研习册/.test(data.html)) throw new Error('管理工作台暂时无法加载，请稍后重试。');
  try { sessionStorage.setItem(key,token); }
  catch { throw new Error('请允许此浏览器保存当前登录会话，再重新登录。'); }
  document.open();
  document.write(data.html);
  document.close();
}

async function run(action) {
  if (button.disabled) return;
  button.disabled = true;
  setStatus('正在验证管理权限。');
  try { await action(); }
  catch (error) {
    if (error.denied) clearSession();
    setStatus(error instanceof TypeError || error.name === 'TimeoutError' ? '连接失败，请稍后重试。' : error.message,true);
  } finally {
    button.disabled = false;
  }
}

login.addEventListener('submit',event=>{
  event.preventDefault();
  const fields = new FormData(login);
  login.elements.password.value = '';
  void run(async()=>{
    const result = await request('auth',undefined,'admin_sign_in',{
      username:fields.get('username').trim(),password:fields.get('password')
    });
    await openWorkspace(result.token);
  });
});

const existingToken = readSession();
if (existingToken) void run(()=>openWorkspace(existingToken));
window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
