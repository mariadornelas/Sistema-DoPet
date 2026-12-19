/** Agenda — visualizar, criar, reagendar e cancelar (item 4.6), com ordem de visitas domiciliares (item 8). */
const router = require('express').Router();
const db = require('../db');
const { h, pick, dt } = require('../util');
const { auditar } = require('../services/audit');
const { HttpError, exigir } = require('../middleware/auth');

const campos = ['inicio', 'duracao_min', 'tutor_id', 'animal_id', 'veterinario_id', 'unidade_id', 'tipo', 'endereco', 'deslocamento_min', 'ordem_visita', 'observacoes'];

router.get('/agenda', exigir('agenda', 'visualizar'), h((req, res) => {
  const { de, ate, veterinario_id, status } = req.query;
  const w = ['1=1']; const p = [];
  if (de) { w.push('date(g.inicio) >= ?'); p.push(de); }
  if (ate) { w.push('date(g.inicio) <= ?'); p.push(ate); }
  if (veterinario_id) { w.push('g.veterinario_id = ?'); p.push(veterinario_id); }
  if (status) { w.push('g.status = ?'); p.push(status); }
  res.json(db.all(`SELECT g.*, t.nome tutor, an.nome animal, an.especie, u.nome veterinario, at.numero atendimento_numero,
      (SELECT numero FROM tutor_telefones f WHERE f.tutor_id = g.tutor_id ORDER BY f.id LIMIT 1) telefone
    FROM agenda g LEFT JOIN tutores t ON t.id = g.tutor_id LEFT JOIN animais an ON an.id = g.animal_id
    LEFT JOIN usuarios u ON u.id = g.veterinario_id LEFT JOIN atendimentos at ON at.id = g.atendimento_id
    WHERE ${w.join(' AND ')} ORDER BY date(g.inicio), COALESCE(g.ordem_visita, 999), g.inicio`, ...p));
}));

router.post('/agenda', exigir('agenda', 'criar'), h((req, res) => {
  const b = pick(req.body, campos);
  if (!b.inicio) throw new HttpError(400, 'Informe data e horário.');
  b.inicio = dt(b.inicio);
  if (b.animal_id && !b.tutor_id) b.tutor_id = db.get('SELECT tutor_id FROM animais WHERE id = ?', b.animal_id)?.tutor_id;
  if (!b.endereco && b.tutor_id && b.tipo === 'domiciliar') {
    const t = db.get('SELECT logradouro, numero, complemento, bairro, cidade FROM tutores WHERE id = ?', b.tutor_id);
    if (t) b.endereco = [t.logradouro, t.numero, t.complemento, t.bairro, t.cidade].filter(Boolean).join(', ');
  }
  const id = db.insert('agenda', { ...b, criado_por: req.user.id });
  auditar(req, { acao: 'criar', modulo: 'agenda', entidade: 'agenda', entidade_id: id, campos: b });
  res.json({ id });
}));

router.put('/agenda/:id', exigir('agenda', 'editar'), h((req, res) => {
  const b = pick(req.body, campos);
  if (b.inicio) b.inicio = dt(b.inicio);
  const diff = db.update('agenda', req.params.id, b);
  if (diff === null) throw new HttpError(404, 'Agendamento não encontrado.');
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'agenda', entidade: 'agenda', entidade_id: req.params.id, campos: diff, detalhes: diff.inicio ? 'Reagendamento' : null });
  res.json({ ok: true });
}));

router.post('/agenda/:id/cancelar', exigir('agenda', 'excluir'), h((req, res) => {
  if (!req.body?.motivo) throw new HttpError(400, 'Informe o motivo do cancelamento.');
  db.run("UPDATE agenda SET status = 'cancelado', cancelado_motivo = ?, cancelado_por = ? WHERE id = ?", req.body.motivo, req.user.id, req.params.id);
  auditar(req, { acao: 'excluir', modulo: 'agenda', entidade: 'agenda', entidade_id: req.params.id, justificativa: req.body.motivo, detalhes: 'Agendamento cancelado' });
  res.json({ ok: true });
}));

module.exports = router;
