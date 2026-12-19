/** Gestão de usuários, perfis, matriz de permissões, acessos temporários e auditoria (item 4). */
const router = require('express').Router();
const db = require('../db');
const { h, pick, dt, toCSV } = require('../util');
const { auditar } = require('../services/audit');
const S = require('../services/security');
const { MODULOS, ACOES } = require('../constants');
const { HttpError, exigir, pode } = require('../middleware/auth');

/* ======================= USUÁRIOS ======================= */
const camposUsuario = ['nome', 'email', 'login', 'telefone', 'registro_profissional', 'unidade_id'];

function perfisDoUsuario(id) {
  return db.all('SELECT p.id, p.nome FROM perfis p JOIN usuario_perfis up ON up.perfil_id = p.id WHERE up.usuario_id = ?', id);
}

// Lista resumida (para selects de profissional) — qualquer usuário autenticado
router.get('/profissionais', h((req, res) => {
  res.json(db.all(`SELECT id, nome, registro_profissional, ativo FROM usuarios ORDER BY ativo DESC, nome`));
}));

router.get('/usuarios', exigir('usuarios', 'visualizar'), h((req, res) => {
  const rows = db.all(`SELECT u.id, u.nome, u.email, u.login, u.telefone, u.registro_profissional, u.ativo, u.criado_em,
      u.bloqueado_ate, u.mfa_tipo, u.unidade_id, un.nome unidade
    FROM usuarios u LEFT JOIN unidades un ON un.id = u.unidade_id ORDER BY u.ativo DESC, u.nome`);
  rows.forEach((r) => (r.perfis = perfisDoUsuario(r.id)));
  res.json(rows);
}));

router.get('/usuarios/:id', exigir('usuarios', 'visualizar'), h((req, res) => {
  const u = db.get(`SELECT id, nome, email, login, telefone, registro_profissional, unidade_id, ativo, criado_em,
    bloqueado_ate, tentativas_falhas, mfa_tipo, inativado_em FROM usuarios WHERE id = ?`, req.params.id);
  if (!u) throw new HttpError(404, 'Usuário não encontrado.');
  u.perfis = perfisDoUsuario(u.id);
  u.historico = db.all(`SELECT * FROM auditoria WHERE (entidade = 'usuarios' AND entidade_id = ?) OR (usuario_id = ? AND modulo = 'acesso')
    ORDER BY id DESC LIMIT 100`, String(u.id), u.id);
  u.sessoes = db.all('SELECT criado_em, ultimo_uso, ip, user_agent, encerrada_em, motivo_encerramento FROM sessoes WHERE usuario_id = ? ORDER BY criado_em DESC LIMIT 20', u.id);
  res.json(u);
}));

router.post('/usuarios', exigir('usuarios', 'criar'), h((req, res) => {
  const b = req.body || {};
  if (!b.nome || !b.email) throw new HttpError(400, 'Nome e e-mail são obrigatórios.');
  if (!b.senha) throw new HttpError(400, 'Informe uma senha provisória.');
  const erros = S.validarPolitica(b.senha);
  if (erros.length) throw new HttpError(400, 'A senha deve ter: ' + erros.join(', ') + '.');
  if (db.get('SELECT 1 FROM usuarios WHERE email = ? OR (login IS NOT NULL AND login = ?)', b.email, b.login || '')) {
    throw new HttpError(400, 'Já existe usuário com este e-mail ou login.');
  }
  const id = db.transaction(() => {
    const id = db.insert('usuarios', { ...pick(b, camposUsuario), senha_hash: 'x', criado_por: req.user.id });
    S.definirSenha(id, b.senha, true);
    (b.perfis || []).forEach((pid) => db.insert('usuario_perfis', { usuario_id: id, perfil_id: pid }));
    return id;
  })();
  auditar(req, { acao: 'criar', modulo: 'usuarios', entidade: 'usuarios', entidade_id: id,
    campos: { ...pick(b, camposUsuario), perfis: b.perfis } });
  res.json({ id });
}));

router.put('/usuarios/:id', exigir('usuarios', 'editar'), h((req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const diff = db.update('usuarios', id, pick(b, camposUsuario));
  if (diff === null) throw new HttpError(404, 'Usuário não encontrado.');
  if (Array.isArray(b.perfis)) {
    const antes = perfisDoUsuario(id).map((p) => p.id).sort();
    const depois = [...new Set(b.perfis.map(Number))].sort();
    if (JSON.stringify(antes) !== JSON.stringify(depois)) {
      if (id === req.user.id && !depois.length) throw new HttpError(400, 'Você não pode remover todos os seus próprios perfis.');
      db.transaction(() => {
        db.run('DELETE FROM usuario_perfis WHERE usuario_id = ?', id);
        depois.forEach((pid) => db.insert('usuario_perfis', { usuario_id: id, perfil_id: pid }));
      })();
      diff.perfis = { de: antes, para: depois };
      auditar(req, { acao: 'permissao', modulo: 'usuarios', entidade: 'usuarios', entidade_id: id, campos: { perfis: diff.perfis }, detalhes: 'Alteração de perfis do usuário' });
    }
  }
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'usuarios', entidade: 'usuarios', entidade_id: id, campos: diff });
  res.json({ ok: true });
}));

router.post('/usuarios/:id/redefinir-senha', exigir('usuarios', 'editar'), h((req, res) => {
  const id = Number(req.params.id);
  const erros = S.validarPolitica(req.body?.senha, id);
  if (erros.length) throw new HttpError(400, 'A senha deve ter: ' + erros.join(', ') + '.');
  S.definirSenha(id, req.body.senha, true);
  db.run("UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'senha_redefinida' WHERE usuario_id = ? AND encerrada_em IS NULL", id);
  auditar(req, { acao: 'editar', modulo: 'usuarios', entidade: 'usuarios', entidade_id: id, detalhes: 'Senha redefinida por administrador (troca obrigatória no próximo acesso)' });
  res.json({ ok: true });
}));

router.post('/usuarios/:id/desbloquear', exigir('usuarios', 'editar'), h((req, res) => {
  db.run('UPDATE usuarios SET tentativas_falhas = 0, bloqueado_ate = NULL WHERE id = ?', req.params.id);
  auditar(req, { acao: 'editar', modulo: 'usuarios', entidade: 'usuarios', entidade_id: req.params.id, detalhes: 'Liberação de bloqueio de login' });
  res.json({ ok: true });
}));

router.post('/usuarios/:id/mfa-reset', exigir('usuarios', 'editar'), h((req, res) => {
  db.run('UPDATE usuarios SET mfa_tipo = NULL, mfa_secret = NULL WHERE id = ?', req.params.id);
  auditar(req, { acao: 'editar', modulo: 'usuarios', entidade: 'usuarios', entidade_id: req.params.id, detalhes: '2º fator removido por administrador' });
  res.json({ ok: true });
}));

router.post('/usuarios/:id/situacao', exigir('usuarios', 'excluir'), h((req, res) => {
  const id = Number(req.params.id);
  const ativo = !!req.body?.ativo;
  if (id === req.user.id && !ativo) throw new HttpError(400, 'Você não pode inativar o próprio usuário.');
  if (ativo) db.run('UPDATE usuarios SET ativo = 1, inativado_em = NULL, inativado_por = NULL WHERE id = ?', id);
  else {
    db.run("UPDATE usuarios SET ativo = 0, inativado_em = datetime('now','localtime'), inativado_por = ? WHERE id = ?", req.user.id, id);
    db.run("UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'usuario_inativado' WHERE usuario_id = ? AND encerrada_em IS NULL", id);
  }
  auditar(req, { acao: ativo ? 'editar' : 'excluir', modulo: 'usuarios', entidade: 'usuarios', entidade_id: id,
    detalhes: ativo ? 'Usuário reativado' : 'Usuário inativado (histórico preservado)', justificativa: req.body?.motivo });
  res.json({ ok: true });
}));

/* ======================= PERFIS E MATRIZ ======================= */
router.get('/permissoes/catalogo', (req, res) => res.json({ modulos: MODULOS, acoes: ACOES }));

router.get('/perfis', h((req, res) => {
  if (!pode(req.user, 'usuarios', 'visualizar')) {
    return res.json(db.all('SELECT id, nome FROM perfis WHERE ativo = 1 ORDER BY nome'));
  }
  const perfis = db.all(`SELECT p.*, (SELECT COUNT(*) FROM usuario_perfis up WHERE up.perfil_id = p.id) usuarios FROM perfis p ORDER BY p.ativo DESC, p.nome`);
  perfis.forEach((p) => {
    p.permissoes = {};
    db.all('SELECT modulo, acao FROM perfil_permissoes WHERE perfil_id = ?', p.id).forEach((r) => (p.permissoes[r.modulo] ||= []).push(r.acao));
  });
  res.json(perfis);
}));

function salvarMatriz(perfilId, permissoes) {
  const antes = {};
  db.all('SELECT modulo, acao FROM perfil_permissoes WHERE perfil_id = ?', perfilId).forEach((r) => (antes[r.modulo] ||= []).push(r.acao));
  db.run('DELETE FROM perfil_permissoes WHERE perfil_id = ?', perfilId);
  const ins = db.prepare('INSERT INTO perfil_permissoes (perfil_id, modulo, acao) VALUES (?, ?, ?)');
  Object.entries(permissoes || {}).forEach(([m, acoes]) => {
    if (!MODULOS[m]) return;
    (acoes || []).forEach((a) => ACOES[a] && ins.run(perfilId, m, a));
  });
  return antes;
}

const camposPerfil = ['nome', 'descricao', 'escopo_prontuario', 'limite_desconto_percentual', 'ativo'];

router.post('/perfis', exigir('usuarios', 'criar'), h((req, res) => {
  const b = req.body || {};
  if (!b.nome) throw new HttpError(400, 'Informe o nome do perfil.');
  const id = db.transaction(() => {
    const id = db.insert('perfis', pick(b, camposPerfil));
    salvarMatriz(id, b.permissoes);
    return id;
  })();
  auditar(req, { acao: 'permissao', modulo: 'usuarios', entidade: 'perfis', entidade_id: id, campos: { ...pick(b, camposPerfil), permissoes: b.permissoes }, detalhes: 'Perfil criado' });
  res.json({ id });
}));

router.put('/perfis/:id', exigir('usuarios', 'editar'), h((req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const campos = db.transaction(() => {
    const diff = db.update('perfis', id, pick(b, camposPerfil));
    if (diff === null) throw new HttpError(404, 'Perfil não encontrado.');
    if (b.permissoes) {
      const antes = salvarMatriz(id, b.permissoes);
      if (JSON.stringify(antes) !== JSON.stringify(b.permissoes)) diff.permissoes = { de: antes, para: b.permissoes };
    }
    return diff;
  })();
  if (Object.keys(campos).length) auditar(req, { acao: 'permissao', modulo: 'usuarios', entidade: 'perfis', entidade_id: id, campos, detalhes: 'Perfil/permissões alterados' });
  res.json({ ok: true });
}));

/* ======================= ACESSOS TEMPORÁRIOS ======================= */
router.get('/acessos-temporarios', exigir('usuarios', 'visualizar'), h((req, res) => {
  res.json(db.all(`SELECT a.*, u.nome usuario, p.nome profissional_alvo, c.nome concedido_por_nome,
      CASE WHEN a.revogado_em IS NULL AND datetime('now','localtime') BETWEEN a.inicio AND a.fim THEN 1 ELSE 0 END vigente
    FROM acessos_temporarios a JOIN usuarios u ON u.id = a.usuario_id
    LEFT JOIN usuarios p ON p.id = a.profissional_alvo_id JOIN usuarios c ON c.id = a.concedido_por
    ORDER BY a.id DESC`));
}));

router.post('/acessos-temporarios', exigir('usuarios', 'editar'), h((req, res) => {
  const b = req.body || {};
  if (!b.usuario_id || !b.inicio || !b.fim || !b.motivo) throw new HttpError(400, 'Informe usuário, início, fim e motivo.');
  const id = db.insert('acessos_temporarios', {
    usuario_id: b.usuario_id, profissional_alvo_id: b.profissional_alvo_id || null,
    inicio: dt(b.inicio), fim: dt(b.fim), motivo: b.motivo, concedido_por: req.user.id,
  });
  auditar(req, { acao: 'permissao', modulo: 'usuarios', entidade: 'acessos_temporarios', entidade_id: id, campos: b, detalhes: 'Acesso temporário concedido' });
  res.json({ id });
}));

router.post('/acessos-temporarios/:id/revogar', exigir('usuarios', 'editar'), h((req, res) => {
  db.run("UPDATE acessos_temporarios SET revogado_em = datetime('now','localtime'), revogado_por = ? WHERE id = ?", req.user.id, req.params.id);
  auditar(req, { acao: 'permissao', modulo: 'usuarios', entidade: 'acessos_temporarios', entidade_id: req.params.id, detalhes: 'Acesso temporário revogado' });
  res.json({ ok: true });
}));

/* ======================= AUDITORIA (somente leitura) ======================= */
function filtrosAuditoria(q) {
  const w = ['1=1']; const p = [];
  if (q.usuario_id) { w.push('usuario_id = ?'); p.push(q.usuario_id); }
  if (q.modulo) { w.push('modulo = ?'); p.push(q.modulo); }
  if (q.acao) { w.push('acao = ?'); p.push(q.acao); }
  if (q.de) { w.push('date(data_hora) >= ?'); p.push(q.de); }
  if (q.ate) { w.push('date(data_hora) <= ?'); p.push(q.ate); }
  if (q.entidade) { w.push('entidade = ?'); p.push(q.entidade); }
  if (q.entidade_id) { w.push('entidade_id = ?'); p.push(String(q.entidade_id)); }
  if (q.texto) { w.push('(detalhes LIKE ? OR campos LIKE ? OR justificativa LIKE ?)'); p.push(`%${q.texto}%`, `%${q.texto}%`, `%${q.texto}%`); }
  return { where: w.join(' AND '), params: p };
}

router.get('/auditoria', exigir('auditoria', 'visualizar'), h((req, res) => {
  const { where, params } = filtrosAuditoria(req.query);
  const limite = Math.min(Number(req.query.limite) || 200, 2000);
  const offset = Number(req.query.offset) || 0;
  const total = db.get(`SELECT COUNT(*) n FROM auditoria WHERE ${where}`, ...params).n;
  const rows = db.all(`SELECT * FROM auditoria WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, limite, offset);
  res.json({ total, rows, acoes: db.all('SELECT DISTINCT acao FROM auditoria ORDER BY acao').map((r) => r.acao), modulos: db.all('SELECT DISTINCT modulo FROM auditoria ORDER BY modulo').map((r) => r.modulo) });
}));

router.get('/auditoria/exportar', exigir('auditoria', 'exportar'), h((req, res) => {
  const { where, params } = filtrosAuditoria(req.query);
  const rows = db.all(`SELECT * FROM auditoria WHERE ${where} ORDER BY id DESC`, ...params);
  auditar(req, { acao: 'exportar', modulo: 'auditoria', detalhes: { filtros: req.query, registros: rows.length } });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="auditoria.csv"');
  res.send(toCSV(rows, [['id', 'ID'], ['data_hora', 'Data/hora'], ['usuario_nome', 'Usuário'], ['acao', 'Ação'], ['modulo', 'Módulo'],
    ['entidade', 'Registro'], ['entidade_id', 'ID registro'], ['campos', 'Campos alterados'], ['justificativa', 'Justificativa'], ['detalhes', 'Detalhes'], ['ip', 'IP']]));
}));

module.exports = router;
