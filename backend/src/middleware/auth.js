const db = require('../db');
const { getConfig } = require('../services/config');
const { auditar } = require('../services/audit');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

const COOKIE = 'dopet_sessao';

/** Carrega as permissões somadas de todos os perfis ativos do usuário. */
function carregarPermissoes(usuarioId) {
  const perfis = db.all(
    `SELECT p.* FROM perfis p JOIN usuario_perfis up ON up.perfil_id = p.id
     WHERE up.usuario_id = ? AND p.ativo = 1`, usuarioId
  );
  const perms = {};
  if (perfis.length) {
    const rows = db.all(
      `SELECT DISTINCT modulo, acao FROM perfil_permissoes WHERE perfil_id IN (${perfis.map(() => '?').join(',')})`,
      ...perfis.map((p) => p.id)
    );
    rows.forEach((r) => { (perms[r.modulo] ||= []).push(r.acao); });
  }
  const ordemEscopo = { proprios: 0, unidade: 1, todos: 2 };
  let escopo = 'proprios';
  perfis.forEach((p) => { if (ordemEscopo[p.escopo_prontuario] > ordemEscopo[escopo]) escopo = p.escopo_prontuario; });
  const limites = perfis.map((p) => p.limite_desconto_percentual).filter((v) => v !== null && v !== undefined);
  const limiteDesconto = limites.length ? Math.max(...limites) : null;
  return { perfis: perfis.map((p) => ({ id: p.id, nome: p.nome })), perms, escopo, limiteDesconto };
}

function pode(user, modulo, acao) {
  return !!user?.perms?.[modulo]?.includes(acao);
}

/** Middleware: exige sessão válida. */
function autenticar(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next(new HttpError(401, 'Sessão não iniciada.'));
  const sessao = db.get('SELECT * FROM sessoes WHERE token = ? AND encerrada_em IS NULL', token);
  if (!sessao) return next(new HttpError(401, 'Sessão encerrada. Entre novamente.'));

  const seg = getConfig('seguranca');
  const inativoMs = Date.now() - new Date(sessao.ultimo_uso.replace(' ', 'T')).getTime();
  if (inativoMs > seg.sessao_inatividade_min * 60000) {
    db.run(`UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'inatividade' WHERE token = ?`, token);
    const u = db.get('SELECT id, nome FROM usuarios WHERE id = ?', sessao.usuario_id);
    auditar(req, { acao: 'logout', modulo: 'acesso', detalhes: 'Sessão encerrada por inatividade', usuario: u });
    return next(new HttpError(401, 'Sessão encerrada por inatividade.'));
  }

  const usuario = db.get('SELECT * FROM usuarios WHERE id = ?', sessao.usuario_id);
  if (!usuario || !usuario.ativo) {
    db.run(`UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'usuario_inativo' WHERE token = ?`, token);
    return next(new HttpError(401, 'Usuário inativo.'));
  }

  // "ping" de atividade não renova o tempo de inatividade quando vem do timer automático
  if (!req.headers['x-sem-atividade']) {
    db.run(`UPDATE sessoes SET ultimo_uso = datetime('now','localtime') WHERE token = ?`, token);
  }

  const p = carregarPermissoes(usuario.id);
  req.sessao = sessao;
  req.user = {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    registro_profissional: usuario.registro_profissional,
    unidade_id: usuario.unidade_id,
    deve_trocar_senha: !!usuario.deve_trocar_senha,
    ...p,
  };

  // Troca de senha obrigatória: só permite rotas de conta
  if (req.user.deve_trocar_senha && !req.originalUrl.startsWith('/api/auth')) {
    return next(new HttpError(403, 'É necessário trocar a senha antes de continuar.', { trocar_senha: true }));
  }
  next();
}

/** Middleware: exige permissão (módulo x ação). Registra tentativas negadas. */
function exigir(modulo, acao) {
  return (req, res, next) => {
    if (pode(req.user, modulo, acao)) return next();
    auditar(req, { acao: 'acesso_negado', modulo, detalhes: `${req.method} ${req.originalUrl} (requer ${modulo}:${acao})` });
    next(new HttpError(403, 'Seu perfil não tem permissão para esta ação.'));
  };
}

function negar(req, modulo, motivo) {
  auditar(req, { acao: 'acesso_negado', modulo, detalhes: `${req.method} ${req.originalUrl} — ${motivo}` });
  return new HttpError(403, motivo);
}

/** Retorna cláusula SQL de escopo de acesso aos prontuários (item 4.5). */
function escopoAtendimentos(user, alias = 'a') {
  if (user.escopo === 'todos') return { sql: '1=1', params: [] };
  const temp = db.all(
    `SELECT profissional_alvo_id FROM acessos_temporarios
     WHERE usuario_id = ? AND revogado_em IS NULL
       AND datetime('now','localtime') BETWEEN inicio AND fim`, user.id
  );
  if (temp.some((t) => t.profissional_alvo_id === null)) return { sql: '1=1', params: [] };
  const alvos = temp.map((t) => t.profissional_alvo_id);
  const conds = [`${alias}.veterinario_id = ?`];
  const params = [user.id];
  if (user.escopo === 'unidade' && user.unidade_id) { conds.push(`${alias}.unidade_id = ?`); params.push(user.unidade_id); }
  if (alvos.length) { conds.push(`${alias}.veterinario_id IN (${alvos.map(() => '?').join(',')})`); params.push(...alvos); }
  return { sql: `(${conds.join(' OR ')})`, params };
}

function podeVerAtendimento(user, atend) {
  const { sql, params } = escopoAtendimentos(user, 'a');
  return !!db.get(`SELECT 1 FROM atendimentos a WHERE a.id = ? AND ${sql}`, atend.id, ...params);
}

module.exports = { HttpError, COOKIE, autenticar, exigir, pode, negar, carregarPermissoes, escopoAtendimentos, podeVerAtendimento };
