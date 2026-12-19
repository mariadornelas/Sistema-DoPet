const db = require('../db');

/**
 * Registra evento na trilha de auditoria (imutável).
 * @param {object} req  request (para usuário e IP) — pode ser null
 * @param {object} e    { acao, modulo, entidade, entidade_id, campos, justificativa, detalhes, usuario }
 */
function auditar(req, e) {
  const u = e.usuario || req?.user;
  const campos = e.campos && Object.keys(e.campos).length ? JSON.stringify(e.campos) : null;
  db.insert('auditoria', {
    usuario_id: u?.id ?? null,
    usuario_nome: u?.nome ?? null,
    acao: e.acao,
    modulo: e.modulo,
    entidade: e.entidade ?? null,
    entidade_id: e.entidade_id != null ? String(e.entidade_id) : null,
    campos,
    justificativa: e.justificativa ?? null,
    detalhes: e.detalhes ? (typeof e.detalhes === 'string' ? e.detalhes : JSON.stringify(e.detalhes)) : null,
    ip: req ? req.ip : null,
  });
}

module.exports = { auditar };
