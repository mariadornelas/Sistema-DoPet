const router = require('express').Router();
const db = require('../db');
const { h } = require('../util');
const { getConfig } = require('../services/config');
const { auditar } = require('../services/audit');
const S = require('../services/security');
const { HttpError, COOKIE, autenticar } = require('../middleware/auth');

const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1', path: '/' };

function criarSessao(req, res, usuario) {
  const seg = getConfig('seguranca');
  if (seg.sessao_unica) {
    db.run(`UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'nova_sessao'
            WHERE usuario_id = ? AND encerrada_em IS NULL`, usuario.id);
  }
  const token = S.token();
  db.insert('sessoes', { token, usuario_id: usuario.id, ip: req.ip, user_agent: req.headers['user-agent'] });
  db.run('UPDATE usuarios SET tentativas_falhas = 0, bloqueado_ate = NULL WHERE id = ?', usuario.id);
  res.cookie(COOKIE, token, cookieOpts);
  auditar(req, { acao: 'login', modulo: 'acesso', usuario });
}

function registrarFalha(req, usuario, motivo) {
  const seg = getConfig('seguranca');
  if (!usuario) {
    auditar(req, { acao: 'login_falha', modulo: 'acesso', detalhes: motivo });
    return;
  }
  const tent = usuario.tentativas_falhas + 1;
  if (tent >= seg.login_max_tentativas) {
    db.run(`UPDATE usuarios SET tentativas_falhas = ?, bloqueado_ate = datetime('now','localtime', ?) WHERE id = ?`,
      tent, `+${seg.login_bloqueio_min} minutes`, usuario.id);
    auditar(req, { acao: 'bloqueio', modulo: 'acesso', usuario, detalhes: `Bloqueio temporário após ${tent} tentativas` });
  } else {
    db.run('UPDATE usuarios SET tentativas_falhas = ? WHERE id = ?', tent, usuario.id);
  }
  auditar(req, { acao: 'login_falha', modulo: 'acesso', usuario, detalhes: motivo });
}

/* ---------- Login (1ª etapa) ---------- */
router.post('/login', h((req, res) => {
  const { usuario: ident, senha } = req.body || {};
  if (!ident || !senha) throw new HttpError(400, 'Informe usuário/e-mail e senha.');
  const u = db.get('SELECT * FROM usuarios WHERE email = ? OR login = ?', ident.trim(), ident.trim());
  const msgGenerica = 'Usuário ou senha inválidos.';

  if (!u) { registrarFalha(req, null, `Usuário inexistente: ${ident}`); throw new HttpError(401, msgGenerica); }
  if (!u.ativo) { registrarFalha(req, u, 'Usuário inativo'); throw new HttpError(401, 'Usuário inativo. Procure a administração.'); }
  if (u.bloqueado_ate && db.get("SELECT ? > datetime('now','localtime') b", u.bloqueado_ate).b) {
    auditar(req, { acao: 'login_falha', modulo: 'acesso', usuario: u, detalhes: 'Tentativa durante bloqueio' });
    throw new HttpError(423, `Acesso bloqueado temporariamente até ${u.bloqueado_ate}. Um perfil autorizado pode liberar.`);
  }
  if (!S.verificarSenha(senha, u.senha_hash)) { registrarFalha(req, u, 'Senha incorreta'); throw new HttpError(401, msgGenerica); }

  // Troca periódica de senha
  const seg = getConfig('seguranca');
  if (seg.senha_troca_dias > 0) {
    const venc = db.get("SELECT datetime(?, ?) < datetime('now','localtime') v", u.senha_alterada_em, `+${seg.senha_troca_dias} days`).v;
    if (venc) db.run('UPDATE usuarios SET deve_trocar_senha = 1 WHERE id = ?', u.id);
  }

  // Segundo fator
  if (u.mfa_tipo) {
    const desafio = S.token(16);
    let codigoHash = S.sha256(desafio);
    if (u.mfa_tipo === 'email') {
      const codigo = S.codigoNumerico();
      codigoHash = S.sha256(desafio + ':' + codigo);
      S.enviarEmail(u.email, 'Código de acesso DOPET', `Seu código de acesso é: ${codigo}\nVálido por 10 minutos.`);
    }
    db.insert('codigos_temporarios', {
      usuario_id: u.id, tipo: 'mfa_pendente', codigo_hash: codigoHash,
      expira_em: db.get("SELECT datetime('now','localtime','+10 minutes') d").d,
    });
    return res.json({ mfa: u.mfa_tipo, desafio });
  }

  criarSessao(req, res, u);
  res.json({ ok: true });
}));

/* ---------- Login (2ª etapa: segundo fator) ---------- */
router.post('/login/mfa', h((req, res) => {
  const { desafio, codigo } = req.body || {};
  const pend = db.all(
    `SELECT c.*, u.mfa_tipo, u.mfa_secret FROM codigos_temporarios c JOIN usuarios u ON u.id = c.usuario_id
     WHERE c.tipo = 'mfa_pendente' AND c.usado_em IS NULL AND c.expira_em > datetime('now','localtime')`
  ).find((c) => (c.mfa_tipo === 'email' ? c.codigo_hash === S.sha256(desafio + ':' + codigo) : c.codigo_hash === S.sha256(desafio)));
  const u = pend && db.get('SELECT * FROM usuarios WHERE id = ?', pend.usuario_id);
  if (!pend || !u || (u.mfa_tipo === 'app' && !S.verificarTotp(u.mfa_secret, codigo))) {
    if (u) registrarFalha(req, u, 'Código de 2º fator inválido');
    throw new HttpError(401, 'Código inválido ou expirado.');
  }
  db.run("UPDATE codigos_temporarios SET usado_em = datetime('now','localtime') WHERE id = ?", pend.id);
  criarSessao(req, res, u);
  res.json({ ok: true });
}));

/* ---------- Recuperação de senha ---------- */
router.post('/esqueci-senha', h((req, res) => {
  const { email } = req.body || {};
  const u = email && db.get('SELECT * FROM usuarios WHERE email = ? AND ativo = 1', email.trim());
  if (u) {
    const codigo = S.token(24);
    db.insert('codigos_temporarios', {
      usuario_id: u.id, tipo: 'recuperacao', codigo_hash: S.sha256(codigo),
      expira_em: db.get("SELECT datetime('now','localtime','+1 hour') d").d,
    });
    const base = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    S.enviarEmail(u.email, 'Redefinição de senha DOPET', `Acesse para redefinir sua senha (válido por 1 hora):\n${base}/redefinir-senha?token=${codigo}`);
    auditar(req, { acao: 'recuperacao_senha', modulo: 'acesso', usuario: u, detalhes: 'Solicitação de redefinição de senha' });
  }
  res.json({ ok: true, mensagem: 'Se o e-mail estiver cadastrado, você receberá as instruções.' });
}));

router.post('/redefinir-senha', h((req, res) => {
  const { token, senha } = req.body || {};
  const c = db.get(
    `SELECT * FROM codigos_temporarios WHERE tipo = 'recuperacao' AND codigo_hash = ? AND usado_em IS NULL
     AND expira_em > datetime('now','localtime')`, S.sha256(token || '')
  );
  if (!c) throw new HttpError(400, 'Link inválido ou expirado.');
  const erros = S.validarPolitica(senha, c.usuario_id);
  if (erros.length) throw new HttpError(400, 'A senha deve ter: ' + erros.join(', ') + '.');
  S.definirSenha(c.usuario_id, senha, false);
  db.run("UPDATE codigos_temporarios SET usado_em = datetime('now','localtime') WHERE id = ?", c.id);
  db.run("UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'senha_redefinida' WHERE usuario_id = ? AND encerrada_em IS NULL", c.usuario_id);
  const u = db.get('SELECT id, nome FROM usuarios WHERE id = ?', c.usuario_id);
  auditar(req, { acao: 'recuperacao_senha', modulo: 'acesso', usuario: u, detalhes: 'Senha redefinida por link de recuperação' });
  res.json({ ok: true });
}));

/* ---------- Política de senha (pública, para exibir regras) ---------- */
router.get('/politica-senha', (req, res) => {
  const s = getConfig('seguranca');
  res.json(Object.fromEntries(Object.entries(s).filter(([k]) => k.startsWith('senha_') || k.startsWith('sessao_'))));
});

/* ---------- Rotas autenticadas ---------- */
router.use(autenticar);

router.get('/me', h((req, res) => {
  const s = getConfig('seguranca');
  const u = db.get('SELECT mfa_tipo FROM usuarios WHERE id = ?', req.user.id);
  res.json({
    ...req.user,
    mfa_tipo: u.mfa_tipo,
    sessao: { inatividade_min: s.sessao_inatividade_min, aviso_seg: s.sessao_aviso_seg },
    mfa_obrigatorio: s.mfa_obrigatorio,
    clinica: getConfig('clinica'),
  });
}));

router.post('/ping', (req, res) => res.json({ ok: true }));

router.post('/logout', h((req, res) => {
  db.run("UPDATE sessoes SET encerrada_em = datetime('now','localtime'), motivo_encerramento = 'logout' WHERE token = ?", req.sessao.token);
  auditar(req, { acao: 'logout', modulo: 'acesso' });
  res.clearCookie(COOKIE, cookieOpts);
  res.json({ ok: true });
}));

router.post('/trocar-senha', h((req, res) => {
  const { senha_atual, nova_senha } = req.body || {};
  const u = db.get('SELECT * FROM usuarios WHERE id = ?', req.user.id);
  if (!S.verificarSenha(senha_atual || '', u.senha_hash)) throw new HttpError(400, 'Senha atual incorreta.');
  const erros = S.validarPolitica(nova_senha, u.id);
  if (erros.length) throw new HttpError(400, 'A nova senha deve ter: ' + erros.join(', ') + '.');
  S.definirSenha(u.id, nova_senha, false);
  auditar(req, { acao: 'editar', modulo: 'acesso', entidade: 'usuarios', entidade_id: u.id, detalhes: 'Troca de senha pelo próprio usuário' });
  res.json({ ok: true });
}));

/* ---------- Configuração do segundo fator pelo próprio usuário ---------- */
router.post('/mfa/iniciar', h((req, res) => {
  const { tipo } = req.body || {};
  if (tipo === 'email') {
    db.run("UPDATE usuarios SET mfa_tipo = 'email', mfa_secret = NULL WHERE id = ?", req.user.id);
    auditar(req, { acao: 'editar', modulo: 'acesso', entidade: 'usuarios', entidade_id: req.user.id, detalhes: '2º fator por e-mail ativado' });
    return res.json({ ok: true });
  }
  if (tipo === 'app') {
    const secret = S.gerarSegredoTotp();
    db.run('UPDATE usuarios SET mfa_secret = ? WHERE id = ?', secret, req.user.id);
    const clinica = getConfig('clinica').nome || 'DoPet';
    const uri = `otpauth://totp/${encodeURIComponent(clinica)}:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=${encodeURIComponent(clinica)}`;
    return res.json({ secret, uri });
  }
  throw new HttpError(400, 'Tipo inválido.');
}));

router.post('/mfa/confirmar', h((req, res) => {
  const u = db.get('SELECT mfa_secret FROM usuarios WHERE id = ?', req.user.id);
  if (!u.mfa_secret || !S.verificarTotp(u.mfa_secret, req.body?.codigo || '')) throw new HttpError(400, 'Código inválido.');
  db.run("UPDATE usuarios SET mfa_tipo = 'app' WHERE id = ?", req.user.id);
  auditar(req, { acao: 'editar', modulo: 'acesso', entidade: 'usuarios', entidade_id: req.user.id, detalhes: '2º fator por aplicativo ativado' });
  res.json({ ok: true });
}));

router.post('/mfa/desativar', h((req, res) => {
  if (getConfig('seguranca').mfa_obrigatorio) throw new HttpError(400, 'O segundo fator é obrigatório nesta clínica.');
  db.run('UPDATE usuarios SET mfa_tipo = NULL, mfa_secret = NULL WHERE id = ?', req.user.id);
  auditar(req, { acao: 'editar', modulo: 'acesso', entidade: 'usuarios', entidade_id: req.user.id, detalhes: '2º fator desativado' });
  res.json({ ok: true });
}));

module.exports = router;
