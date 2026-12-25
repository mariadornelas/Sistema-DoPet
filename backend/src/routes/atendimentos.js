/** Módulo de atendimento e prontuário clínico — item 2. */
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const router = require('express').Router();
const db = require('../db');
const { h, pick, proximoNumero, agora, hoje } = require('../util');
const { auditar } = require('../services/audit');
const { getConfig } = require('../services/config');
const { CAMPOS_PRONTUARIO } = require('../constants');
const { HttpError, exigir, pode, negar, escopoAtendimentos, podeVerAtendimento } = require('../middleware/auth');

const UPLOAD_DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data'), 'anexos');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const camposCabecalho = ['data', 'hora', 'local', 'tipo', 'tipo_outro', 'forma', 'convenio_id', 'origem', 'origem_outro',
  'veterinario_id', 'unidade_id', 'mostrar_domiciliar'];

/* ---------- helpers ---------- */
function carregar(req, id) {
  const a = db.get('SELECT * FROM atendimentos WHERE id = ?', id);
  if (!a) throw new HttpError(404, 'Atendimento não encontrado.');
  if (!podeVerAtendimento(req.user, a)) throw negar(req, 'clinico', 'Este prontuário está fora do seu escopo de acesso.');
  return a;
}

/** Estado completo do prontuário (usado em leitura e nos snapshots de versão). */
function estadoCompleto(id) {
  const a = db.get(`SELECT a.*, an.nome animal_nome, t.nome tutor_nome, u.nome veterinario_nome, u.registro_profissional veterinario_registro,
      c.nome convenio_nome, un.nome unidade_nome, uc.nome cancelado_por_nome, ucl.nome concluido_por_nome
    FROM atendimentos a JOIN animais an ON an.id = a.animal_id JOIN tutores t ON t.id = a.tutor_id
    JOIN usuarios u ON u.id = a.veterinario_id LEFT JOIN convenios c ON c.id = a.convenio_id
    LEFT JOIN unidades un ON un.id = a.unidade_id LEFT JOIN usuarios uc ON uc.id = a.cancelado_por
    LEFT JOIN usuarios ucl ON ucl.id = a.concluido_por WHERE a.id = ?`, id);
  a.dados = JSON.parse(a.dados || '{}');
  a.parametros = db.all(`SELECT p.*, u.nome aferido_por_nome FROM atendimento_parametros p LEFT JOIN usuarios u ON u.id = p.aferido_por
    WHERE p.atendimento_id = ? AND p.removido = 0 ORDER BY p.id`, id);
  a.procedimentos = db.all(`SELECT p.*, u.nome profissional_nome FROM procedimentos p LEFT JOIN usuarios u ON u.id = p.profissional_id
    WHERE p.atendimento_id = ? AND p.removido = 0 ORDER BY p.id`, id);
  a.encaminhamentos = db.all('SELECT * FROM encaminhamentos WHERE atendimento_id = ? AND removido = 0 ORDER BY id', id);
  a.prescricoes = db.all('SELECT * FROM prescricoes WHERE atendimento_id = ? AND removido = 0 ORDER BY id', id);
  a.prescricoes.forEach((p) => (p.itens = db.all('SELECT * FROM prescricao_itens WHERE prescricao_id = ? ORDER BY ordem, id', p.id)));
  a.exames = db.all(`SELECT e.*, u.nome solicitante_nome FROM exames e LEFT JOIN usuarios u ON u.id = e.solicitante_id
    WHERE e.atendimento_id = ? AND e.removido = 0 ORDER BY e.id`, id);
  a.anexos = db.all(`SELECT x.id, x.nome_original, x.mime, x.tamanho, x.descricao, x.exame_id, x.enviado_em, u.nome enviado_por_nome
    FROM anexos x LEFT JOIN usuarios u ON u.id = x.enviado_por WHERE x.atendimento_id = ? AND x.removido_em IS NULL ORDER BY x.id`, id);
  a.assinaturas = db.all(`SELECT s.*, u.nome registrado_por_nome FROM assinaturas s JOIN usuarios u ON u.id = s.registrado_por
    WHERE s.atendimento_id = ? ORDER BY s.id`, id);
  return a;
}

/** Substitui itens estruturados (parâmetros, procedimentos, encaminhamentos, prescrições). */
function salvarFilhos(id, b, userId) {
  if (Array.isArray(b.parametros)) {
    db.run('DELETE FROM atendimento_parametros WHERE atendimento_id = ?', id);
    b.parametros.filter((p) => p.nome && (p.valor !== '' && p.valor != null)).forEach((p) =>
      db.insert('atendimento_parametros', {
        atendimento_id: id, parametro_id: p.parametro_id || null, nome: p.nome, valor: String(p.valor), unidade: p.unidade,
        aferido_em: p.aferido_em || agora(), aferido_por: p.aferido_por || userId, observacao: p.observacao,
      }));
  }
  if (Array.isArray(b.procedimentos)) {
    db.run('DELETE FROM procedimentos WHERE atendimento_id = ?', id);
    b.procedimentos.filter((p) => p.descricao).forEach((p) =>
      db.insert('procedimentos', { atendimento_id: id, ...pick(p, ['descricao', 'situacao', 'data', 'profissional_id', 'observacao', 'agenda_id']) }));
  }
  if (Array.isArray(b.encaminhamentos)) {
    db.run('DELETE FROM encaminhamentos WHERE atendimento_id = ?', id);
    b.encaminhamentos.filter((e) => e.destino).forEach((e) =>
      db.insert('encaminhamentos', { atendimento_id: id, ...pick(e, ['destino', 'especialidade', 'motivo', 'data']) }));
  }
  if (Array.isArray(b.prescricoes)) {
    const antigas = db.all('SELECT id FROM prescricoes WHERE atendimento_id = ?', id);
    antigas.forEach((p) => db.run('DELETE FROM prescricao_itens WHERE prescricao_id = ?', p.id));
    db.run('DELETE FROM prescricoes WHERE atendimento_id = ?', id);
    b.prescricoes.forEach((p) => {
      const itens = (p.itens || []).filter((i) => i.item);
      if (!itens.length && !p.observacoes) return;
      const pid = db.insert('prescricoes', { atendimento_id: id, modelo_id: p.modelo_id || null, observacoes: p.observacoes, criado_por: p.criado_por || userId });
      itens.forEach((i, ordem) => db.insert('prescricao_itens', { prescricao_id: pid, ordem, ...pick(i, ['item', 'apresentacao', 'posologia', 'orientacoes']) }));
    });
  }
}

/** Diferenças entre dois estados (para registrar campos alterados na auditoria). */
function diffEstado(antes, depois) {
  const campos = {};
  camposCabecalho.forEach((k) => { if (String(antes[k] ?? '') !== String(depois[k] ?? '')) campos[k] = { de: antes[k], para: depois[k] }; });
  const da = antes.dados || {}; const dd = depois.dados || {};
  new Set([...Object.keys(da), ...Object.keys(dd)]).forEach((k) => {
    if (JSON.stringify(da[k] ?? '') !== JSON.stringify(dd[k] ?? '')) campos[`dados.${k}`] = { de: da[k], para: dd[k] };
  });
  ['parametros', 'procedimentos', 'encaminhamentos', 'prescricoes'].forEach((k) => {
    const limpa = (arr) => JSON.stringify((arr || []).map((x) => { const { id, atendimento_id, prescricao_id, aferido_por_nome, profissional_nome, ...r } = x; if (r.itens) r.itens = r.itens.map(({ id: _i, prescricao_id: _p, ...ri }) => ri); return r; }));
    if (limpa(antes[k]) !== limpa(depois[k])) campos[k] = { de: '(lista anterior preservada na versão)', para: `${(depois[k] || []).length} item(ns)` };
  });
  return campos;
}

/** Aplica alterações de cabeçalho/dados/filhos. */
function aplicar(id, b, user) {
  const cab = pick(b, camposCabecalho);
  if (cab.forma === 'particular') cab.convenio_id = null;
  const set = { ...cab, atualizado_em: agora(), atualizado_por: user.id };
  if (b.dados) set.dados = b.dados;
  db.update('atendimentos', id, set);
  salvarFilhos(id, b, user.id);
}

function validarVeterinario(id) {
  const v = db.get('SELECT id, ativo FROM usuarios WHERE id = ?', id);
  if (!v || !v.ativo) throw new HttpError(400, 'Selecione um médico-veterinário ativo.');
}

/* ======================= LISTAGEM ======================= */
router.get('/atendimentos', exigir('clinico', 'visualizar'), h((req, res) => {
  const q = req.query;
  const esc = escopoAtendimentos(req.user, 'a');
  const w = [esc.sql]; const p = [...esc.params];
  if (q.q) { w.push('(a.numero LIKE ? OR an.nome LIKE ? OR t.nome LIKE ?)'); p.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
  if (q.status) { w.push('a.status = ?'); p.push(q.status); }
  if (q.tipo) { w.push('a.tipo = ?'); p.push(q.tipo); }
  if (q.veterinario_id) { w.push('a.veterinario_id = ?'); p.push(q.veterinario_id); }
  if (q.animal_id) { w.push('a.animal_id = ?'); p.push(q.animal_id); }
  if (q.de) { w.push('a.data >= ?'); p.push(q.de); }
  if (q.ate) { w.push('a.data <= ?'); p.push(q.ate); }
  res.json(db.all(`SELECT a.id, a.numero, a.data, a.hora, a.tipo, a.tipo_outro, a.forma, a.status, a.animal_id, a.tutor_id,
      an.nome animal, an.especie, t.nome tutor, u.nome veterinario
    FROM atendimentos a JOIN animais an ON an.id = a.animal_id JOIN tutores t ON t.id = a.tutor_id JOIN usuarios u ON u.id = a.veterinario_id
    WHERE ${w.join(' AND ')} ORDER BY a.data DESC, a.hora DESC, a.id DESC LIMIT 500`, ...p));
}));

/* ======================= CRIAÇÃO ======================= */
router.post('/atendimentos', exigir('clinico', 'criar'), h((req, res) => {
  const b = req.body || {};
  const animal = db.get('SELECT * FROM animais WHERE id = ?', b.animal_id);
  if (!animal) throw new HttpError(400, 'Selecione o animal.');
  const vetId = b.veterinario_id || req.user.id;
  validarVeterinario(vetId);
  if (!b.tipo) throw new HttpError(400, 'Informe o tipo de atendimento.');
  const id = db.transaction(() => {
    const numero = proximoNumero('atendimentos', 'AT');
    const vet = db.get('SELECT unidade_id FROM usuarios WHERE id = ?', vetId);
    const id = db.insert('atendimentos', {
      numero, animal_id: animal.id, tutor_id: animal.tutor_id, veterinario_id: vetId,
      unidade_id: b.unidade_id || vet.unidade_id || req.user.unidade_id,
      data: b.data || hoje(), hora: b.hora || agora().slice(11, 16), local: b.local, tipo: b.tipo, tipo_outro: b.tipo_outro,
      forma: b.forma || 'particular', convenio_id: b.forma === 'convenio' ? b.convenio_id : null,
      origem: b.origem, origem_outro: b.origem_outro, status: 'rascunho', dados: '{}',
      criado_por: req.user.id, atualizado_em: agora(), atualizado_por: req.user.id,
    });
    if (b.agenda_id) db.run("UPDATE agenda SET atendimento_id = ?, status = 'realizado' WHERE id = ?", id, b.agenda_id);
    return id;
  })();
  auditar(req, { acao: 'criar', modulo: 'clinico', entidade: 'atendimentos', entidade_id: id, campos: pick(b, ['animal_id', 'tipo', 'data']) });
  res.json({ id });
}));

/* ======================= LEITURA ======================= */
router.get('/atendimentos/:id', exigir('clinico', 'visualizar'), h((req, res) => {
  carregar(req, req.params.id);
  const a = estadoCompleto(req.params.id);
  a.animal = db.get('SELECT * FROM animais WHERE id = ?', a.animal_id);
  const t = db.get('SELECT id, nome, cpf, email, data_nascimento, logradouro, numero, complemento, bairro, cidade, uf, cep, contato2_nome, contato2_telefone, contato2_relacao FROM tutores WHERE id = ?', a.tutor_id);
  t.telefones = db.all('SELECT numero, tipo, recado, contato_recado FROM tutor_telefones WHERE tutor_id = ?', t.id);
  if (!pode(req.user, 'dados_sensiveis', 'visualizar')) {
    ['cpf', 'email', 'logradouro', 'numero', 'complemento', 'bairro', 'cep', 'contato2_telefone'].forEach((k) => t[k] && (t[k] = '•••'));
    t.telefones = t.telefones.map((f) => ({ ...f, numero: '•••' }));
  }
  a.tutor = t;
  a.versoes = db.all(`SELECT v.id, v.versao, v.justificativa, v.corrigido_em, u.nome corrigido_por_nome
    FROM atendimento_versoes v JOIN usuarios u ON u.id = v.corrigido_por WHERE v.atendimento_id = ? ORDER BY v.versao DESC`, a.id);
  // Histórico anterior do animal para consulta rápida (sem cópia automática)
  const esc = escopoAtendimentos(req.user, 'x');
  a.anteriores = db.all(`SELECT x.id, x.numero, x.data, x.tipo, x.status, x.dados, u.nome veterinario
    FROM atendimentos x JOIN usuarios u ON u.id = x.veterinario_id
    WHERE x.animal_id = ? AND x.id <> ? AND x.status <> 'cancelado' AND ${esc.sql}
    ORDER BY x.data DESC, x.id DESC LIMIT 20`, a.animal_id, a.id, ...esc.params).map((x) => ({ ...x, dados: JSON.parse(x.dados || '{}') }));
  a.parametros_anteriores = db.all(`SELECT p.nome, p.valor, p.unidade, x.data, x.numero FROM atendimento_parametros p
    JOIN atendimentos x ON x.id = p.atendimento_id
    WHERE x.animal_id = ? AND x.id <> ? AND p.removido = 0 AND x.status <> 'cancelado' AND ${esc.sql}
    ORDER BY x.data DESC, p.id`, a.animal_id, a.id, ...esc.params);
  a.lancamentos = pode(req.user, 'financeiro', 'visualizar')
    ? db.all('SELECT id, numero, data, total, status FROM lancamentos WHERE atendimento_id = ? ORDER BY id', a.id) : null;
  a.movimentacoes = pode(req.user, 'estoque', 'visualizar')
    ? db.all(`SELECT m.id, m.quantidade, m.data, m.motivo, p.nome produto, p.unidade_medida, l.lote FROM movimentacoes m
        JOIN produtos p ON p.id = m.produto_id LEFT JOIN lotes l ON l.id = m.lote_id WHERE m.atendimento_id = ? ORDER BY m.id`, a.id) : null;
  a.permissoes = {
    editar: pode(req.user, 'clinico', 'editar'), corrigir: pode(req.user, 'clinico', 'corrigir'),
    excluir: pode(req.user, 'clinico', 'excluir'), imprimir: pode(req.user, 'clinico', 'imprimir'), exportar: pode(req.user, 'clinico', 'exportar'),
  };
  res.json(a);
}));

router.get('/atendimentos/:id/versoes/:versaoId', exigir('clinico', 'visualizar'), h((req, res) => {
  carregar(req, req.params.id);
  const v = db.get('SELECT * FROM atendimento_versoes WHERE id = ? AND atendimento_id = ?', req.params.versaoId, req.params.id);
  if (!v) throw new HttpError(404, 'Versão não encontrada.');
  res.json({ ...v, snapshot: JSON.parse(v.snapshot) });
}));

/* ======================= EDIÇÃO (rascunho / em andamento) ======================= */
router.put('/atendimentos/:id', exigir('clinico', 'editar'), h((req, res) => {
  const a = carregar(req, req.params.id);
  if (a.status === 'concluido') throw new HttpError(409, 'Atendimento concluído: use a correção com justificativa.');
  if (a.status === 'cancelado') throw new HttpError(409, 'Atendimento cancelado não pode ser editado.');
  const b = req.body || {};
  if (b.veterinario_id && Number(b.veterinario_id) !== a.veterinario_id) validarVeterinario(b.veterinario_id);
  const antes = estadoCompleto(a.id);
  db.transaction(() => {
    aplicar(a.id, b, req.user);
    if (b.status === 'em_andamento' && a.status === 'rascunho') db.run("UPDATE atendimentos SET status = 'em_andamento' WHERE id = ?", a.id);
  })();
  const depois = estadoCompleto(a.id);
  const campos = diffEstado(antes, depois);
  if (Object.keys(campos).length) {
    auditar(req, { acao: 'editar', modulo: 'clinico', entidade: 'atendimentos', entidade_id: a.id, campos, detalhes: b._autosave ? 'Salvamento automático' : null });
  }
  res.json({ ok: true, atualizado_em: depois.atualizado_em, status: depois.status });
}));

/* ======================= CONCLUSÃO ======================= */
router.post('/atendimentos/:id/concluir', exigir('clinico', 'editar'), h((req, res) => {
  const a = carregar(req, req.params.id);
  if (!['rascunho', 'em_andamento'].includes(a.status)) throw new HttpError(409, 'Somente atendimentos em aberto podem ser concluídos.');
  const cfg = getConfig('prontuario');
  const dados = JSON.parse(a.dados || '{}');
  const vazio = (k) => {
    if (k === 'retorno') return !dados.retorno_data && !dados.retorno_intervalo;
    const v = dados[k];
    return Array.isArray(v) ? !v.filter(Boolean).length : v === undefined || v === null || v === '' || v === false;
  };
  const faltando = (cfg.campos_obrigatorios_conclusao || []).filter(vazio).map((k) => CAMPOS_PRONTUARIO[k] || k);
  if (cfg.exigir_assinatura_responsavel && !db.get("SELECT 1 FROM assinaturas WHERE atendimento_id = ? AND papel = 'responsavel'", a.id)) {
    faltando.push('Assinatura/ciência do responsável');
  }
  if (faltando.length) throw new HttpError(400, 'Campos exigidos para concluir: ' + faltando.join(', ') + '.', { faltando });
  db.run(`UPDATE atendimentos SET status = 'concluido', concluido_em = datetime('now','localtime'), concluido_por = ? WHERE id = ?`, req.user.id, a.id);
  if (!db.get("SELECT 1 FROM assinaturas WHERE atendimento_id = ? AND papel = 'veterinario'", a.id)) {
    // registro mínimo de ciência do profissional que concluiu
    db.insert('assinaturas', { atendimento_id: a.id, papel: 'veterinario', modo: 'ciencia', nome: req.user.nome, registrado_por: req.user.id });
  }
  auditar(req, { acao: 'concluir', modulo: 'clinico', entidade: 'atendimentos', entidade_id: a.id });
  res.json({ ok: true });
}));

/* ======================= CORREÇÃO (prontuário concluído) ======================= */
router.post('/atendimentos/:id/corrigir', exigir('clinico', 'corrigir'), h((req, res) => {
  const a = carregar(req, req.params.id);
  if (a.status !== 'concluido') throw new HttpError(409, 'Correção é usada apenas em atendimentos concluídos.');
  const b = req.body || {};
  if (!b.justificativa?.trim()) throw new HttpError(400, 'A justificativa da correção é obrigatória.');
  const antes = estadoCompleto(a.id);
  db.transaction(() => {
    db.insert('atendimento_versoes', { atendimento_id: a.id, versao: a.versao, snapshot: antes, justificativa: b.justificativa, corrigido_por: req.user.id });
    aplicar(a.id, b, req.user);
    db.run('UPDATE atendimentos SET versao = versao + 1 WHERE id = ?', a.id);
  })();
  const depois = estadoCompleto(a.id);
  auditar(req, { acao: 'corrigir', modulo: 'clinico', entidade: 'atendimentos', entidade_id: a.id, campos: diffEstado(antes, depois), justificativa: b.justificativa, detalhes: `Versão ${a.versao} preservada; versão atual ${a.versao + 1}` });
  res.json({ ok: true, versao: a.versao + 1 });
}));

/* ======================= CANCELAMENTO ======================= */
router.post('/atendimentos/:id/cancelar', exigir('clinico', 'excluir'), h((req, res) => {
  const a = carregar(req, req.params.id);
  if (a.status === 'cancelado') throw new HttpError(409, 'Atendimento já cancelado.');
  if (!req.body?.motivo?.trim()) throw new HttpError(400, 'Informe o motivo do cancelamento.');
  if (a.status === 'concluido' && !pode(req.user, 'clinico', 'corrigir')) throw negar(req, 'clinico', 'Cancelar atendimento concluído exige permissão de correção.');
  db.run(`UPDATE atendimentos SET status = 'cancelado', cancelado_em = datetime('now','localtime'), cancelado_por = ?, cancelado_motivo = ? WHERE id = ?`,
    req.user.id, req.body.motivo, a.id);
  auditar(req, { acao: 'excluir', modulo: 'clinico', entidade: 'atendimentos', entidade_id: a.id, justificativa: req.body.motivo, detalhes: `Atendimento cancelado (status anterior: ${a.status})` });
  res.json({ ok: true });
}));

/* ======================= ASSINATURAS / CIÊNCIA ======================= */
router.post('/atendimentos/:id/assinaturas', exigir('clinico', 'editar'), h((req, res) => {
  const a = carregar(req, req.params.id);
  if (a.status === 'cancelado') throw new HttpError(409, 'Atendimento cancelado.');
  const b = req.body || {};
  if (!['veterinario', 'responsavel'].includes(b.papel)) throw new HttpError(400, 'Papel inválido.');
  if (!['tela', 'digitalizada', 'eletronica', 'ciencia'].includes(b.modo)) throw new HttpError(400, 'Forma de assinatura inválida.');
  if (['tela', 'digitalizada'].includes(b.modo) && !b.imagem) throw new HttpError(400, 'Assinatura não capturada.');
  if (b.papel === 'veterinario' && a.veterinario_id !== req.user.id) throw new HttpError(403, 'Somente o médico-veterinário responsável assina pelo profissional.');
  const id = db.insert('assinaturas', { atendimento_id: a.id, papel: b.papel, modo: b.modo, nome: b.nome || (b.papel === 'veterinario' ? req.user.nome : null), imagem: b.imagem, registrado_por: req.user.id });
  auditar(req, { acao: 'criar', modulo: 'clinico', entidade: 'assinaturas', entidade_id: id, detalhes: `Assinatura/ciência (${b.papel}, ${b.modo}) no atendimento ${a.numero}` });
  res.json({ id });
}));

/* ======================= IMPRESSÃO / EXPORTAÇÃO ======================= */
router.post('/atendimentos/:id/registrar-saida', exigir('clinico', 'visualizar'), h((req, res) => {
  const a = carregar(req, req.params.id);
  const acao = req.body?.acao === 'exportar' ? 'exportar' : 'imprimir';
  if (!pode(req.user, 'clinico', acao)) throw negar(req, 'clinico', `Seu perfil não tem permissão para ${acao}.`);
  auditar(req, { acao, modulo: 'clinico', entidade: 'atendimentos', entidade_id: a.id, detalhes: `${req.body?.documento || 'prontuário'} — ${a.numero}` });
  res.json({ ok: true, por: req.user.nome, em: agora() });
}));

/* ======================= EXAMES ======================= */
const camposExame = ['tipo', 'data_solicitacao', 'solicitante_id', 'laboratorio', 'status', 'data_realizacao', 'resultado_texto', 'conclusao'];

router.post('/atendimentos/:id/exames', exigir('clinico', 'editar'), h((req, res) => {
  const a = carregar(req, req.params.id);
  if (a.status === 'cancelado') throw new HttpError(409, 'Atendimento cancelado.');
  const b = req.body || {};
  if (!b.tipo) throw new HttpError(400, 'Informe o tipo de exame.');
  const id = db.insert('exames', { ...pick(b, camposExame), atendimento_id: a.id, animal_id: a.animal_id,
    solicitante_id: b.solicitante_id || req.user.id, data_solicitacao: b.data_solicitacao || hoje(), criado_por: req.user.id });
  auditar(req, { acao: 'criar', modulo: 'clinico', entidade: 'exames', entidade_id: id, campos: pick(b, camposExame) });
  res.json({ id });
}));

router.put('/exames/:id', exigir('clinico', 'editar'), h((req, res) => {
  const e = db.get('SELECT * FROM exames WHERE id = ?', req.params.id);
  if (!e) throw new HttpError(404, 'Exame não encontrado.');
  if (e.atendimento_id) carregar(req, e.atendimento_id);
  const diff = db.update('exames', e.id, pick(req.body, camposExame));
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'clinico', entidade: 'exames', entidade_id: e.id, campos: diff });
  res.json({ ok: true });
}));

router.post('/exames/:id/remover', exigir('clinico', 'excluir'), h((req, res) => {
  const e = db.get('SELECT * FROM exames WHERE id = ?', req.params.id);
  if (!e) throw new HttpError(404, 'Exame não encontrado.');
  if (e.atendimento_id) carregar(req, e.atendimento_id);
  if (!req.body?.motivo) throw new HttpError(400, 'Informe o motivo.');
  db.run('UPDATE exames SET removido = 1 WHERE id = ?', e.id);
  auditar(req, { acao: 'excluir', modulo: 'clinico', entidade: 'exames', entidade_id: e.id, justificativa: req.body.motivo });
  res.json({ ok: true });
}));

/* ======================= ANEXOS ======================= */
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 200 * 1024 * 1024 },
});

router.post('/anexos', exigir('clinico', 'criar'), upload.single('arquivo'), h((req, res) => {
  const f = req.file;
  if (!f) throw new HttpError(400, 'Selecione um arquivo.');
  const cfg = getConfig('anexos');
  const remover = () => fs.unlink(f.path, () => {});
  if (cfg.tipos_permitidos?.length && !cfg.tipos_permitidos.includes(f.mimetype)) { remover(); throw new HttpError(400, `Tipo de arquivo não permitido (${f.mimetype}).`); }
  if (f.size > cfg.tamanho_max_mb * 1024 * 1024) { remover(); throw new HttpError(400, `Arquivo maior que ${cfg.tamanho_max_mb} MB.`); }
  const b = req.body;
  let animalId = b.animal_id || null;
  if (b.atendimento_id) {
    const a = carregar(req, b.atendimento_id);
    if (a.status === 'cancelado') { remover(); throw new HttpError(409, 'Atendimento cancelado.'); }
    animalId = a.animal_id;
  }
  const id = db.insert('anexos', {
    atendimento_id: b.atendimento_id || null, animal_id: animalId, exame_id: b.exame_id || null,
    nome_original: Buffer.from(f.originalname, 'latin1').toString('utf8'), arquivo: f.filename, mime: f.mimetype, tamanho: f.size,
    descricao: b.descricao, enviado_por: req.user.id,
  });
  auditar(req, { acao: 'criar', modulo: 'clinico', entidade: 'anexos', entidade_id: id, detalhes: `${f.originalname} (${f.size} bytes)` });
  res.json({ id });
}));

router.get('/anexos/:id/arquivo', exigir('clinico', 'visualizar'), h((req, res) => {
  const x = db.get('SELECT * FROM anexos WHERE id = ?', req.params.id);
  if (!x || x.removido_em) throw new HttpError(404, 'Anexo não encontrado.');
  if (x.atendimento_id) carregar(req, x.atendimento_id);
  if (req.query.download) {
    if (!pode(req.user, 'clinico', 'exportar')) throw negar(req, 'clinico', 'Seu perfil não tem permissão para exportar.');
    auditar(req, { acao: 'exportar', modulo: 'clinico', entidade: 'anexos', entidade_id: x.id, detalhes: x.nome_original });
    return res.download(path.join(UPLOAD_DIR, x.arquivo), x.nome_original);
  }
  res.setHeader('Content-Type', x.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(x.nome_original)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(UPLOAD_DIR, x.arquivo));
}));

router.post('/anexos/:id/remover', exigir('clinico', 'excluir'), h((req, res) => {
  const x = db.get('SELECT * FROM anexos WHERE id = ?', req.params.id);
  if (!x || x.removido_em) throw new HttpError(404, 'Anexo não encontrado.');
  if (x.atendimento_id) carregar(req, x.atendimento_id);
  if (!req.body?.motivo?.trim()) throw new HttpError(400, 'Informe o motivo da remoção.');
  // Remoção lógica: o arquivo é preservado para fins de auditoria
  db.run("UPDATE anexos SET removido_em = datetime('now','localtime'), removido_por = ?, removido_motivo = ? WHERE id = ?", req.user.id, req.body.motivo, x.id);
  auditar(req, { acao: 'excluir', modulo: 'clinico', entidade: 'anexos', entidade_id: x.id, justificativa: req.body.motivo, detalhes: x.nome_original });
  res.json({ ok: true });
}));

module.exports = router;
