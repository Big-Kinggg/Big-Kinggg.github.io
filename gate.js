import {protectedPage, request} from './api.js?v=1';
import {clearStudentSession, createStudentSession, restoreStudentSession} from './session.js?v=1';

const views = {
  login:{title:'登录',description:'请使用已获邀请的邮箱。'},
  register:{title:'注册',description:'只有已获邀请的邮箱可以注册。'},
  recovery:{title:'找回密码',description:'请输入注册时使用的邮箱。'},
  verify:{title:'验证邮箱',description:'请输入收到的验证码并设置密码。'}
};
const forms = {
  login:document.querySelector('#gate-login'),
  start:document.querySelector('#gate-start'),
  verify:document.querySelector('#gate-verify')
};
const status = document.querySelector('#gate-status');
const gateButtons = [...document.querySelectorAll('button')];
const file = /\/pharm-quiz\//.test(location.pathname) ? 'player.html' : 'home.html';
let view = 'login';
let pending;
let busy = false;

function message(text = '', error = false) {
  status.textContent = text;
  status.hidden = !text;
  status.dataset.error = String(error);
}

function show(next, focus = true) {
  view = next;
  const active = next === 'login' || next === 'verify' ? next : 'start';
  for (const [name, form] of Object.entries(forms)) form.hidden = name !== active;
  document.querySelector('#gate-title').textContent = views[next].title;
  document.querySelector('#gate-description').textContent = views[next].description;
  document.querySelectorAll('[data-view]').forEach(button => {
    button.hidden = next === 'login' ? button.dataset.view === 'login' : button.dataset.view !== 'login';
  });
  message();
  if (focus) forms[active].querySelector('input').focus();
}

function busyState(value) {
  busy = value;
  gateButtons.forEach(button => {button.disabled = value;});
}

function describe(error) {
  return error instanceof TypeError || error?.name === 'TimeoutError'
    ? '连接失败，请稍后重试。' : error.message;
}

async function run(action) {
  if (busy) return;
  busyState(true);
  message();
  try {
    await action();
  } catch (error) {
    message(describe(error), true);
  } finally {
    busyState(false);
  }
}

function openStudy(html) {
  document.open();
  document.write(html);
  document.close();
}

async function enter(result, remember) {
  const session = createStudentSession(result,remember);
  const html = await protectedPage(file,session.credential,true);
  session.save();
  openStudy(html);
}

function bind(form, action) {
  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(form);
    void run(() => action(fields));
  });
}

function send(details) {
  const fields = details.recovery ? {email:details.email} : {email:details.email,legacy:false,nickname:''};
  return request('auth',undefined,details.recovery?'start_recovery':'start_signup',fields);
}

document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
  if (busy) return;
  if (button.dataset.view === 'login') {
    if (pending) forms.login.elements.email.value = pending.email;
    forms.verify.reset();
    pending = undefined;
  } else {
    forms.start.elements.email.value = forms.login.elements.email.value;
  }
  show(button.dataset.view);
}));

bind(forms.login, async fields => {
  const result = await request('auth',undefined,'sign_in',{email:fields.get('email'),password:fields.get('password')});
  forms.login.elements.password.value = '';
  await enter(result,fields.has('remember'));
});

bind(forms.start, async fields => {
  const details = {email:fields.get('email').trim(),recovery:view === 'recovery'};
  await send(details);
  pending = details;
  document.querySelector('#verify-button').textContent = details.recovery?'验证并重置密码':'验证并完成注册';
  show('verify');
});

bind(forms.verify, async fields => {
  if (!pending) return;
  const result = await request('auth',undefined,pending.recovery?'verify_recovery':'verify_signup',{
    email:pending.email,code:fields.get('code'),password:fields.get('password')
  });
  forms.verify.reset();
  await enter(result,false);
});

document.querySelector('#resend-code').addEventListener('click',()=>{
  if (!pending) return;
  void run(async()=>{
    await send(pending);
    message('已请求重新发送验证码。');
  });
});

async function restore() {
  const credential = restoreStudentSession();
  if (!credential) return;
  busyState(true);
  message('正在验证登录状态。');
  try {
    openStudy(await protectedPage(file,credential,false));
  } catch (error) {
    if (error.denied || error.code === 'session_changed') clearStudentSession();
    message(describe(error),true);
  } finally {
    busyState(false);
  }
}

window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
void restore();
