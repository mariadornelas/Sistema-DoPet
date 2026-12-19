/**
 * Carga inicial: só é executada quando o banco está vazio.
 * Cria o perfil de administrador, um usuário administrador inicial e listas
 * de seleção básicas. Tudo pode ser alterado depois em Configurações.
 * Nenhum preço, percentual, prazo ou fórmula é cadastrado aqui.
 */
const db = require('./index');
const { MODULOS, ACOES } = require('../constants');
const { definirSenha, hashSenha } = require('../services/security');

function seed() {
  const temUsuario = db.get('SELECT COUNT(*) n FROM usuarios').n > 0;
  if (temUsuario) return;

  const tx = db.transaction(() => {
    const unidadeId = db.insert('unidades', { nome: 'Unidade principal' });

    // ---- Perfis (exemplos do item 4.3 — editáveis/desativáveis) ----
    const todas = (mods) => mods.flatMap((m) => Object.keys(ACOES).map((a) => [m, a]));
    const perfis = [
      {
        nome: 'Administrador do sistema',
        descricao: 'Acesso total. Responsável pelo cadastro de usuários e concessão de permissões.',
        escopo: 'todos',
        perms: todas(Object.keys(MODULOS)),
      },
      {
        nome: 'Médico-veterinário',
        descricao: 'Exemplo inicial — ajuste conforme decisão da responsável.',
        escopo: 'proprios',
        perms: [
          ...['visualizar', 'criar', 'editar', 'corrigir', 'imprimir', 'exportar'].map((a) => ['clinico', a]),
          ...['visualizar', 'criar', 'editar'].map((a) => ['agenda', a]),
          ...['visualizar', 'criar', 'editar'].map((a) => ['cadastro', a]),
          ['dados_sensiveis', 'visualizar'],
          ['estoque', 'visualizar'], ['estoque', 'criar'],
          ['financeiro', 'visualizar'], ['financeiro', 'criar'],
        ],
      },
      {
        nome: 'Auxiliar',
        descricao: 'Exemplo inicial — ajuste conforme decisão da responsável.',
        escopo: 'todos',
        perms: [['clinico', 'visualizar'], ['agenda', 'visualizar'], ['cadastro', 'visualizar'], ['estoque', 'visualizar'], ['estoque', 'criar']],
      },
      {
        nome: 'Recepção',
        descricao: 'Exemplo inicial — ajuste conforme decisão da responsável.',
        escopo: 'proprios',
        perms: [
          ...['visualizar', 'criar', 'editar', 'excluir'].map((a) => ['agenda', a]),
          ...['visualizar', 'criar', 'editar'].map((a) => ['cadastro', a]),
          ['dados_sensiveis', 'visualizar'],
        ],
      },
      {
        nome: 'Responsável financeiro',
        descricao: 'Exemplo inicial — ajuste conforme decisão da responsável.',
        escopo: 'proprios',
        perms: [
          ...['visualizar', 'criar', 'editar', 'corrigir', 'excluir', 'imprimir', 'exportar'].map((a) => ['financeiro', a]),
          ['relatorios', 'visualizar'], ['relatorios', 'exportar'], ['cadastro', 'visualizar'], ['dados_sensiveis', 'visualizar'],
        ],
      },
      {
        nome: 'Responsável por estoque',
        descricao: 'Exemplo inicial — ajuste conforme decisão da responsável.',
        escopo: 'proprios',
        perms: [
          ...['visualizar', 'criar', 'editar', 'excluir', 'imprimir', 'exportar'].map((a) => ['estoque', a]),
          ['estoque_ajustes', 'visualizar'], ['estoque_ajustes', 'criar'], ['estoque_ajustes', 'editar'],
          ['relatorios', 'visualizar'],
        ],
      },
    ];
    const ins = db.prepare('INSERT OR IGNORE INTO perfil_permissoes (perfil_id, modulo, acao) VALUES (?, ?, ?)');
    let adminPerfil;
    perfis.forEach((p, i) => {
      const id = db.insert('perfis', { nome: p.nome, descricao: p.descricao, escopo_prontuario: p.escopo });
      if (i === 0) adminPerfil = id;
      p.perms.forEach(([m, a]) => ins.run(id, m, a));
    });

    // ---- Usuário administrador inicial ----
    const email = process.env.ADMIN_EMAIL || 'admin@dopet.local';
    const senha = process.env.ADMIN_SENHA || 'Dopet@2026';
    const adminId = db.insert('usuarios', {
      nome: 'Administrador', email, login: 'admin', senha_hash: hashSenha(senha), unidade_id: unidadeId,
    });
    definirSenha(adminId, senha, true); // obriga troca no primeiro acesso
    db.insert('usuario_perfis', { usuario_id: adminId, perfil_id: adminPerfil });

    // ---- Listas configuráveis ----
    const listas = {
      tipo_atendimento: [['Domiciliar', 'domiciliar'], ['Clínica', 'clinica'], ['Consultório', 'consultorio'], ['Outro', 'outro']],
      origem: [['Indicação'], ['Internet / busca'], ['Redes sociais'], ['Outro', 'outro']],
      temperamento: [['Dócil'], ['Hostil'], ['Bravo']],
      especie: [['Canina'], ['Felina'], ['Outra']],
      porte: [['Mini'], ['Pequeno'], ['Médio'], ['Grande'], ['Gigante']],
      unidade_medida: [['unidade'], ['caixa'], ['frasco'], ['ml'], ['mg'], ['kg'], ['g'], ['comprimido'], ['ampola']],
      categoria_produto: [['Medicamento'], ['Material de consumo'], ['Vacina'], ['Antiparasitário'], ['Outro']],
      tipo_exame: [['Hemograma'], ['Bioquímico'], ['Urinálise'], ['Coproparasitológico'], ['Ultrassonografia'], ['Radiografia'], ['Citologia'], ['Outro']],
      sistema_exame: [
        ['Pele e anexos'], ['Olhos'], ['Ouvidos'], ['Cavidade oral'], ['Linfonodos'], ['Sistema cardiovascular'],
        ['Sistema respiratório'], ['Abdômen / digestório'], ['Sistema urogenital'], ['Sistema musculoesquelético'], ['Sistema neurológico'],
      ],
      condicao_ambiente: [['Ambiente adequado'], ['Pouca iluminação'], ['Espaço reduzido'], ['Presença de outros animais'], ['Ambiente ruidoso']],
      limitacao_visita: [['Dificuldade de contenção'], ['Ausência de estrutura'], ['Condições de deslocamento'], ['Animal muito agitado'], ['Tempo limitado']],
      tipo_telefone: [['Celular'], ['Fixo'], ['Trabalho'], ['Recado']],
    };
    Object.entries(listas).forEach(([tipo, itens]) =>
      itens.forEach(([valor, codigo], ordem) => db.insert('listas', { tipo, valor, codigo: codigo || null, ordem }))
    );

    // ---- Parâmetros clínicos (nomes de campo; nenhum valor de referência) ----
    [['Peso', 'kg'], ['Temperatura', '°C'], ['Frequência cardíaca', 'bpm'], ['Frequência respiratória', 'mpm'],
      ['TPC', 's'], ['Mucosas', ''], ['Hidratação', ''], ['Escore corporal', '']]
      .forEach(([nome, unidade_padrao], ordem) => db.insert('parametros_clinicos', { nome, unidade_padrao, ordem }));

    // ---- Formas de pagamento (exemplos do item 5.3) ----
    ['Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Transferência / PIX', 'Convênio']
      .forEach((nome) => db.insert('formas_pagamento', { nome }));

    // ---- Modelos de documento (leiaute a definir pela responsável) ----
    db.insert('modelos_documento', { tipo: 'receita', nome: 'Receita padrão', cabecalho: '{clinica}', corpo: '', rodape: '{veterinario} — {registro}' });
    db.insert('modelos_documento', { tipo: 'atestado', nome: 'Atestado padrão', cabecalho: '{clinica}', corpo: 'Atesto, para os devidos fins, que o animal {animal}, de responsabilidade de {responsavel}, ...', rodape: '{veterinario} — {registro}' });
    db.insert('modelos_documento', { tipo: 'termo', nome: 'Termo de ciência', cabecalho: '{clinica}', corpo: 'Eu, {responsavel}, declaro ter recebido e compreendido as orientações referentes ao animal {animal}.', rodape: '' });
  });
  tx();

  console.log('\n======================================================');
  console.log(' Banco inicializado. Acesso inicial:');
  console.log(`   e-mail: ${process.env.ADMIN_EMAIL || 'admin@dopet.local'}`);
  console.log(`   senha:  ${process.env.ADMIN_SENHA || 'Dopet@2026'}  (troca obrigatória no 1º acesso)`);
  console.log('======================================================\n');
}

module.exports = seed;
if (require.main === module) seed();
