const db = require('../db');
const { CONFIG_PADRAO } = require('../constants');

function getConfig(chave) {
  const row = db.get('SELECT valor FROM configuracoes WHERE chave = ?', chave);
  const padrao = CONFIG_PADRAO[chave];
  let valor = {};
  if (row?.valor) {
    try { valor = JSON.parse(row.valor); } catch { valor = {}; }
  }
  if (padrao && typeof padrao === 'object' && !Array.isArray(padrao)) return { ...padrao, ...valor };
  return row ? valor : padrao;
}

function getAllConfig() {
  const out = {};
  Object.keys(CONFIG_PADRAO).forEach((k) => (out[k] = getConfig(k)));
  return out;
}

function setConfig(chave, valor, usuarioId) {
  db.run(
    `INSERT INTO configuracoes (chave, valor, atualizado_em, atualizado_por)
     VALUES (?, ?, datetime('now','localtime'), ?)
     ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por`,
    chave, JSON.stringify(valor), usuarioId
  );
}

module.exports = { getConfig, getAllConfig, setConfig };
