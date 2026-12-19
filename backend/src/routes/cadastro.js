/** Cadastro de responsáveis (tutores) e animais — itens 2.2 e 2.3. */
const router = require('express').Router();
const db = require('../db');
const { h, pick } = require('../util');
const { auditar } = require('../services/audit');
const { HttpError, exigir, pode, escopoAtendimentos } = require('../middleware/auth');

const camposTutor = ['nome', 'cpf', 'cpf_nao_informado', 'email', 'email_nao_informado', 'data_nascimento', 'cep', 'logradouro',
  'numero', 'complemento', 'bairro', 'cidade', 'uf', 'contato2_nome', 'contato2_telefone', 'contato2_relacao', 'observacoes', 'ativo'];
const sensiveis = ['cpf', 'email', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'contato2_telefone'];

/** Mascara dados sensíveis quando o perfil não tem a permissão separada (item 4.5). */
function mascarar(req, t) {
  if (!t || pode(req.user, 'dados_sensiveis', 'visualizar')) return t;
  const o = { ...t, _mascarado: true };
  sensiveis.forEach((k) => { if (o[k]) o[k] = '•••'; });
  if (o.telefones) o.telefones = o.telefones.map((f) => ({ ...f, numero: '•••' }));
  if (o.telefone) o.telefone = '•••';
  return o;
}

const soDigitos = (s) => (s ? String(s).replace(/\D/g, '') : s);

/* ======================= TUTORES ======================= */
router.get('/tutores', exigir('cadastro', 'visualizar'), h((req, res) => {
  const q = (req.query.q || '').trim();
  const w = ['1=1']; const p = [];
  if (q) {
    w.push(`(t.nome LIKE ? OR t.cpf LIKE ? OR t.email LIKE ? OR EXISTS (SELECT 1 FROM tutor_telefones f WHERE f.tutor_id = t.id AND f.numero LIKE ?)
      OR EXISTS (SELECT 1 FROM animais a WHERE a.tutor_id = t.id AND a.nome LIKE ?))`);
    p.push(`%${q}%`, `%${soDigitos(q) || q}%`, `%${q}%`, `%${soDigitos(q) || q}%`, `%${q}%`);
  }
  if (!req.query.inativos) w.push('t.ativo = 1');
  const rows = db.all(`SELECT t.*, (SELECT numero FROM tutor_telefones f WHERE f.tutor_id = t.id ORDER BY f.id LIMIT 1) telefone,
      (SELECT GROUP_CONCAT(nome, ', ') FROM animais a WHERE a.tutor_id = t.id AND a.ativo = 1) animais
    FROM tutores t WHERE ${w.join(' AND ')} ORDER BY t.nome LIMIT 200`, ...p);
  res.json(rows.map((r) => mascarar(req, r)));
}));

router.get('/tutores/:id', exigir('cadastro', 'visualizar'), h((req, res) => {
  const t = db.get('SELECT * FROM tutores WHERE id = ?', req.params.id);
  if (!t) throw new HttpError(404, 'Responsável não encontrado.');
  t.telefones = db.all('SELECT * FROM tutor_telefones WHERE tutor_id = ? ORDER BY id', t.id);
  t.animais = db.all('SELECT * FROM animais WHERE tutor_id = ? ORDER BY ativo DESC, nome', t.id);
  if (pode(req.user, 'clinico', 'visualizar')) {
    const esc = escopoAtendimentos(req.user, 'a');
    t.atendimentos = db.all(`SELECT a.id, a.numero, a.data, a.tipo, a.status, an.nome animal, u.nome veterinario
      FROM atendimentos a JOIN animais an ON an.id = a.animal_id JOIN usuarios u ON u.id = a.veterinario_id
      WHERE a.tutor_id = ? AND ${esc.sql} ORDER BY a.data DESC, a.id DESC`, t.id, ...esc.params);
  }
  if (pode(req.user, 'dados_sensiveis', 'visualizar')) {
    auditar(req, { acao: 'visualizar', modulo: 'dados_sensiveis', entidade: 'tutores', entidade_id: t.id });
  }
  res.json(mascarar(req, t));
}));

function validarTutor(b) {
  if (!b.nome?.trim()) throw new HttpError(400, 'Informe o nome do responsável.');
  if (b.cpf) {
    b.cpf = soDigitos(b.cpf);
    if (b.cpf.length !== 11) throw new HttpError(400, 'CPF deve ter 11 dígitos (ou marque como não informado).');
  }
  if (b.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) throw new HttpError(400, 'Formato de e-mail inválido (ou marque como não informado).');
}

function salvarTelefones(tutorId, telefones) {
  db.run('DELETE FROM tutor_telefones WHERE tutor_id = ?', tutorId);
  (telefones || []).filter((f) => f.numero && f.numero !== '•••').forEach((f) =>
    db.insert('tutor_telefones', { tutor_id: tutorId, numero: f.numero, tipo: f.tipo, recado: !!f.recado, contato_recado: f.contato_recado }));
}

router.post('/tutores', exigir('cadastro', 'criar'), h((req, res) => {
  const b = req.body || {};
  validarTutor(b);
  if (b.cpf && db.get('SELECT id FROM tutores WHERE cpf = ?', b.cpf)) throw new HttpError(400, 'Já existe responsável com este CPF.');
  const id = db.transaction(() => {
    const id = db.insert('tutores', { ...pick(b, camposTutor), criado_por: req.user.id });
    salvarTelefones(id, b.telefones);
    return id;
  })();
  auditar(req, { acao: 'criar', modulo: 'cadastro', entidade: 'tutores', entidade_id: id, campos: { nome: b.nome } });
  res.json({ id });
}));

router.put('/tutores/:id', exigir('cadastro', 'editar'), h((req, res) => {
  const b = { ...req.body };
  // perfis sem acesso a dados sensíveis não alteram esses campos
  if (!pode(req.user, 'dados_sensiveis', 'visualizar')) { sensiveis.forEach((k) => delete b[k]); delete b.telefones; }
  validarTutor({ nome: b.nome ?? 'x', ...b });
  if (b.cpf && db.get('SELECT id FROM tutores WHERE cpf = ? AND id <> ?', b.cpf, req.params.id)) throw new HttpError(400, 'Já existe responsável com este CPF.');
  const diff = db.transaction(() => {
    const d = db.update('tutores', req.params.id, pick(b, camposTutor));
    if (d === null) throw new HttpError(404, 'Responsável não encontrado.');
    if (b.telefones) {
      const antes = db.all('SELECT numero, tipo, recado FROM tutor_telefones WHERE tutor_id = ?', req.params.id);
      salvarTelefones(req.params.id, b.telefones);
      const depois = db.all('SELECT numero, tipo, recado FROM tutor_telefones WHERE tutor_id = ?', req.params.id);
      if (JSON.stringify(antes) !== JSON.stringify(depois)) d.telefones = { de: antes, para: depois };
    }
    return d;
  })();
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'cadastro', entidade: 'tutores', entidade_id: req.params.id, campos: diff });
  res.json({ ok: true });
}));

/* ======================= ANIMAIS ======================= */
const camposAnimal = ['tutor_id', 'nome', 'especie', 'raca', 'sexo', 'data_nascimento', 'idade_informada', 'cor', 'porte', 'peso_atual',
  'identificacao_tipo', 'identificacao_numero', 'castrado', 'ultima_vacinacao_data', 'ultima_vacinacao_obs',
  'ultimo_antiparasitario_data', 'ultimo_antiparasitario_obs', 'temperamento', 'temperamento_obs', 'observacoes', 'ativo'];

router.get('/animais', exigir('cadastro', 'visualizar'), h((req, res) => {
  const q = (req.query.q || '').trim();
  const w = ['1=1']; const p = [];
  if (q) { w.push('(a.nome LIKE ? OR t.nome LIKE ? OR a.identificacao_numero LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (req.query.tutor_id) { w.push('a.tutor_id = ?'); p.push(req.query.tutor_id); }
  if (!req.query.inativos) w.push('a.ativo = 1');
  res.json(db.all(`SELECT a.*, t.nome tutor FROM animais a JOIN tutores t ON t.id = a.tutor_id
    WHERE ${w.join(' AND ')} ORDER BY a.nome LIMIT 200`, ...p));
}));

/** Ficha única do animal: dados, evolução de peso/parâmetros e histórico (item 2.3). */
router.get('/animais/:id', exigir('cadastro', 'visualizar'), h((req, res) => {
  const a = db.get('SELECT a.*, t.nome tutor FROM animais a JOIN tutores t ON t.id = a.tutor_id WHERE a.id = ?', req.params.id);
  if (!a) throw new HttpError(404, 'Animal não encontrado.');
  if (pode(req.user, 'clinico', 'visualizar')) {
    const esc = escopoAtendimentos(req.user, 'at');
    a.atendimentos = db.all(`SELECT at.id, at.numero, at.data, at.hora, at.tipo, at.status, u.nome veterinario,
        json_extract(at.dados, '$.queixa') queixa, json_extract(at.dados, '$.diagnostico') diagnostico
      FROM atendimentos at JOIN usuarios u ON u.id = at.veterinario_id
      WHERE at.animal_id = ? AND ${esc.sql} ORDER BY at.data DESC, at.id DESC`, a.id, ...esc.params);
    a.parametros = db.all(`SELECT p.nome, p.valor, p.unidade, p.aferido_em, at.data, at.numero
      FROM atendimento_parametros p JOIN atendimentos at ON at.id = p.atendimento_id
      WHERE at.animal_id = ? AND p.removido = 0 AND at.status <> 'cancelado' AND ${esc.sql}
      ORDER BY at.data, p.id`, a.id, ...esc.params);
    a.exames = db.all(`SELECT e.*, u.nome solicitante FROM exames e LEFT JOIN usuarios u ON u.id = e.solicitante_id
      WHERE e.animal_id = ? AND e.removido = 0 ORDER BY e.data_solicitacao DESC, e.id DESC`, a.id);
    a.anexos = db.all(`SELECT x.id, x.nome_original, x.mime, x.tamanho, x.descricao, x.enviado_em, x.atendimento_id, u.nome enviado_por_nome
      FROM anexos x LEFT JOIN usuarios u ON u.id = x.enviado_por WHERE x.animal_id = ? AND x.removido_em IS NULL ORDER BY x.id DESC`, a.id);
  }
  res.json(a);
}));

function validarAnimal(b) {
  if (!b.nome?.trim()) throw new HttpError(400, 'Informe o nome do animal.');
  if (!b.tutor_id) throw new HttpError(400, 'Selecione o responsável.');
}

router.post('/animais', exigir('cadastro', 'criar'), h((req, res) => {
  const b = req.body || {};
  validarAnimal(b);
  const id = db.insert('animais', { ...pick(b, camposAnimal), criado_por: req.user.id });
  auditar(req, { acao: 'criar', modulo: 'cadastro', entidade: 'animais', entidade_id: id, campos: { nome: b.nome, tutor_id: b.tutor_id } });
  res.json({ id });
}));

router.put('/animais/:id', exigir('cadastro', 'editar'), h((req, res) => {
  const diff = db.update('animais', req.params.id, pick(req.body, camposAnimal));
  if (diff === null) throw new HttpError(404, 'Animal não encontrado.');
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'cadastro', entidade: 'animais', entidade_id: req.params.id, campos: diff });
  res.json({ ok: true });
}));

module.exports = router;
