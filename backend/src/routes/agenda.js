/** Agenda — visualizar, criar, reagendar e cancelar (item 4.6), com ordem de visitas domiciliares (item 8). */
const router = require('express').Router();
const db = require('../db');
const { h, pick, dt } = require('../util');
const { auditar } = require('../services/audit');
const { HttpError, exigir, pode, escopoAtendimentos } = require('../middleware/auth');

const campos = ['inicio', 'duracao_min', 'tutor_id', 'animal_id', 'veterinario_id', 'unidade_id', 'tipo', 'endereco', 'deslocamento_min', 'ordem_visita', 'observacoes', 'origem', 'origem_atendimento_id'];

router.get('/agenda', exigir('agenda', 'visualizar'), h((req, res) => {
  const { de, ate, veterinario_id, status, origem_atendimento_id } = req.query;
  const w = ['1=1']; const p = [];
  if (de) { w.push('date(g.inicio) >= ?'); p.push(de); }
  if (ate) { w.push('date(g.inicio) <= ?'); p.push(ate); }
  if (veterinario_id) { w.push('g.veterinario_id = ?'); p.push(veterinario_id); }
  if (status) { w.push('g.status = ?'); p.push(status); }
  if (origem_atendimento_id) { w.push('g.origem_atendimento_id = ?'); p.push(origem_atendimento_id); }
  const agendamentos = db.all(`SELECT g.*, t.nome tutor, an.nome animal, an.especie, u.nome veterinario, at.numero atendimento_numero, ao.numero origem_numero,
      (SELECT descricao FROM procedimentos pr WHERE pr.agenda_id = g.id LIMIT 1) procedimento,
      (SELECT numero FROM tutor_telefones f WHERE f.tutor_id = g.tutor_id ORDER BY f.id LIMIT 1) telefone
    FROM agenda g LEFT JOIN tutores t ON t.id = g.tutor_id LEFT JOIN animais an ON an.id = g.animal_id
    LEFT JOIN usuarios u ON u.id = g.veterinario_id LEFT JOIN atendimentos at ON at.id = g.atendimento_id
    LEFT JOIN atendimentos ao ON ao.id = g.origem_atendimento_id
    WHERE ${w.join(' AND ')} ORDER BY date(g.inicio), COALESCE(g.ordem_visita, 999), g.inicio`, ...p);

  // Atendimentos criados fora da Agenda também aparecem no calendário (lidos direto da tabela de
  // atendimentos, sem cópia). Os que vieram de um agendamento já aparecem pelo próprio agendamento.
  let atendimentos = [];
  if (pode(req.user, 'clinico', 'visualizar') && !status && !origem_atendimento_id) {
    const esc = escopoAtendimentos(req.user, 'a');
    const wa = ['a.status <> \'cancelado\'', 'NOT EXISTS (SELECT 1 FROM agenda g2 WHERE g2.atendimento_id = a.id)', esc.sql];
    const pa = [...esc.params];
    if (de) { wa.push('a.data >= ?'); pa.push(de); }
    if (ate) { wa.push('a.data <= ?'); pa.push(ate); }
    if (veterinario_id) { wa.push('a.veterinario_id = ?'); pa.push(veterinario_id); }
    atendimentos = db.all(`SELECT a.id, a.numero, a.data, a.hora, a.tipo, a.status, a.animal_id, a.tutor_id, a.veterinario_id,
        an.nome animal, an.especie, t.nome tutor, u.nome veterinario,
        (SELECT numero FROM tutor_telefones f WHERE f.tutor_id = a.tutor_id ORDER BY f.id LIMIT 1) telefone
      FROM atendimentos a JOIN animais an ON an.id = a.animal_id JOIN tutores t ON t.id = a.tutor_id LEFT JOIN usuarios u ON u.id = a.veterinario_id
      WHERE ${wa.join(' AND ')}`, ...pa).map((a) => ({
      id: `at-${a.id}`, evento: 'atendimento', inicio: `${a.data} ${(a.hora || '08:00').slice(0, 5)}:00`, sem_hora: !a.hora,
      status: a.status === 'concluido' ? 'realizado' : 'em_andamento', status_atendimento: a.status,
      tipo: a.tipo, animal_id: a.animal_id, tutor_id: a.tutor_id, veterinario_id: a.veterinario_id,
      animal: a.animal, especie: a.especie, tutor: a.tutor, telefone: a.telefone, veterinario: a.veterinario,
      atendimento_id: a.id, atendimento_numero: a.numero,
    }));
  }
  const ordem = (g) => `${g.inicio.slice(0, 10)}|${String(g.ordem_visita || 999).padStart(4, '0')}|${g.inicio}`;
  res.json([...agendamentos, ...atendimentos].sort((x, y) => (ordem(x) < ordem(y) ? -1 : ordem(x) > ordem(y) ? 1 : 0)));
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
