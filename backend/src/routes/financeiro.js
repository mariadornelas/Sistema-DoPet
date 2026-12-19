/** Módulo financeiro — item 5. Não define preços nem fórmulas: valores vêm do usuário/catálogo da clínica. */
const router = require('express').Router();
const db = require('../db');
const { h, pick, proximoNumero, hoje, toCSV, round2 } = require('../util');
const { auditar } = require('../services/audit');
const { getConfig } = require('../services/config');
const S = require('../services/security');
const { HttpError, exigir, pode, negar, carregarPermissoes, podeVerAtendimento } = require('../middleware/auth');

/* ======================= CATÁLOGO ======================= */
router.get('/catalogo', exigir('financeiro', 'visualizar'), h((req, res) => {
  const w = ['1=1']; const p = [];
  if (req.query.ativos) w.push('c.ativo = 1');
  if (req.query.tipo) { w.push('c.tipo = ?'); p.push(req.query.tipo); }
  res.json(db.all(`SELECT c.*, pr.nome produto_nome FROM catalogo c LEFT JOIN produtos pr ON pr.id = c.produto_id WHERE ${w.join(' AND ')} ORDER BY c.tipo, c.nome`, ...p));
}));
const camposCatalogo = ['tipo', 'nome', 'codigo', 'valor', 'produto_id', 'ativo'];
router.post('/catalogo', exigir('financeiro', 'criar'), h((req, res) => {
  const b = pick(req.body, camposCatalogo);
  if (!b.nome || !b.tipo) throw new HttpError(400, 'Informe tipo e nome.');
  const id = db.insert('catalogo', b);
  auditar(req, { acao: 'criar', modulo: 'financeiro', entidade: 'catalogo', entidade_id: id, campos: b });
  res.json({ id });
}));
router.put('/catalogo/:id', exigir('financeiro', 'editar'), h((req, res) => {
  const diff = db.update('catalogo', req.params.id, pick(req.body, camposCatalogo));
  if (diff === null) throw new HttpError(404, 'Item não encontrado.');
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'financeiro', entidade: 'catalogo', entidade_id: req.params.id, campos: diff });
  res.json({ ok: true });
}));

/* ======================= CÁLCULOS (somente aritmética dos valores informados) ======================= */
function aplicarDesconto(base, tipo, valor) {
  if (!tipo || !valor) return 0;
  const d = tipo === 'percentual' ? base * (Number(valor) / 100) : Number(valor);
  return Math.min(round2(d), base);
}

function calcular(b) {
  let bruto = 0;
  const itens = (b.itens || []).filter((i) => i.descricao).map((i) => {
    const qtd = Number(i.quantidade) || 0;
    const vu = Number(i.valor_unitario) || 0;
    const base = round2(qtd * vu);
    bruto += base;
    const desc = aplicarDesconto(base, i.desconto_tipo, i.desconto_valor);
    return { ...i, quantidade: qtd, valor_unitario: vu, total: round2(base - desc), _desc: desc };
  });
  const subtotal = round2(itens.reduce((s, i) => s + i.total, 0));
  const descTotal = aplicarDesconto(subtotal, b.desconto_tipo, b.desconto_valor);
  const total = round2(subtotal - descTotal);
  const percentualDesconto = bruto > 0 ? round2(((bruto - total) / bruto) * 100) : 0;
  return { itens, subtotal, total, bruto: round2(bruto), percentualDesconto, temDesconto: bruto - total > 0.001 };
}

/** Verifica limite de desconto do perfil e, se excedido, autorização de perfil superior (item 5.2). */
function verificarDesconto(req, calc, b) {
  if (!calc.temDesconto) return null;
  const cfg = getConfig('financeiro');
  const temJust = b.desconto_justificativa || calc.itens.some((i) => i._desc > 0 && i.desconto_justificativa);
  if (cfg.exigir_justificativa_desconto && !temJust) throw new HttpError(400, 'Informe a justificativa do desconto.');
  const limite = req.user.limiteDesconto;
  if (limite === null || calc.percentualDesconto <= limite) return null;
  const aut = b.autorizador || {};
  if (!aut.usuario || !aut.senha) {
    throw new HttpError(403, `Desconto de ${calc.percentualDesconto}% acima do limite do seu perfil (${limite}%). É necessária autorização de perfil superior.`, { requer_autorizacao: true, percentual: calc.percentualDesconto, limite });
  }
  const u = db.get('SELECT * FROM usuarios WHERE (email = ? OR login = ?) AND ativo = 1', aut.usuario, aut.usuario);
  if (!u || !S.verificarSenha(aut.senha, u.senha_hash)) {
    auditar(req, { acao: 'acesso_negado', modulo: 'financeiro', detalhes: 'Autorização de desconto com credenciais inválidas' });
    throw new HttpError(403, 'Credenciais do autorizador inválidas.', { requer_autorizacao: true });
  }
  const pa = carregarPermissoes(u.id);
  if (pa.limiteDesconto !== null && pa.limiteDesconto < calc.percentualDesconto) {
    throw new HttpError(403, `O autorizador também não possui limite suficiente (${pa.limiteDesconto}%).`, { requer_autorizacao: true });
  }
  return u.id;
}

function totaisLancamento(id) {
  const l = db.get('SELECT total, status FROM lancamentos WHERE id = ?', id);
  const recebido = round2(db.get('SELECT COALESCE(SUM(valor),0) s FROM pagamentos WHERE lancamento_id = ? AND estornado_em IS NULL', id).s);
  const pendente = ['cancelado', 'baixado'].includes(l.status) ? 0 : round2(Math.max(l.total - recebido, 0));
  return { faturado: l.status === 'cancelado' ? 0 : l.total, recebido, pendente };
}

function atualizarStatus(id) {
  const l = db.get('SELECT status FROM lancamentos WHERE id = ?', id);
  if (['cancelado', 'baixado'].includes(l.status)) return;
  const t = totaisLancamento(id);
  db.run('UPDATE lancamentos SET status = ? WHERE id = ?', t.pendente <= 0.001 ? 'quitado' : 'aberto', id);
}

function gravarItens(lancId, calc, userId) {
  db.run('DELETE FROM lancamento_itens WHERE lancamento_id = ?', lancId);
  calc.itens.forEach((i) => {
    const cat = i.catalogo_id ? db.get('SELECT valor FROM catalogo WHERE id = ?', i.catalogo_id) : null;
    const alterado = cat && cat.valor != null && Number(cat.valor) !== Number(i.valor_unitario);
    db.insert('lancamento_itens', {
      lancamento_id: lancId, catalogo_id: i.catalogo_id || null, tipo: i.tipo || 'servico', descricao: i.descricao,
      quantidade: i.quantidade, valor_unitario: i.valor_unitario, valor_catalogo: cat?.valor ?? null,
      valor_alterado_por: alterado ? userId : null,
      desconto_tipo: i._desc > 0 ? i.desconto_tipo : null, desconto_valor: i._desc > 0 ? i.desconto_valor : null,
      desconto_justificativa: i._desc > 0 ? i.desconto_justificativa : null, desconto_por: i._desc > 0 ? userId : null,
      total: i.total, observacoes: i.observacoes,
    });
  });
}

/* ======================= LANÇAMENTOS ======================= */
const camposLanc = ['data', 'atendimento_id', 'animal_id', 'tutor_id', 'profissional_id', 'tipo_atendimento', 'forma', 'convenio_id', 'observacoes'];

function filtros(q, alias = 'l') {
  const w = ['1=1']; const p = [];
  const add = (cond, v) => { w.push(cond); p.push(v); };
  if (q.de) add(`${alias}.data >= ?`, q.de);
  if (q.ate) add(`${alias}.data <= ?`, q.ate);
  if (q.profissional_id) add(`${alias}.profissional_id = ?`, q.profissional_id);
  if (q.tipo_atendimento) add(`${alias}.tipo_atendimento = ?`, q.tipo_atendimento);
  if (q.forma) add(`${alias}.forma = ?`, q.forma);
  if (q.convenio_id) add(`${alias}.convenio_id = ?`, q.convenio_id);
  if (q.tutor_id) add(`${alias}.tutor_id = ?`, q.tutor_id);
  if (q.animal_id) add(`${alias}.animal_id = ?`, q.animal_id);
  if (q.atendimento_id) add(`${alias}.atendimento_id = ?`, q.atendimento_id);
  if (q.forma_pagamento_id) add(`EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.lancamento_id = ${alias}.id AND pg.estornado_em IS NULL AND pg.forma_pagamento_id = ?)`, q.forma_pagamento_id);
  if (q.situacao === 'cancelado') w.push(`${alias}.status = 'cancelado'`);
  else if (q.situacao === 'pendente') w.push(`${alias}.status = 'aberto'`);
  else if (q.situacao === 'recebido') w.push(`EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.lancamento_id = ${alias}.id AND pg.estornado_em IS NULL)`);
  else if (q.situacao === 'faturado') w.push(`${alias}.status <> 'cancelado'`);
  else if (q.situacao === 'baixado') w.push(`${alias}.status = 'baixado'`);
  if (q.q) { w.push(`(${alias}.numero LIKE ? OR t.nome LIKE ? OR an.nome LIKE ?)`); p.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
  return { where: w.join(' AND '), params: p };
}

const SQL_LANC = `SELECT l.*, t.nome tutor, an.nome animal, u.nome profissional, c.nome convenio, at.numero atendimento_numero,
    COALESCE((SELECT SUM(valor) FROM pagamentos pg WHERE pg.lancamento_id = l.id AND pg.estornado_em IS NULL), 0) recebido
  FROM lancamentos l LEFT JOIN tutores t ON t.id = l.tutor_id LEFT JOIN animais an ON an.id = l.animal_id
  LEFT JOIN usuarios u ON u.id = l.profissional_id LEFT JOIN convenios c ON c.id = l.convenio_id
  LEFT JOIN atendimentos at ON at.id = l.atendimento_id`;

function enriquecer(r) {
  r.recebido = round2(r.recebido);
  r.faturado = r.status === 'cancelado' ? 0 : r.total;
  r.pendente = ['cancelado', 'baixado'].includes(r.status) ? 0 : round2(Math.max(r.total - r.recebido, 0));
  return r;
}

/** Resumo com os três números separados: faturado, recebido, pendente (item 5.5). */
function resumo(q) {
  const f = filtros({ ...q, situacao: undefined });
  const base = `FROM lancamentos l LEFT JOIN tutores t ON t.id = l.tutor_id LEFT JOIN animais an ON an.id = l.animal_id WHERE ${f.where}`;
  const faturado = db.get(`SELECT COALESCE(SUM(l.total),0) s, COUNT(*) n ${base} AND l.status <> 'cancelado'`, ...f.params);
  const cancelado = db.get(`SELECT COALESCE(SUM(l.total),0) s, COUNT(*) n ${base} AND l.status = 'cancelado'`, ...f.params);
  const pend = db.get(`SELECT COALESCE(SUM(l.total - COALESCE((SELECT SUM(valor) FROM pagamentos pg WHERE pg.lancamento_id = l.id AND pg.estornado_em IS NULL),0)),0) s, COUNT(*) n
    ${base} AND l.status = 'aberto'`, ...f.params);
  const baixado = db.get(`SELECT COALESCE(SUM(l.total - COALESCE((SELECT SUM(valor) FROM pagamentos pg WHERE pg.lancamento_id = l.id AND pg.estornado_em IS NULL),0)),0) s, COUNT(*) n
    ${base} AND l.status = 'baixado'`, ...f.params);
  // Recebido: pagamentos registrados NO PERÍODO, independentemente da data do lançamento
  const fr = filtros({ ...q, de: undefined, ate: undefined, situacao: undefined });
  const wp = ['pg.estornado_em IS NULL']; const pp = [];
  if (q.de) { wp.push('pg.data >= ?'); pp.push(q.de); }
  if (q.ate) { wp.push('pg.data <= ?'); pp.push(q.ate); }
  if (q.forma_pagamento_id) { wp.push('pg.forma_pagamento_id = ?'); pp.push(q.forma_pagamento_id); }
  const recebido = db.get(`SELECT COALESCE(SUM(pg.valor),0) s, COUNT(*) n FROM pagamentos pg JOIN lancamentos l ON l.id = pg.lancamento_id
    LEFT JOIN tutores t ON t.id = l.tutor_id LEFT JOIN animais an ON an.id = l.animal_id
    WHERE ${wp.join(' AND ')} AND ${fr.where}`, ...pp, ...fr.params);
  return {
    faturado: round2(faturado.s), qtd_lancamentos: faturado.n,
    recebido: round2(recebido.s), qtd_pagamentos: recebido.n,
    pendente: round2(pend.s), qtd_pendentes: pend.n,
    cancelado: round2(cancelado.s), qtd_cancelados: cancelado.n,
    baixado_sem_recebimento: round2(baixado.s),
  };
}

router.get('/lancamentos', exigir('financeiro', 'visualizar'), h((req, res) => {
  const f = filtros(req.query);
  const rows = db.all(`${SQL_LANC} WHERE ${f.where} ORDER BY l.data DESC, l.id DESC LIMIT 1000`, ...f.params).map(enriquecer);
  res.json({ rows, resumo: resumo(req.query) });
}));

router.get('/lancamentos/:id', exigir('financeiro', 'visualizar'), h((req, res) => {
  const l = db.get(`${SQL_LANC} WHERE l.id = ?`, req.params.id);
  if (!l) throw new HttpError(404, 'Lançamento não encontrado.');
  enriquecer(l);
  l.itens = db.all(`SELECT i.*, u.nome valor_alterado_por_nome, d.nome desconto_por_nome FROM lancamento_itens i
    LEFT JOIN usuarios u ON u.id = i.valor_alterado_por LEFT JOIN usuarios d ON d.id = i.desconto_por WHERE i.lancamento_id = ? ORDER BY i.id`, l.id);
  l.pagamentos = db.all(`SELECT p.*, f.nome forma, u.nome registrado_por_nome, e.nome estornado_por_nome FROM pagamentos p
    LEFT JOIN formas_pagamento f ON f.id = p.forma_pagamento_id JOIN usuarios u ON u.id = p.registrado_por
    LEFT JOIN usuarios e ON e.id = p.estornado_por WHERE p.lancamento_id = ? ORDER BY p.id`, l.id);
  const nomes = (id) => (id ? db.get('SELECT nome FROM usuarios WHERE id = ?', id)?.nome : null);
  l.desconto_por_nome = nomes(l.desconto_por); l.desconto_autorizado_por_nome = nomes(l.desconto_autorizado_por);
  l.cancelado_por_nome = nomes(l.cancelado_por); l.baixa_por_nome = nomes(l.baixa_por); l.criado_por_nome = nomes(l.criado_por);
  l.historico = db.all("SELECT * FROM auditoria WHERE entidade IN ('lancamentos','pagamentos') AND (entidade_id = ? OR detalhes LIKE ?) ORDER BY id DESC", String(l.id), `%${l.numero}%`);
  res.json(l);
}));

/** Cria lançamento (avulso ou a partir de atendimento — sempre por ação explícita do usuário). */
router.post('/lancamentos', exigir('financeiro', 'criar'), h((req, res) => {
  const b = req.body || {};
  const dados = pick(b, camposLanc);
  if (b.atendimento_id) {
    const a = db.get('SELECT * FROM atendimentos WHERE id = ?', b.atendimento_id);
    if (!a) throw new HttpError(400, 'Atendimento não encontrado.');
    if (!podeVerAtendimento(req.user, a)) throw negar(req, 'financeiro', 'Atendimento fora do seu escopo.');
    Object.assign(dados, {
      animal_id: a.animal_id, tutor_id: a.tutor_id, profissional_id: dados.profissional_id || a.veterinario_id,
      tipo_atendimento: a.tipo, forma: dados.forma || a.forma, convenio_id: dados.convenio_id ?? a.convenio_id,
    });
  }
  if (dados.animal_id && !dados.tutor_id) dados.tutor_id = db.get('SELECT tutor_id FROM animais WHERE id = ?', dados.animal_id)?.tutor_id;
  const calc = calcular(b);
  if (!calc.itens.length) throw new HttpError(400, 'Inclua ao menos um item.');
  const autorizador = verificarDesconto(req, calc, b);
  const temDescTotal = !!(b.desconto_tipo && Number(b.desconto_valor));
  const id = db.transaction(() => {
    const id = db.insert('lancamentos', {
      ...dados, numero: proximoNumero('lancamentos', 'LC'), data: dados.data || hoje(),
      forma: dados.forma || 'particular', convenio_id: dados.forma === 'convenio' ? dados.convenio_id : null,
      desconto_tipo: temDescTotal ? b.desconto_tipo : null, desconto_valor: temDescTotal ? b.desconto_valor : null,
      desconto_justificativa: calc.temDesconto ? b.desconto_justificativa : null,
      desconto_por: calc.temDesconto ? req.user.id : null, desconto_em: calc.temDesconto ? db.get("SELECT datetime('now','localtime') d").d : null,
      desconto_autorizado_por: autorizador, subtotal: calc.subtotal, total: calc.total, status: 'aberto', criado_por: req.user.id,
    });
    gravarItens(id, calc, req.user.id);
    atualizarStatus(id);
    return id;
  })();
  auditar(req, { acao: 'criar', modulo: 'financeiro', entidade: 'lancamentos', entidade_id: id,
    campos: { total: calc.total, itens: calc.itens.length, desconto_percentual: calc.percentualDesconto },
    justificativa: calc.temDesconto ? b.desconto_justificativa : null,
    detalhes: autorizador ? `Desconto autorizado pelo usuário #${autorizador}` : null });
  res.json({ id });
}));

/** Edição só enquanto não houver pagamento registrado. */
router.put('/lancamentos/:id', exigir('financeiro', 'editar'), h((req, res) => {
  const l = db.get('SELECT * FROM lancamentos WHERE id = ?', req.params.id);
  if (!l) throw new HttpError(404, 'Lançamento não encontrado.');
  if (l.status !== 'aberto') throw new HttpError(409, 'Somente lançamentos em aberto podem ser editados.');
  if (db.get('SELECT 1 FROM pagamentos WHERE lancamento_id = ? AND estornado_em IS NULL', l.id)) throw new HttpError(409, 'Há pagamentos registrados; estorne-os ou cancele o lançamento.');
  const b = req.body || {};
  const calc = calcular(b);
  if (!calc.itens.length) throw new HttpError(400, 'Inclua ao menos um item.');
  const autorizador = verificarDesconto(req, calc, b);
  const temDescTotal = !!(b.desconto_tipo && Number(b.desconto_valor));
  const antesItens = db.all('SELECT descricao, quantidade, valor_unitario, total FROM lancamento_itens WHERE lancamento_id = ?', l.id);
  const diff = db.transaction(() => {
    const d = db.update('lancamentos', l.id, {
      ...pick(b, ['data', 'profissional_id', 'forma', 'convenio_id', 'observacoes']),
      desconto_tipo: temDescTotal ? b.desconto_tipo : null, desconto_valor: temDescTotal ? b.desconto_valor : null,
      desconto_justificativa: calc.temDesconto ? b.desconto_justificativa : null,
      desconto_por: calc.temDesconto ? req.user.id : null, desconto_autorizado_por: autorizador,
      subtotal: calc.subtotal, total: calc.total,
    });
    gravarItens(l.id, calc, req.user.id);
    return d;
  })();
  diff.itens = { de: antesItens, para: calc.itens.map(({ descricao, quantidade, valor_unitario, total }) => ({ descricao, quantidade, valor_unitario, total })) };
  auditar(req, { acao: 'editar', modulo: 'financeiro', entidade: 'lancamentos', entidade_id: l.id, campos: diff, justificativa: b.desconto_justificativa });
  res.json({ ok: true });
}));

router.post('/lancamentos/:id/pagamentos', exigir('financeiro', 'criar'), h((req, res) => {
  const l = db.get('SELECT * FROM lancamentos WHERE id = ?', req.params.id);
  if (!l) throw new HttpError(404, 'Lançamento não encontrado.');
  if (l.status !== 'aberto') throw new HttpError(409, 'Este lançamento não está em aberto.');
  const b = req.body || {};
  const valor = round2(b.valor);
  if (!(valor > 0)) throw new HttpError(400, 'Informe o valor recebido.');
  if (!b.forma_pagamento_id) throw new HttpError(400, 'Informe a forma de pagamento.');
  const t = totaisLancamento(l.id);
  if (valor > t.pendente + 0.001) throw new HttpError(400, `Valor maior que o saldo pendente (${t.pendente.toFixed(2)}).`);
  const id = db.insert('pagamentos', { lancamento_id: l.id, data: b.data || hoje(), valor, forma_pagamento_id: b.forma_pagamento_id, observacao: b.observacao, registrado_por: req.user.id });
  atualizarStatus(l.id);
  auditar(req, { acao: 'criar', modulo: 'financeiro', entidade: 'pagamentos', entidade_id: id, campos: { valor, forma_pagamento_id: b.forma_pagamento_id, data: b.data }, detalhes: `Pagamento no lançamento ${l.numero}` });
  res.json({ id });
}));

router.post('/pagamentos/:id/estornar', exigir('financeiro', 'corrigir'), h((req, res) => {
  const p = db.get('SELECT p.*, l.numero FROM pagamentos p JOIN lancamentos l ON l.id = p.lancamento_id WHERE p.id = ?', req.params.id);
  if (!p) throw new HttpError(404, 'Pagamento não encontrado.');
  if (p.estornado_em) throw new HttpError(409, 'Pagamento já estornado.');
  if (!req.body?.motivo?.trim()) throw new HttpError(400, 'Informe o motivo do estorno.');
  db.run("UPDATE pagamentos SET estornado_em = datetime('now','localtime'), estornado_por = ?, estorno_motivo = ? WHERE id = ?", req.user.id, req.body.motivo, p.id);
  const l = db.get('SELECT status FROM lancamentos WHERE id = ?', p.lancamento_id);
  if (l.status === 'quitado') db.run("UPDATE lancamentos SET status = 'aberto' WHERE id = ?", p.lancamento_id);
  atualizarStatus(p.lancamento_id);
  auditar(req, { acao: 'corrigir', modulo: 'financeiro', entidade: 'pagamentos', entidade_id: p.id, justificativa: req.body.motivo, detalhes: `Estorno de ${p.valor} no lançamento ${p.numero}` });
  res.json({ ok: true });
}));

router.post('/lancamentos/:id/cancelar', exigir('financeiro', 'excluir'), h((req, res) => {
  const l = db.get('SELECT * FROM lancamentos WHERE id = ?', req.params.id);
  if (!l) throw new HttpError(404, 'Lançamento não encontrado.');
  if (l.status === 'cancelado') throw new HttpError(409, 'Lançamento já cancelado.');
  if (!req.body?.motivo?.trim()) throw new HttpError(400, 'Informe o motivo do cancelamento.');
  if (db.get('SELECT 1 FROM pagamentos WHERE lancamento_id = ? AND estornado_em IS NULL', l.id)) throw new HttpError(409, 'Estorne os pagamentos antes de cancelar o lançamento.');
  db.run("UPDATE lancamentos SET status = 'cancelado', cancelado_motivo = ?, cancelado_por = ?, cancelado_em = datetime('now','localtime') WHERE id = ?", req.body.motivo, req.user.id, l.id);
  auditar(req, { acao: 'excluir', modulo: 'financeiro', entidade: 'lancamentos', entidade_id: l.id, justificativa: req.body.motivo, detalhes: 'Lançamento cancelado (permanece consultável)' });
  res.json({ ok: true });
}));

/** Baixa manual de pendência com justificativa autorizada (sem pagamento correspondente). */
router.post('/lancamentos/:id/baixa', exigir('financeiro', 'corrigir'), h((req, res) => {
  const l = db.get('SELECT * FROM lancamentos WHERE id = ?', req.params.id);
  if (!l) throw new HttpError(404, 'Lançamento não encontrado.');
  if (l.status !== 'aberto') throw new HttpError(409, 'Somente lançamentos com pendência podem receber baixa.');
  if (!req.body?.justificativa?.trim()) throw new HttpError(400, 'Informe a justificativa da baixa.');
  const t = totaisLancamento(l.id);
  db.run("UPDATE lancamentos SET status = 'baixado', baixa_justificativa = ?, baixa_por = ?, baixa_em = datetime('now','localtime') WHERE id = ?", req.body.justificativa, req.user.id, l.id);
  auditar(req, { acao: 'corrigir', modulo: 'financeiro', entidade: 'lancamentos', entidade_id: l.id, justificativa: req.body.justificativa, detalhes: `Baixa manual de pendência de ${t.pendente}` });
  res.json({ ok: true });
}));

/* ======================= RELATÓRIOS (item 5.6) ======================= */
function exigirRelatorio(req) {
  if (!pode(req.user, 'relatorios', 'visualizar')) throw negar(req, 'relatorios', 'Seu perfil não tem acesso a relatórios.');
}
function responder(req, res, nome, dados, csvRows, colunas) {
  if (req.query.formato === 'csv') {
    if (!pode(req.user, 'relatorios', 'exportar') && !pode(req.user, 'financeiro', 'exportar')) throw negar(req, 'relatorios', 'Seu perfil não tem permissão para exportar.');
    auditar(req, { acao: 'exportar', modulo: 'financeiro', detalhes: { relatorio: nome, filtros: req.query } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nome}.csv"`);
    return res.send(toCSV(csvRows, colunas));
  }
  res.json(dados);
}

router.get('/relatorios/lancamentos', exigir('financeiro', 'visualizar'), h((req, res) => {
  exigirRelatorio(req);
  const f = filtros(req.query);
  const rows = db.all(`${SQL_LANC} WHERE ${f.where} ORDER BY l.data, l.id`, ...f.params).map(enriquecer);
  responder(req, res, 'lancamentos', { rows, resumo: resumo(req.query) }, rows, [
    ['numero', 'Número'], ['data', 'Data'], ['tutor', 'Responsável'], ['animal', 'Animal'], ['profissional', 'Profissional'],
    ['tipo_atendimento', 'Tipo atendimento'], ['forma', 'Particular/Convênio'], ['convenio', 'Convênio'], ['status', 'Situação'],
    ['faturado', 'Faturado'], ['recebido', 'Recebido'], ['pendente', 'Pendente'], ['cancelado_motivo', 'Motivo cancelamento']]);
}));

router.get('/relatorios/profissional', exigir('financeiro', 'visualizar'), h((req, res) => {
  exigirRelatorio(req);
  const profs = db.all('SELECT DISTINCT u.id, u.nome FROM lancamentos l JOIN usuarios u ON u.id = l.profissional_id ORDER BY u.nome')
    .filter((u) => !req.query.profissional_id || String(u.id) === String(req.query.profissional_id));
  const linhas = profs.map((u) => {
    const q = { ...req.query, profissional_id: u.id };
    const r = resumo(q);
    const f = filtros({ ...q, situacao: 'faturado' });
    const atend = db.get(`SELECT COUNT(DISTINCT l.atendimento_id) n FROM lancamentos l LEFT JOIN tutores t ON t.id = l.tutor_id LEFT JOIN animais an ON an.id = l.animal_id WHERE ${f.where}`, ...f.params).n;
    const itens = db.all(`SELECT i.descricao, i.tipo, SUM(i.quantidade) quantidade, SUM(i.total) total FROM lancamento_itens i
      JOIN lancamentos l ON l.id = i.lancamento_id LEFT JOIN tutores t ON t.id = l.tutor_id LEFT JOIN animais an ON an.id = l.animal_id
      WHERE ${f.where} GROUP BY i.descricao, i.tipo ORDER BY total DESC`, ...f.params).map((i) => ({ ...i, total: round2(i.total) }));
    return { profissional_id: u.id, profissional: u.nome, atendimentos: atend, ...r, itens };
  });
  responder(req, res, 'faturamento-por-profissional', linhas, linhas, [
    ['profissional', 'Profissional'], ['atendimentos', 'Atendimentos'], ['qtd_lancamentos', 'Lançamentos'],
    ['faturado', 'Faturado'], ['recebido', 'Recebido'], ['pendente', 'Pendente'], ['cancelado', 'Cancelado']]);
}));

router.get('/relatorios/recebimentos', exigir('financeiro', 'visualizar'), h((req, res) => {
  exigirRelatorio(req);
  const w = ['p.estornado_em IS NULL']; const pp = [];
  if (req.query.de) { w.push('p.data >= ?'); pp.push(req.query.de); }
  if (req.query.ate) { w.push('p.data <= ?'); pp.push(req.query.ate); }
  if (req.query.forma_pagamento_id) { w.push('p.forma_pagamento_id = ?'); pp.push(req.query.forma_pagamento_id); }
  if (req.query.profissional_id) { w.push('l.profissional_id = ?'); pp.push(req.query.profissional_id); }
  const rows = db.all(`SELECT p.id, p.data, p.valor, f.nome forma, l.numero, t.nome tutor, an.nome animal, u.nome profissional, r.nome registrado_por
    FROM pagamentos p JOIN lancamentos l ON l.id = p.lancamento_id LEFT JOIN formas_pagamento f ON f.id = p.forma_pagamento_id
    LEFT JOIN tutores t ON t.id = l.tutor_id LEFT JOIN animais an ON an.id = l.animal_id LEFT JOIN usuarios u ON u.id = l.profissional_id
    JOIN usuarios r ON r.id = p.registrado_por WHERE ${w.join(' AND ')} ORDER BY p.data, p.id`, ...pp);
  const porForma = {};
  rows.forEach((r) => { porForma[r.forma || '—'] = round2((porForma[r.forma || '—'] || 0) + r.valor); });
  responder(req, res, 'recebimentos', { rows, por_forma: porForma, total: round2(rows.reduce((s, r) => s + r.valor, 0)) }, rows, [
    ['data', 'Data'], ['valor', 'Valor'], ['forma', 'Forma'], ['numero', 'Lançamento'], ['tutor', 'Responsável'], ['animal', 'Animal'], ['profissional', 'Profissional'], ['registrado_por', 'Registrado por']]);
}));

router.get('/relatorios/pendencias', exigir('financeiro', 'visualizar'), h((req, res) => {
  const f = filtros({ ...req.query, situacao: 'pendente' });
  const rows = db.all(`${SQL_LANC} WHERE ${f.where} ORDER BY t.nome, l.data`, ...f.params).map(enriquecer);
  const porTutor = {};
  rows.forEach((r) => { porTutor[r.tutor || '—'] = round2((porTutor[r.tutor || '—'] || 0) + r.pendente); });
  responder(req, res, 'pendencias', { rows, por_tutor: porTutor, total: round2(rows.reduce((s, r) => s + r.pendente, 0)) }, rows, [
    ['numero', 'Lançamento'], ['data', 'Data'], ['tutor', 'Responsável'], ['animal', 'Animal'], ['profissional', 'Profissional'],
    ['faturado', 'Faturado'], ['recebido', 'Recebido'], ['pendente', 'Pendente']]);
}));

/* ======================= COMISSÕES E REPASSES (somente estrutura — item 5.7) ======================= */
const camposComissao = ['profissional_id', 'modalidade', 'valor', 'base', 'catalogo_tipo', 'catalogo_id', 'momento', 'tratamento_descontos', 'tratamento_cancelamentos', 'vigencia_inicio', 'vigencia_fim', 'ativo'];
const camposRepasse = ['parceiro', 'modalidade', 'valor', 'base', 'catalogo_id', 'momento', 'vigencia_inicio', 'vigencia_fim', 'observacoes', 'ativo'];

router.get('/comissoes', h((req, res) => {
  const verTodos = pode(req.user, 'comissoes', 'visualizar');
  const regras = db.all(`SELECT r.*, u.nome profissional, c.nome catalogo FROM comissao_regras r JOIN usuarios u ON u.id = r.profissional_id
    LEFT JOIN catalogo c ON c.id = r.catalogo_id ${verTodos ? '' : 'WHERE r.profissional_id = ?'} ORDER BY u.nome`, ...(verTodos ? [] : [req.user.id]));
  const repasses = verTodos ? db.all('SELECT r.*, c.nome catalogo FROM repasse_regras r LEFT JOIN catalogo c ON c.id = r.catalogo_id ORDER BY parceiro') : [];
  res.json({ regras, repasses, aviso: 'Decisão pendente da responsável: nenhum valor de comissão ou repasse é calculado pelo sistema até que as regras sejam definidas.' });
}));
router.post('/comissoes', exigir('comissoes', 'criar'), h((req, res) => {
  const id = db.insert('comissao_regras', { ...pick(req.body, camposComissao), criado_por: req.user.id });
  auditar(req, { acao: 'criar', modulo: 'comissoes', entidade: 'comissao_regras', entidade_id: id, campos: pick(req.body, camposComissao) });
  res.json({ id });
}));
router.put('/comissoes/:id', exigir('comissoes', 'editar'), h((req, res) => {
  const diff = db.update('comissao_regras', req.params.id, pick(req.body, camposComissao));
  if (diff && Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'comissoes', entidade: 'comissao_regras', entidade_id: req.params.id, campos: diff });
  res.json({ ok: true });
}));
router.post('/repasses', exigir('comissoes', 'criar'), h((req, res) => {
  if (!req.body?.parceiro) throw new HttpError(400, 'Informe o parceiro.');
  const id = db.insert('repasse_regras', pick(req.body, camposRepasse));
  auditar(req, { acao: 'criar', modulo: 'comissoes', entidade: 'repasse_regras', entidade_id: id, campos: pick(req.body, camposRepasse) });
  res.json({ id });
}));
router.put('/repasses/:id', exigir('comissoes', 'editar'), h((req, res) => {
  const diff = db.update('repasse_regras', req.params.id, pick(req.body, camposRepasse));
  if (diff && Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'comissoes', entidade: 'repasse_regras', entidade_id: req.params.id, campos: diff });
  res.json({ ok: true });
}));

module.exports = router;
