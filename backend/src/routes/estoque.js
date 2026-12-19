/** Módulo de estoque — item 6. Consumo não gera cobrança: cobrança é sempre lançamento explícito no financeiro. */
const router = require('express').Router();
const db = require('../db');
const { h, pick, hoje, toCSV, round2 } = require('../util');
const { auditar } = require('../services/audit');
const { getConfig } = require('../services/config');
const { HttpError, exigir, pode, negar } = require('../middleware/auth');

const saldoProduto = (id) => round2(db.get('SELECT COALESCE(SUM(quantidade),0) s FROM movimentacoes WHERE produto_id = ?', id).s);
const saldoLote = (id) => round2(db.get('SELECT COALESCE(SUM(quantidade),0) s FROM movimentacoes WHERE lote_id = ?', id).s);

function sqlProdutos(where = '1=1') {
  const cfg = getConfig('estoque');
  return {
    sql: `SELECT p.*,
      COALESCE((SELECT SUM(quantidade) FROM movimentacoes m WHERE m.produto_id = p.id),0) saldo,
      (SELECT MAX(data) FROM movimentacoes m WHERE m.produto_id = p.id) ultima_movimentacao,
      (SELECT MAX(i.aprovado_em) FROM inventarios i JOIN inventario_itens ii ON ii.inventario_id = i.id WHERE ii.produto_id = p.id AND i.status = 'aprovado') ultimo_inventario,
      (SELECT MIN(l.validade) FROM lotes l WHERE l.produto_id = p.id AND l.validade IS NOT NULL
         AND (SELECT COALESCE(SUM(quantidade),0) FROM movimentacoes m WHERE m.lote_id = l.id) > 0) proxima_validade
      FROM produtos p WHERE ${where}`,
    cfg,
  };
}

function marcarAlertas(p, cfg) {
  const hojeStr = hoje();
  const limiteVenc = db.get("SELECT date('now','localtime', ?) d", `+${cfg.alerta_vencimento_dias} days`).d;
  p.saldo = round2(p.saldo);
  p.alertas = [];
  if (p.saldo <= 0) p.alertas.push('zerado');
  else if (p.estoque_minimo != null && p.saldo < p.estoque_minimo) p.alertas.push('abaixo_minimo');
  if (p.proxima_validade) {
    if (p.proxima_validade < hojeStr) p.alertas.push('vencido');
    else if (p.proxima_validade <= limiteVenc) p.alertas.push('vencendo');
  }
  if (cfg.dias_sem_movimentacao > 0) {
    const lim = db.get("SELECT date('now','localtime', ?) d", `-${cfg.dias_sem_movimentacao} days`).d;
    if (!p.ultima_movimentacao || p.ultima_movimentacao < lim) p.alertas.push('sem_movimentacao');
  }
  if (cfg.inventario_periodicidade_dias > 0) {
    const lim = db.get("SELECT datetime('now','localtime', ?) d", `-${cfg.inventario_periodicidade_dias} days`).d;
    if (!p.ultimo_inventario || p.ultimo_inventario < lim) p.alertas.push('sem_inventario');
  }
  return p;
}

/** Fornecedor e custo visíveis apenas a quem pode editar produtos (decisão configurável via perfis). */
function ocultarCusto(req, p) {
  if (!pode(req.user, 'estoque', 'editar')) { delete p.custo; delete p.fornecedor; }
  return p;
}

/* ======================= PRODUTOS ======================= */
const camposProduto = ['nome', 'codigo', 'categoria', 'unidade_medida', 'apresentacao', 'observacoes', 'estoque_minimo', 'estoque_desejado',
  'controlado', 'kit_visita', 'fornecedor', 'custo', 'ativo'];

router.get('/produtos', exigir('estoque', 'visualizar'), h((req, res) => {
  const w = ['1=1']; const p = [];
  if (!req.query.inativos) w.push('p.ativo = 1');
  if (req.query.q) { w.push('(p.nome LIKE ? OR p.codigo LIKE ?)'); p.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.kit) w.push('p.kit_visita = 1');
  const { sql, cfg } = sqlProdutos(w.join(' AND '));
  let rows = db.all(`${sql} ORDER BY p.nome`, ...p).map((r) => marcarAlertas(r, cfg));
  if (req.query.alerta) rows = rows.filter((r) => r.alertas.includes(req.query.alerta));
  res.json(rows.map((r) => ocultarCusto(req, r)));
}));

router.get('/produtos/:id', exigir('estoque', 'visualizar'), h((req, res) => {
  const { sql, cfg } = sqlProdutos('p.id = ?');
  const p = db.get(sql, req.params.id);
  if (!p) throw new HttpError(404, 'Produto não encontrado.');
  marcarAlertas(p, cfg);
  p.lotes = db.all('SELECT l.*, (SELECT COALESCE(SUM(quantidade),0) FROM movimentacoes m WHERE m.lote_id = l.id) saldo FROM lotes l WHERE l.produto_id = ? ORDER BY l.validade', p.id)
    .map((l) => ({ ...l, saldo: round2(l.saldo) }));
  ocultarCusto(req, p);
  p.movimentacoes = db.all(`SELECT m.*, u.nome usuario, l.lote, l.validade, at.numero atendimento_numero, an.nome animal, pr.nome profissional,
      (SELECT id FROM movimentacoes c WHERE c.corrige_id = m.id) corrigida_por_id
    FROM movimentacoes m JOIN usuarios u ON u.id = m.usuario_id LEFT JOIN lotes l ON l.id = m.lote_id
    LEFT JOIN atendimentos at ON at.id = m.atendimento_id LEFT JOIN animais an ON an.id = m.animal_id
    LEFT JOIN usuarios pr ON pr.id = m.profissional_id WHERE m.produto_id = ? ORDER BY m.id DESC`, p.id);
  res.json(p);
}));

router.post('/produtos', exigir('estoque', 'criar'), h((req, res) => {
  const b = pick(req.body, camposProduto);
  if (!b.nome) throw new HttpError(400, 'Informe o nome do produto.');
  try {
    const id = db.insert('produtos', b);
    auditar(req, { acao: 'criar', modulo: 'estoque', entidade: 'produtos', entidade_id: id, campos: b });
    res.json({ id });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(400, 'Já existe produto com este código.');
    throw e;
  }
}));

router.put('/produtos/:id', exigir('estoque', 'editar'), h((req, res) => {
  const diff = db.update('produtos', req.params.id, pick(req.body, camposProduto));
  if (diff === null) throw new HttpError(404, 'Produto não encontrado.');
  if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo: 'estoque', entidade: 'produtos', entidade_id: req.params.id, campos: diff });
  res.json({ ok: true });
}));

/* ======================= MOVIMENTAÇÕES ======================= */
function registrarMovimento(user, m) {
  const saldoAtual = saldoProduto(m.produto_id);
  const novoSaldo = round2(saldoAtual + m.quantidade);
  const saldoLoteApos = m.lote_id ? round2(saldoLote(m.lote_id) + m.quantidade) : null;
  return db.insert('movimentacoes', { ...m, saldo_apos: novoSaldo, saldo_lote_apos: saldoLoteApos, usuario_id: user.id });
}

router.post('/movimentacoes', exigir('estoque', 'criar'), h((req, res) => {
  const b = req.body || {};
  const prod = db.get('SELECT * FROM produtos WHERE id = ?', b.produto_id);
  if (!prod) throw new HttpError(400, 'Selecione o produto.');
  if (!prod.ativo && b.tipo !== 'ajuste') throw new HttpError(400, 'Produto inativo.');
  const qtd = Math.abs(Number(b.quantidade));
  if (!(qtd > 0)) throw new HttpError(400, 'Informe a quantidade.');
  if (!['entrada', 'saida', 'perda', 'ajuste'].includes(b.tipo)) throw new HttpError(400, 'Tipo de movimentação inválido.');
  if (b.tipo === 'ajuste' && !pode(req.user, 'estoque_ajustes', 'criar')) throw negar(req, 'estoque_ajustes', 'Ajustes de saldo exigem permissão específica.');
  if (['ajuste', 'perda'].includes(b.tipo) && !b.justificativa?.trim()) throw new HttpError(400, 'A justificativa é obrigatória.');

  const id = db.transaction(() => {
    let loteId = b.lote_id || null;
    if (!loteId && b.lote) {
      const l = db.get('SELECT id FROM lotes WHERE produto_id = ? AND lote = ?', prod.id, b.lote);
      loteId = l ? l.id : db.insert('lotes', { produto_id: prod.id, lote: b.lote, validade: b.validade || null });
      if (l && b.validade) db.run('UPDATE lotes SET validade = ? WHERE id = ? AND validade IS NULL', b.validade, l.id);
    }
    const sinal = b.tipo === 'entrada' || (b.tipo === 'ajuste' && b.sentido !== 'negativo') ? 1 : -1;
    if (sinal < 0) {
      const disp = loteId ? saldoLote(loteId) : saldoProduto(prod.id);
      if (qtd > disp + 1e-9) throw new HttpError(400, `Saldo insuficiente${loteId ? ' no lote' : ''} (disponível: ${disp}).`);
      if (loteId && b.tipo === 'saida') {
        const lote = db.get('SELECT validade FROM lotes WHERE id = ?', loteId);
        if (lote?.validade && lote.validade < hoje()) {
          const modo = getConfig('estoque').movimentar_vencido;
          if (modo === 'bloquear') throw new HttpError(400, 'Lote vencido: movimentação bloqueada pela configuração.');
          if (!b.confirmar_vencido) throw new HttpError(409, 'Atenção: este lote está vencido. Confirme para prosseguir.', { confirmar_vencido: true });
        }
      }
    }
    let { atendimento_id, animal_id, profissional_id } = b;
    if (atendimento_id) {
      const a = db.get('SELECT animal_id, veterinario_id FROM atendimentos WHERE id = ?', atendimento_id);
      if (a) { animal_id = animal_id || a.animal_id; profissional_id = profissional_id || a.veterinario_id; }
    }
    return registrarMovimento(req.user, {
      produto_id: prod.id, lote_id: loteId, tipo: b.tipo, motivo: b.motivo, quantidade: sinal * qtd, data: b.data || hoje(),
      referencia: b.referencia, atendimento_id: atendimento_id || null, animal_id: animal_id || null,
      profissional_id: profissional_id || null, justificativa: b.justificativa,
    });
  })();
  auditar(req, { acao: 'criar', modulo: 'estoque', entidade: 'movimentacoes', entidade_id: id,
    campos: pick(b, ['produto_id', 'tipo', 'motivo', 'quantidade', 'lote', 'atendimento_id']), justificativa: b.justificativa });
  res.json({ id, saldo: saldoProduto(prod.id) });
}));

/** Correção por movimentação inversa (movimentações não são editadas). */
router.post('/movimentacoes/:id/corrigir', exigir('estoque', 'corrigir'), h((req, res) => {
  const m = db.get('SELECT * FROM movimentacoes WHERE id = ?', req.params.id);
  if (!m) throw new HttpError(404, 'Movimentação não encontrada.');
  if (!req.body?.justificativa?.trim()) throw new HttpError(400, 'A justificativa é obrigatória.');
  if (db.get('SELECT 1 FROM movimentacoes WHERE corrige_id = ?', m.id)) throw new HttpError(409, 'Esta movimentação já foi corrigida.');
  if (m.tipo === 'correcao') throw new HttpError(409, 'Correções não podem ser corrigidas; registre nova movimentação.');
  if (m.quantidade > 0 && m.quantidade > saldoProduto(m.produto_id) + 1e-9) throw new HttpError(400, 'Saldo atual insuficiente para estornar esta entrada.');
  const id = registrarMovimento(req.user, {
    produto_id: m.produto_id, lote_id: m.lote_id, tipo: 'correcao', motivo: `estorno de #${m.id}`, quantidade: -m.quantidade,
    data: hoje(), corrige_id: m.id, justificativa: req.body.justificativa, atendimento_id: m.atendimento_id, animal_id: m.animal_id,
  });
  auditar(req, { acao: 'corrigir', modulo: 'estoque', entidade: 'movimentacoes', entidade_id: m.id, justificativa: req.body.justificativa, detalhes: `Movimentação inversa #${id}` });
  res.json({ id });
}));

/* ======================= INVENTÁRIOS ======================= */
router.get('/inventarios', exigir('estoque_ajustes', 'visualizar'), h((req, res) => {
  res.json(db.all(`SELECT i.*, u.nome criado_por_nome, a.nome aprovado_por_nome,
      (SELECT COUNT(*) FROM inventario_itens ii WHERE ii.inventario_id = i.id) itens,
      (SELECT COUNT(*) FROM inventario_itens ii WHERE ii.inventario_id = i.id AND ii.quantidade_contada IS NOT NULL) contados
    FROM inventarios i JOIN usuarios u ON u.id = i.criado_por LEFT JOIN usuarios a ON a.id = i.aprovado_por ORDER BY i.id DESC`));
}));

router.get('/inventarios/:id', exigir('estoque_ajustes', 'visualizar'), h((req, res) => {
  const i = db.get('SELECT i.*, u.nome criado_por_nome, a.nome aprovado_por_nome FROM inventarios i JOIN usuarios u ON u.id = i.criado_por LEFT JOIN usuarios a ON a.id = i.aprovado_por WHERE i.id = ?', req.params.id);
  if (!i) throw new HttpError(404, 'Inventário não encontrado.');
  i.itens = db.all(`SELECT ii.*, p.nome produto, p.codigo, p.unidade_medida, u.nome contado_por_nome FROM inventario_itens ii
    JOIN produtos p ON p.id = ii.produto_id LEFT JOIN usuarios u ON u.id = ii.contado_por WHERE ii.inventario_id = ? ORDER BY p.nome`, i.id);
  res.json(i);
}));

router.post('/inventarios', exigir('estoque_ajustes', 'criar'), h((req, res) => {
  if (db.get("SELECT 1 FROM inventarios WHERE status = 'aberto'")) throw new HttpError(409, 'Já existe um inventário em aberto.');
  const id = db.transaction(() => {
    const id = db.insert('inventarios', { data: req.body?.data || hoje(), observacoes: req.body?.observacoes, criado_por: req.user.id });
    const ids = req.body?.produtos?.length ? req.body.produtos : db.all('SELECT id FROM produtos WHERE ativo = 1').map((p) => p.id);
    ids.forEach((pid) => db.insert('inventario_itens', { inventario_id: id, produto_id: pid, saldo_sistema: saldoProduto(pid) }));
    return id;
  })();
  auditar(req, { acao: 'criar', modulo: 'estoque_ajustes', entidade: 'inventarios', entidade_id: id });
  res.json({ id });
}));

router.put('/inventarios/:id/itens', exigir('estoque_ajustes', 'criar'), h((req, res) => {
  const inv = db.get('SELECT * FROM inventarios WHERE id = ?', req.params.id);
  if (!inv || inv.status !== 'aberto') throw new HttpError(409, 'Inventário não está aberto.');
  const up = db.prepare(`UPDATE inventario_itens SET quantidade_contada = ?, diferenca = ? - saldo_sistema, contado_por = ?, contado_em = datetime('now','localtime')
    WHERE id = ? AND inventario_id = ?`);
  db.transaction(() => (req.body?.itens || []).forEach((it) => {
    if (it.quantidade_contada === '' || it.quantidade_contada == null) {
      db.run('UPDATE inventario_itens SET quantidade_contada = NULL, diferenca = NULL WHERE id = ? AND inventario_id = ?', it.id, inv.id);
    } else up.run(Number(it.quantidade_contada), Number(it.quantidade_contada), req.user.id, it.id, inv.id);
  }))();
  auditar(req, { acao: 'editar', modulo: 'estoque_ajustes', entidade: 'inventarios', entidade_id: inv.id, detalhes: 'Contagem registrada' });
  res.json({ ok: true });
}));

router.post('/inventarios/:id/aprovar', exigir('estoque_ajustes', 'editar'), h((req, res) => {
  const inv = db.get('SELECT * FROM inventarios WHERE id = ?', req.params.id);
  if (!inv || inv.status !== 'aberto') throw new HttpError(409, 'Inventário não está aberto.');
  const itens = db.all('SELECT * FROM inventario_itens WHERE inventario_id = ? AND quantidade_contada IS NOT NULL', inv.id);
  if (!itens.length) throw new HttpError(400, 'Nenhum item contado.');
  let ajustes = 0;
  db.transaction(() => {
    itens.forEach((it) => {
      // diferença recalculada sobre o saldo atual (pode ter havido movimentação durante a contagem)
      const dif = round2(it.quantidade_contada - saldoProduto(it.produto_id));
      if (Math.abs(dif) > 1e-9) {
        registrarMovimento(req.user, { produto_id: it.produto_id, tipo: 'inventario', motivo: 'ajuste de inventário', quantidade: dif, data: hoje(),
          inventario_id: inv.id, justificativa: `Inventário #${inv.id}: contado ${it.quantidade_contada}` });
        ajustes++;
      }
    });
    db.run("UPDATE inventarios SET status = 'aprovado', aprovado_por = ?, aprovado_em = datetime('now','localtime') WHERE id = ?", req.user.id, inv.id);
  })();
  auditar(req, { acao: 'corrigir', modulo: 'estoque_ajustes', entidade: 'inventarios', entidade_id: inv.id, detalhes: `Inventário aprovado; ${ajustes} ajuste(s) gerado(s)` });
  res.json({ ok: true, ajustes });
}));

router.post('/inventarios/:id/cancelar', exigir('estoque_ajustes', 'editar'), h((req, res) => {
  db.run("UPDATE inventarios SET status = 'cancelado' WHERE id = ? AND status = 'aberto'", req.params.id);
  auditar(req, { acao: 'excluir', modulo: 'estoque_ajustes', entidade: 'inventarios', entidade_id: req.params.id, justificativa: req.body?.motivo });
  res.json({ ok: true });
}));

/* ======================= ALERTAS E RELATÓRIOS ======================= */
router.get('/alertas', exigir('estoque', 'visualizar'), h((req, res) => {
  const { sql, cfg } = sqlProdutos('p.ativo = 1');
  const rows = db.all(sql).map((r) => marcarAlertas(r, cfg)).filter((r) => r.alertas.length);
  const limiteVenc = db.get("SELECT date('now','localtime', ?) d", `+${cfg.alerta_vencimento_dias} days`).d;
  const lotes = db.all(`SELECT l.*, p.nome produto, (SELECT COALESCE(SUM(quantidade),0) FROM movimentacoes m WHERE m.lote_id = l.id) saldo
    FROM lotes l JOIN produtos p ON p.id = l.produto_id WHERE l.validade IS NOT NULL AND l.validade <= ? ORDER BY l.validade`, limiteVenc)
    .filter((l) => l.saldo > 0).map((l) => ({ ...l, vencido: l.validade < hoje() }));
  res.json({ produtos: rows, lotes, config: cfg });
}));

router.get('/relatorios/movimentacoes', exigir('estoque', 'visualizar'), h((req, res) => {
  const q = req.query;
  const w = ['1=1']; const p = [];
  if (q.de) { w.push('m.data >= ?'); p.push(q.de); }
  if (q.ate) { w.push('m.data <= ?'); p.push(q.ate); }
  if (q.produto_id) { w.push('m.produto_id = ?'); p.push(q.produto_id); }
  if (q.usuario_id) { w.push('m.usuario_id = ?'); p.push(q.usuario_id); }
  if (q.tipo) { w.push('m.tipo = ?'); p.push(q.tipo); }
  if (q.inventario_id) { w.push('m.inventario_id = ?'); p.push(q.inventario_id); }
  const rows = db.all(`SELECT m.id, m.data, m.criado_em, m.tipo, m.motivo, m.quantidade, m.saldo_apos, m.referencia, m.justificativa,
      p.nome produto, p.unidade_medida, l.lote, u.nome usuario, at.numero atendimento, an.nome animal
    FROM movimentacoes m JOIN produtos p ON p.id = m.produto_id LEFT JOIN lotes l ON l.id = m.lote_id JOIN usuarios u ON u.id = m.usuario_id
    LEFT JOIN atendimentos at ON at.id = m.atendimento_id LEFT JOIN animais an ON an.id = m.animal_id
    WHERE ${w.join(' AND ')} ORDER BY m.id DESC LIMIT 5000`, ...p);
  if (q.formato === 'csv') {
    if (!pode(req.user, 'estoque', 'exportar')) throw negar(req, 'estoque', 'Seu perfil não tem permissão para exportar.');
    auditar(req, { acao: 'exportar', modulo: 'estoque', detalhes: { relatorio: 'movimentacoes', filtros: q } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="movimentacoes-estoque.csv"');
    return res.send(toCSV(rows, [['data', 'Data'], ['tipo', 'Tipo'], ['motivo', 'Motivo'], ['produto', 'Produto'], ['lote', 'Lote'],
      ['quantidade', 'Quantidade'], ['unidade_medida', 'Unidade'], ['saldo_apos', 'Saldo após'], ['usuario', 'Usuário'],
      ['atendimento', 'Atendimento'], ['animal', 'Animal'], ['referencia', 'Referência'], ['justificativa', 'Justificativa']]));
  }
  res.json(rows);
}));

module.exports = router;
