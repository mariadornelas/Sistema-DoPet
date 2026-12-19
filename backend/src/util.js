/** Utilitários comuns às rotas. */
const db = require('./db');

/** Envolve handler async/sync repassando erros ao Express. */
const h = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) { next(e); }
};

/** Normaliza data/hora vinda de <input type="datetime-local"> para "AAAA-MM-DD HH:MM:SS". */
function dt(v) {
  if (!v) return v;
  let s = String(v).replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) s += ':00';
  return s;
}

const agora = () => db.get("SELECT datetime('now','localtime') d").d;
const hoje = () => db.get("SELECT date('now','localtime') d").d;

/** Seleciona apenas as chaves permitidas. */
function pick(obj, keys) {
  const o = {};
  keys.forEach((k) => { if (obj && obj[k] !== undefined) o[k] = obj[k]; });
  return o;
}

/** Gera número sequencial anual: PREFIXO-AAAA-000001 */
function proximoNumero(tabela, prefixo) {
  const ano = new Date().getFullYear();
  const like = `${prefixo}-${ano}-%`;
  const ult = db.get(`SELECT numero FROM ${tabela} WHERE numero LIKE ? ORDER BY id DESC LIMIT 1`, like);
  const seq = ult ? parseInt(ult.numero.split('-').pop(), 10) + 1 : 1;
  return `${prefixo}-${ano}-${String(seq).padStart(6, '0')}`;
}

/** Converte linhas em CSV (separador ;, compatível com planilhas em pt-BR). */
function toCSV(rows, colunas) {
  const cols = colunas || (rows[0] ? Object.keys(rows[0]).map((k) => [k, k]) : []);
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = cols.map(([, label]) => esc(label)).join(';');
  const body = rows.map((r) => cols.map(([k]) => esc(r[k])).join(';')).join('\n');
  return '\ufeff' + head + '\n' + body;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

module.exports = { h, dt, agora, hoje, pick, proximoNumero, toCSV, round2 };
