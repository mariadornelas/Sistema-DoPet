/** Configurações e listas configuráveis (item 7). */
const router = require('express').Router();
const db = require('../db');
const { h, pick } = require('../util');
const { auditar } = require('../services/audit');
const { getAllConfig, getConfig, setConfig } = require('../services/config');
const { CONFIG_PADRAO, CAMPOS_PRONTUARIO } = require('../constants');
const { HttpError, exigir, pode } = require('../middleware/auth');

/* ---------- Parâmetros gerais ---------- */
router.get('/configuracoes', h((req, res) => {
  const all = getAllConfig();
  // usuários sem permissão recebem só o necessário para operar as telas
  if (!pode(req.user, 'configuracoes', 'visualizar')) {
    return res.json({ clinica: all.clinica, prontuario: all.prontuario, anexos: all.anexos, estoque: { movimentar_vencido: all.estoque.movimentar_vencido }, campos_prontuario: CAMPOS_PRONTUARIO });
  }
  res.json({ ...all, campos_prontuario: CAMPOS_PRONTUARIO });
}));

router.put('/configuracoes/:chave', exigir('configuracoes', 'editar'), h((req, res) => {
  const { chave } = req.params;
  if (!CONFIG_PADRAO[chave]) throw new HttpError(400, 'Configuração desconhecida.');
  const antes = getConfig(chave);
  const novo = { ...antes, ...req.body };
  setConfig(chave, novo, req.user.id);
  const campos = {};
  Object.keys(novo).forEach((k) => { if (JSON.stringify(antes[k]) !== JSON.stringify(novo[k])) campos[k] = { de: antes[k], para: novo[k] }; });
  auditar(req, { acao: 'editar', modulo: 'configuracoes', entidade: 'configuracoes', entidade_id: chave, campos });
  res.json(novo);
}));

/* ---------- CRUD genérico para tabelas de apoio ---------- */
function crud(rota, tabela, campos, { ordem = 'nome', modulo = 'configuracoes', filtro } = {}) {
  router.get(`/${rota}`, h((req, res) => {
    const w = []; const p = [];
    if (filtro && req.query[filtro]) { w.push(`${filtro} = ?`); p.push(req.query[filtro]); }
    if (req.query.ativos) w.push('ativo = 1');
    res.json(db.all(`SELECT * FROM ${tabela} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY ${ordem}`, ...p));
  }));
  router.post(`/${rota}`, exigir(modulo, 'criar'), h((req, res) => {
    const dados = pick(req.body, campos);
    try {
      const id = db.insert(tabela, dados);
      auditar(req, { acao: 'criar', modulo, entidade: tabela, entidade_id: id, campos: dados });
      res.json({ id });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new HttpError(400, 'Já existe um item com este nome.');
      throw e;
    }
  }));
  router.put(`/${rota}/:id`, exigir(modulo, 'editar'), h((req, res) => {
    const diff = db.update(tabela, req.params.id, pick(req.body, campos));
    if (diff === null) throw new HttpError(404, 'Registro não encontrado.');
    if (Object.keys(diff).length) auditar(req, { acao: 'editar', modulo, entidade: tabela, entidade_id: req.params.id, campos: diff });
    res.json({ ok: true });
  }));
}

crud('listas', 'listas', ['tipo', 'valor', 'codigo', 'ordem', 'ativo'], { ordem: 'tipo, ordem, valor', filtro: 'tipo' });
crud('parametros-clinicos', 'parametros_clinicos', ['nome', 'unidade_padrao', 'ordem', 'ativo'], { ordem: 'ordem, nome' });
crud('convenios', 'convenios', ['nome', 'contato', 'observacoes', 'ativo'], { modulo: 'cadastro' });
crud('formas-pagamento', 'formas_pagamento', ['nome', 'ativo']);
crud('modelos-documento', 'modelos_documento', ['tipo', 'nome', 'cabecalho', 'corpo', 'rodape', 'ativo'], { ordem: 'tipo, nome', filtro: 'tipo' });
crud('unidades', 'unidades', ['nome', 'endereco', 'ativo']);

module.exports = router;
