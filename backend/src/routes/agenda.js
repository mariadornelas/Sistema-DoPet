/** Agenda — visualizar, criar, reagendar e cancelar (item 4.6), com ordem de visitas domiciliares (item 8). */
const router = require('express').Router();
const db = require('../db');
const { h, pick, dt } = require('../util');
const { auditar } = require('../services/audit');
const { HttpError, exigir } = require('../middleware/auth');

const campos = ['inicio', 'duracao_min', 'tutor_id', 'animal_id', 'veterinario_id', 'unidade_id', 'tipo', 'endereco', 'deslocamento_min', 'ordem_visita', 'observacoes', 'origem', 'origem_atendimento_id'];

router.get('/agenda', exigir('agenda', 'visualizar'), h((req, res) => {
  const { de, ate, veterinario_id, status, origem_atendimento_id } = req.query;
  const w = ['1=1']; const p = [];
  if (de) { w.push('date(g.inicio) >= ?'); p.push(de); }
  if (ate) { w.push('date(g.inicio) <= ?'); p.push(ate); }
  if (veterinario_id) { w.push('g.veterinario_id = ?'); p.push(veterinario_id); }
  if (status) { w.push('g.status = ?'); p.push(status); }
  if (origem_atendimento_id) { w.push('g.origem_atendimento_id = ?'); p.push(origem_atendimento_id); }
  res.json(db.all(`SELECT g.*, t.nome tutor, an.nome animal, an.especie, u.nome veterinario, at.numero atendimento_numero, ao.numero origem_numero,
      (SELECT descricao FROM procedimentos pr WHERE pr.agenda_id = g.id LIMIT 1) procedimento,
      (SELECT numero FROM tutor_telefones f WHERE f.tutor_id = g.tutor_id ORDER BY f.id LIMIT 1) telefone
    FROM agenda g LEFT JOIN tutores t ON t.id = g.tutor_id LEFT JOIN animais an ON an.id = g.animal_id
    LEFT JOIN usuarios u ON u.id = g.veterinario_id LEFT JOIN atendimentos at ON at.id = g.atendimento_id
    LEFT JOIN atendimentos ao ON ao.id = g.origem_atendimento_id
    WHERE ${w.join(' AND ')} ORDER BY date(g.inicio), COALESCE(g.ordem_visita, 999), g.inicio`, ...p));
}));

router.post('/agenda', exigir('agenda', 'criar'), h((req, res) => {
  const b = pick(req.body, campos);
  if (!b.inicio) throw new HttpError(400, 'Informe data e horário.');
  b.inicio = dt(b.inicio);
  if (b.origem && !['retorno', 'procedimento'].includes(b.origem)) throw new HttpError(400, 'Origem inválida.');
  if (b.origem && !db.get('SELECT id FROM atendimentos WHERE id = ?', b.origem_atendimento_id)) throw new HttpError(400, 'Atendimento de origem não encontrado.');
  if (!b.origem) delete b.origem_atendimento_id;
  if (b.animal_id && !b.tutor_id) b.tutor_id = db.get('SELECT tutor_id FROM animais WHERE id = ?', b.animal_id)?.tutor_id;
  if (!b.endereco && b.tutor_id && b.tipo === 'domiciliar') {
    const t = db.get('SELECT logradouro, numero, complemento, bairro, cidade FROM tutores WHERE id = ?', b.tutor_id);
    if (t) b.endereco = [t.logradouro, t.numero, t.complemento, t.bairro, t.cidade].filter(Boolean).join(', ');
  }
  const id = db.transaction(() => {
    const id = db.insert('agenda', { ...b, criado_por: req.user.id });
    // Liga o procedimento do prontuário ao agendamento (vale também para atendimento já concluído)
    if (b.origem === 'procedimento' && req.body.procedimento_id) {
      db.run('UPDATE procedimentos SET agenda_id = ? WHERE id = ? AND atendimento_id = ?', id, req.body.procedimento_id, b.origem_atendimento_id);
    }
    return id;
  })();
  auditar(req, { acao: 'criar', modulo: 'agenda', entidade: 'agenda', entidade_id: id, campos: b,
    detalhes: b.origem ? `Agendado a partir do prontuário (${b.origem === 'retorno' ? 'retorno' : 'procedimento'})` : null });
  res.json({ id });
}));

router.put('/agenda/:id', exigir('agenda', 'editar'), h((req, res) => {
  const b = pick(req.body, campos);
  delete b.origem; delete b.origem_atendimento_id; // a origem é definida só na criação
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
