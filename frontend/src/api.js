/** Cliente HTTP da API. A sessão usa cookie httpOnly. */
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.erro || 'Erro de comunicação.');
    this.status = status;
    this.data = data || {};
  }
}

let onUnauthorized = () => {};
export const setOnUnauthorized = (fn) => (onUnauthorized = fn);

async function request(method, url, body, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch('/api' + url, { method, headers, body: payload, credentials: 'same-origin' });
  } catch (e) {
    throw new ApiError(0, { erro: 'Sem conexão com o servidor.', offline: true });
  }
  if (opts.raw) return res;
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/login') && url !== '/auth/me') onUnauthorized(data?.erro);
    throw new ApiError(res.status, typeof data === 'object' ? data : { erro: data });
  }
  return data;
}

export const api = {
  get: (u, o) => request('GET', u, undefined, o),
  post: (u, b, o) => request('POST', u, b, o),
  put: (u, b, o) => request('PUT', u, b, o),
};

/** Monta query string ignorando vazios. */
export function qs(obj) {
  const p = new URLSearchParams();
  Object.entries(obj || {}).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined && v !== false) p.set(k, v); });
  const s = p.toString();
  return s ? '?' + s : '';
}

/** Baixa arquivo (CSV etc.) de rota autenticada. */
export async function baixar(url, nome) {
  const res = await request('GET', url, undefined, { raw: true });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiError(res.status, d);
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
