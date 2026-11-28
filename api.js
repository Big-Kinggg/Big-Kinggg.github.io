export const project = 'https://qjnqnchqqbuzjvlkytjl.supabase.co';
export const publishableKey = 'sb_publishable_aIMDQatzimHuYaBz9v9E0Q_0ILIq4k4';

function failure(code, message) {
  return Object.assign(new Error(message), {code, denied:code === 'access_denied'});
}

const messages = {
  access_denied: '这个邮箱暂时没有使用权限，或登录已过期。',
  invalid_login: '邮箱或密码不正确，请重新输入。',
  invalid_admin_login: '管理员用户名或密码不正确。',
  invalid_request: '请检查邮箱、验证码和密码。密码至少 8 个字符。',
  already_registered: '这个邮箱已注册，请直接登录或找回密码。',
  email_reserved: '该邮箱的注册正在验证，请稍后重试。',
  email_rate_limit: '发送太频繁，请稍后重试。',
  auth_rate_limit: '尝试太频繁，请稍后重试。',
  otp_invalid: '验证码不正确或已过期，请重新发送。',
  email_send_failed: '验证码暂时未能发送，请稍后再试。',
  password_update_failed: '密码暂时未能保存，请使用找回密码重新设置。',
  registration_required: '请先完成邮箱验证，再登录。'
};

export async function request(role, credential, action, details = {}) {
  const token = typeof credential === 'function' ? await credential() : credential;
  let response;
  try {
    response = await fetch(project + '/functions/v1/pharm-quiz', {
      method:'POST', headers:{apikey:publishableKey,'Content-Type':'application/json'},
      body:JSON.stringify({role,credential:token,action,...details}),
      cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(30_000)
    });
  } catch {
    throw failure('connection_failed','无法连接登录服务，请稍后再试。');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const code = data.error || (response.status === 401 || response.status === 403 ? 'access_denied' : 'unknown');
    throw failure(code,messages[code] || '暂时无法完成，请稍后重试。');
  }
  return data;
}

export async function protectedPage(file, credential, activate) {
  const token = await credential();
  const headers = {apikey:publishableKey,Authorization:'Bearer '+token};
  const rpc = activate ? 'study_site_activate' : 'study_site_access';
  const options = {cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20_000)};
  const access = await fetch(project + '/rest/v1/rpc/' + rpc, {
    ...options, method:'POST', body:'{}', headers:{...headers,'Content-Type':'application/json'}
  });
  const result = await access.json().catch(() => ({}));
  if (result.error === 'access_denied' || access.status === 401 || access.status === 403) {
    throw failure('access_denied',messages.access_denied);
  }
  if (!access.ok || result.ok !== true) throw failure('unavailable','暂时无法验证使用权限，请稍后重试。');
  const response = await fetch(project + '/storage/v1/object/authenticated/study-site/' + file, {...options,headers});
  if (!response.ok) throw failure('unavailable','暂时无法加载研习册，请稍后重试。');
  const html = await response.text();
  if (!/^<!doctype html>\s*<html\b/i.test(html) || !/<title>[^<]*研习册/.test(html)) {
    throw failure('unavailable','研习册页面尚未就绪，请稍后重试。');
  }
  return html;
}
