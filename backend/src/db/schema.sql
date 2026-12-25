-- =====================================================================
-- DOPET - Sistema Digital de Prontuário Veterinário
-- Schema do banco de dados (SQLite)
-- =====================================================================
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- 4. ACESSO E SEGURANÇA
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS unidades (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nome          TEXT NOT NULL,
  endereco      TEXT,
  ativo         INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS usuarios (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  nome                   TEXT NOT NULL,
  email                  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  login                  TEXT UNIQUE COLLATE NOCASE,
  senha_hash             TEXT NOT NULL,
  telefone               TEXT,
  registro_profissional  TEXT,              -- ex.: CRMV, quando aplicável
  unidade_id             INTEGER REFERENCES unidades(id),
  ativo                  INTEGER NOT NULL DEFAULT 1,
  mfa_tipo               TEXT CHECK (mfa_tipo IN ('email','app')),  -- NULL = sem 2º fator
  mfa_secret             TEXT,
  tentativas_falhas      INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate          TEXT,
  senha_alterada_em      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  deve_trocar_senha      INTEGER NOT NULL DEFAULT 0,
  criado_em              TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  criado_por             INTEGER REFERENCES usuarios(id),
  inativado_em           TEXT,
  inativado_por          INTEGER REFERENCES usuarios(id)
);

CREATE TABLE IF NOT EXISTS senhas_historico (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  senha_hash  TEXT NOT NULL,
  criado_em   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Perfis configuráveis (não fixos no código)
CREATE TABLE IF NOT EXISTS perfis (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  nome                       TEXT NOT NULL UNIQUE,
  descricao                  TEXT,
  ativo                      INTEGER NOT NULL DEFAULT 1,
  -- Escopo de acesso aos prontuários: todos | unidade | proprios
  escopo_prontuario          TEXT NOT NULL DEFAULT 'proprios'
                             CHECK (escopo_prontuario IN ('todos','unidade','proprios')),
  -- Limite de desconto (%) — NULL = não configurado (sem limite)
  limite_desconto_percentual REAL,
  criado_em                  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Matriz de permissões: perfil x módulo x ação
CREATE TABLE IF NOT EXISTS perfil_permissoes (
  perfil_id  INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
  modulo     TEXT NOT NULL,
  acao       TEXT NOT NULL CHECK (acao IN ('visualizar','criar','editar','corrigir','excluir','imprimir','exportar')),
  PRIMARY KEY (perfil_id, modulo, acao)
);

CREATE TABLE IF NOT EXISTS usuario_perfis (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  perfil_id  INTEGER NOT NULL REFERENCES perfis(id),
  PRIMARY KEY (usuario_id, perfil_id)
);

-- Acesso temporário a prontuários (férias, urgência)
CREATE TABLE IF NOT EXISTS acessos_temporarios (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id             INTEGER NOT NULL REFERENCES usuarios(id),
  profissional_alvo_id   INTEGER REFERENCES usuarios(id),  -- NULL = todos os prontuários
  inicio                 TEXT NOT NULL,
  fim                    TEXT NOT NULL,
  motivo                 TEXT NOT NULL,
  concedido_por          INTEGER NOT NULL REFERENCES usuarios(id),
  revogado_em            TEXT,
  revogado_por           INTEGER REFERENCES usuarios(id),
  criado_em              TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token         TEXT PRIMARY KEY,
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  ultimo_uso    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  ip            TEXT,
  user_agent    TEXT,
  encerrada_em  TEXT,
  motivo_encerramento TEXT
);

-- Códigos temporários: 2º fator por e-mail e recuperação de senha
CREATE TABLE IF NOT EXISTS codigos_temporarios (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  tipo        TEXT NOT NULL CHECK (tipo IN ('mfa','recuperacao','mfa_pendente')),
  codigo_hash TEXT NOT NULL,
  expira_em   TEXT NOT NULL,
  usado_em    TEXT,
  criado_em   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Trilha de auditoria (imutável — ver triggers abaixo)
CREATE TABLE IF NOT EXISTS auditoria (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  data_hora     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  usuario_id    INTEGER REFERENCES usuarios(id),
  usuario_nome  TEXT,
  acao          TEXT NOT NULL,   -- criar, editar, corrigir, excluir, imprimir, exportar, login, logout, login_falha, bloqueio, acesso_negado, permissao, ...
  modulo        TEXT NOT NULL,
  entidade      TEXT,
  entidade_id   TEXT,
  campos        TEXT,            -- JSON com campos alterados {campo: {de, para}}
  justificativa TEXT,
  detalhes      TEXT,
  ip            TEXT
);
CREATE INDEX IF NOT EXISTS idx_auditoria_data ON auditoria(data_hora);
CREATE INDEX IF NOT EXISTS idx_auditoria_usuario ON auditoria(usuario_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_modulo ON auditoria(modulo, acao);

CREATE TRIGGER IF NOT EXISTS auditoria_sem_update BEFORE UPDATE ON auditoria
BEGIN SELECT RAISE(ABORT, 'A trilha de auditoria não pode ser alterada.'); END;
CREATE TRIGGER IF NOT EXISTS auditoria_sem_delete BEFORE DELETE ON auditoria
BEGIN SELECT RAISE(ABORT, 'A trilha de auditoria não pode ser excluída.'); END;

-- ---------------------------------------------------------------------
-- 7. CONFIGURAÇÕES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS configuracoes (
  chave          TEXT PRIMARY KEY,
  valor          TEXT,             -- JSON
  atualizado_em  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  atualizado_por INTEGER REFERENCES usuarios(id)
);

-- Listas configuráveis que alimentam campos de seleção
CREATE TABLE IF NOT EXISTS listas (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo    TEXT NOT NULL,   -- tipo_atendimento, origem, temperamento, especie, porte, unidade_medida, categoria_produto, tipo_exame, sistema_exame, condicao_ambiente, limitacao_visita
  valor   TEXT NOT NULL,
  codigo  TEXT,
  ordem   INTEGER NOT NULL DEFAULT 0,
  ativo   INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tipo, valor)
);

-- Parâmetros clínicos configuráveis (peso, FC, FR, temperatura...)
CREATE TABLE IF NOT EXISTS parametros_clinicos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nome           TEXT NOT NULL UNIQUE,
  unidade_padrao TEXT,
  ordem          INTEGER NOT NULL DEFAULT 0,
  ativo          INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS convenios (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  nome      TEXT NOT NULL UNIQUE,
  contato   TEXT,
  observacoes TEXT,
  ativo     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS formas_pagamento (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nome   TEXT NOT NULL UNIQUE,
  ativo  INTEGER NOT NULL DEFAULT 1
);

-- Modelos de documentos (receita, atestado, termo, prontuário impresso)
CREATE TABLE IF NOT EXISTS modelos_documento (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo       TEXT NOT NULL CHECK (tipo IN ('receita','atestado','termo','prontuario')),
  nome       TEXT NOT NULL,
  cabecalho  TEXT,
  corpo      TEXT,
  rodape     TEXT,
  ativo      INTEGER NOT NULL DEFAULT 1
);

-- ---------------------------------------------------------------------
-- 2.2 / 2.3 CADASTROS: RESPONSÁVEIS E ANIMAIS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutores (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  nome                 TEXT NOT NULL,
  cpf                  TEXT,
  cpf_nao_informado    INTEGER NOT NULL DEFAULT 0,
  email                TEXT,
  email_nao_informado  INTEGER NOT NULL DEFAULT 0,
  data_nascimento      TEXT,
  cep                  TEXT,
  logradouro           TEXT,
  numero               TEXT,
  complemento          TEXT,
  bairro               TEXT,
  cidade               TEXT,
  uf                   TEXT,
  contato2_nome        TEXT,   -- segundo contato / acompanhante autorizado (opcional)
  contato2_telefone    TEXT,
  contato2_relacao     TEXT,
  observacoes          TEXT,
  ativo                INTEGER NOT NULL DEFAULT 1,
  criado_em            TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  criado_por           INTEGER REFERENCES usuarios(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tutores_cpf ON tutores(cpf) WHERE cpf IS NOT NULL AND cpf <> '';
CREATE INDEX IF NOT EXISTS idx_tutores_nome ON tutores(nome);

CREATE TABLE IF NOT EXISTS tutor_telefones (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  tutor_id  INTEGER NOT NULL REFERENCES tutores(id) ON DELETE CASCADE,
  numero    TEXT NOT NULL,
  tipo      TEXT,               -- celular, fixo, trabalho...
  recado    INTEGER NOT NULL DEFAULT 0,
  contato_recado TEXT
);

CREATE TABLE IF NOT EXISTS animais (
  id                           INTEGER PRIMARY KEY AUTOINCREMENT,
  tutor_id                     INTEGER NOT NULL REFERENCES tutores(id),
  nome                         TEXT NOT NULL,
  especie                      TEXT,
  raca                         TEXT,
  sexo                         TEXT CHECK (sexo IN ('macho','femea','nao_informado')),
  data_nascimento              TEXT,
  idade_informada              TEXT,      -- quando não há data de nascimento
  cor                          TEXT,
  porte                        TEXT,
  peso_atual                   REAL,
  identificacao_tipo           TEXT,      -- microchip, tatuagem, outra
  identificacao_numero         TEXT,
  castrado                     TEXT NOT NULL DEFAULT 'nao_informado' CHECK (castrado IN ('sim','nao','nao_informado')),
  ultima_vacinacao_data        TEXT,
  ultima_vacinacao_obs         TEXT,
  ultimo_antiparasitario_data  TEXT,
  ultimo_antiparasitario_obs   TEXT,
  temperamento                 TEXT,
  temperamento_obs             TEXT,
  observacoes                  TEXT,
  ativo                        INTEGER NOT NULL DEFAULT 1,
  criado_em                    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  criado_por                   INTEGER REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS idx_animais_tutor ON animais(tutor_id);

-- ---------------------------------------------------------------------
-- AGENDA
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agenda (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  inicio                  TEXT NOT NULL,         -- data/hora
  duracao_min             INTEGER,
  tutor_id                INTEGER REFERENCES tutores(id),
  animal_id               INTEGER REFERENCES animais(id),
  veterinario_id          INTEGER REFERENCES usuarios(id),
  unidade_id              INTEGER REFERENCES unidades(id),
  tipo                    TEXT,
  endereco                TEXT,
  deslocamento_min        INTEGER,               -- tempo estimado de deslocamento
  ordem_visita            INTEGER,
  status                  TEXT NOT NULL DEFAULT 'agendado' CHECK (status IN ('agendado','realizado','cancelado')),
  observacoes             TEXT,
  atendimento_id          INTEGER REFERENCES atendimentos(id),
  origem                  TEXT,                  -- 'retorno' ou 'procedimento' quando agendado a partir de um prontuário
  origem_atendimento_id   INTEGER REFERENCES atendimentos(id),
  cancelado_motivo        TEXT,
  cancelado_por           INTEGER REFERENCES usuarios(id),
  criado_por              INTEGER REFERENCES usuarios(id),
  criado_em               TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_agenda_inicio ON agenda(inicio);

-- ---------------------------------------------------------------------
-- 2. ATENDIMENTO E PRONTUÁRIO CLÍNICO
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS atendimentos (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  numero             TEXT NOT NULL UNIQUE,      -- gerado pelo sistema, sem edição manual
  animal_id          INTEGER NOT NULL REFERENCES animais(id),
  tutor_id           INTEGER NOT NULL REFERENCES tutores(id),
  veterinario_id     INTEGER NOT NULL REFERENCES usuarios(id),
  unidade_id         INTEGER REFERENCES unidades(id),
  data               TEXT NOT NULL,
  hora               TEXT,
  local              TEXT,
  tipo               TEXT NOT NULL,             -- domiciliar, clinica, consultorio, outro (lista configurável)
  tipo_outro         TEXT,
  forma              TEXT NOT NULL DEFAULT 'particular' CHECK (forma IN ('particular','convenio')),
  convenio_id        INTEGER REFERENCES convenios(id),
  origem             TEXT,                      -- "Como soube da DOPET"
  origem_outro       TEXT,
  status             TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','em_andamento','concluido','cancelado')),
  mostrar_domiciliar INTEGER NOT NULL DEFAULT 0,
  dados              TEXT NOT NULL DEFAULT '{}',-- JSON com as seções textuais do prontuário
  versao             INTEGER NOT NULL DEFAULT 1,
  concluido_em       TEXT,
  concluido_por      INTEGER REFERENCES usuarios(id),
  cancelado_em       TEXT,
  cancelado_por      INTEGER REFERENCES usuarios(id),
  cancelado_motivo   TEXT,
  criado_em          TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  criado_por         INTEGER REFERENCES usuarios(id),
  atualizado_em      TEXT,
  atualizado_por     INTEGER REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS idx_atend_animal ON atendimentos(animal_id);
CREATE INDEX IF NOT EXISTS idx_atend_vet ON atendimentos(veterinario_id);
CREATE INDEX IF NOT EXISTS idx_atend_data ON atendimentos(data);

-- Versões anteriores preservadas a cada correção de prontuário concluído
CREATE TABLE IF NOT EXISTS atendimento_versoes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id  INTEGER NOT NULL REFERENCES atendimentos(id),
  versao          INTEGER NOT NULL,
  snapshot        TEXT NOT NULL,   -- JSON com o conteúdo completo da versão anterior
  justificativa   TEXT NOT NULL,
  corrigido_por   INTEGER NOT NULL REFERENCES usuarios(id),
  corrigido_em    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TRIGGER IF NOT EXISTS versoes_sem_update BEFORE UPDATE ON atendimento_versoes
BEGIN SELECT RAISE(ABORT, 'Versões anteriores não podem ser alteradas.'); END;
CREATE TRIGGER IF NOT EXISTS versoes_sem_delete BEFORE DELETE ON atendimento_versoes
BEGIN SELECT RAISE(ABORT, 'Versões anteriores não podem ser excluídas.'); END;

-- 2.5 Parâmetros aferidos (valor, unidade, horário, quem aferiu)
CREATE TABLE IF NOT EXISTS atendimento_parametros (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id  INTEGER NOT NULL REFERENCES atendimentos(id),
  parametro_id    INTEGER REFERENCES parametros_clinicos(id),
  nome            TEXT NOT NULL,
  valor           TEXT,
  unidade         TEXT,
  aferido_em      TEXT,
  aferido_por     INTEGER REFERENCES usuarios(id),
  observacao      TEXT,
  removido        INTEGER NOT NULL DEFAULT 0
);

-- 2.6 Exames
CREATE TABLE IF NOT EXISTS exames (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id    INTEGER REFERENCES atendimentos(id),
  animal_id         INTEGER NOT NULL REFERENCES animais(id),
  tipo              TEXT NOT NULL,
  data_solicitacao  TEXT,
  solicitante_id    INTEGER REFERENCES usuarios(id),
  laboratorio       TEXT,
  status            TEXT NOT NULL DEFAULT 'solicitado' CHECK (status IN ('solicitado','realizado','resultado_recebido')),
  data_realizacao   TEXT,
  resultado_texto   TEXT,
  conclusao         TEXT,     -- conclusão do profissional
  removido          INTEGER NOT NULL DEFAULT 0,
  criado_por        INTEGER REFERENCES usuarios(id),
  criado_em         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- 2.6 Anexos (remoção apenas lógica, com auditoria)
CREATE TABLE IF NOT EXISTS anexos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id   INTEGER REFERENCES atendimentos(id),
  animal_id        INTEGER REFERENCES animais(id),
  exame_id         INTEGER REFERENCES exames(id),
  nome_original    TEXT NOT NULL,
  arquivo          TEXT NOT NULL,
  mime             TEXT,
  tamanho          INTEGER,
  descricao        TEXT,
  enviado_por      INTEGER REFERENCES usuarios(id),
  enviado_em       TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  removido_em      TEXT,
  removido_por     INTEGER REFERENCES usuarios(id),
  removido_motivo  TEXT
);

-- 2.7 Prescrições/receitas (o sistema não sugere doses)
CREATE TABLE IF NOT EXISTS prescricoes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id  INTEGER NOT NULL REFERENCES atendimentos(id),
  modelo_id       INTEGER REFERENCES modelos_documento(id),
  observacoes     TEXT,
  removido        INTEGER NOT NULL DEFAULT 0,
  criado_por      INTEGER REFERENCES usuarios(id),
  criado_em       TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS prescricao_itens (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  prescricao_id  INTEGER NOT NULL REFERENCES prescricoes(id) ON DELETE CASCADE,
  item           TEXT NOT NULL,
  apresentacao   TEXT,
  posologia      TEXT,
  orientacoes    TEXT,
  ordem          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS procedimentos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id  INTEGER NOT NULL REFERENCES atendimentos(id),
  descricao       TEXT NOT NULL,
  situacao        TEXT NOT NULL DEFAULT 'realizado' CHECK (situacao IN ('realizado','agendado')),
  data            TEXT,
  profissional_id INTEGER REFERENCES usuarios(id),
  observacao      TEXT,
  agenda_id       INTEGER REFERENCES agenda(id),   -- agendamento criado para este procedimento
  removido        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS encaminhamentos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id  INTEGER NOT NULL REFERENCES atendimentos(id),
  destino         TEXT NOT NULL,      -- profissional / serviço
  especialidade   TEXT,
  motivo          TEXT,
  data            TEXT,
  removido        INTEGER NOT NULL DEFAULT 0
);

-- 2.9 Assinaturas / ciência
CREATE TABLE IF NOT EXISTS assinaturas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id  INTEGER NOT NULL REFERENCES atendimentos(id),
  papel           TEXT NOT NULL CHECK (papel IN ('veterinario','responsavel')),
  modo            TEXT NOT NULL CHECK (modo IN ('tela','digitalizada','eletronica','ciencia')),
  nome            TEXT,
  imagem          TEXT,           -- data URL (assinatura em tela / digitalizada)
  registrado_por  INTEGER NOT NULL REFERENCES usuarios(id),
  registrado_em   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ---------------------------------------------------------------------
-- 5. FINANCEIRO
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS catalogo (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo        TEXT NOT NULL CHECK (tipo IN ('servico','produto')),
  nome        TEXT NOT NULL,
  codigo      TEXT,
  valor       REAL,                      -- valor de tabela, editável pela responsável
  produto_id  INTEGER REFERENCES produtos(id),
  ativo       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS lancamentos (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  numero                  TEXT NOT NULL UNIQUE,
  data                    TEXT NOT NULL,
  atendimento_id          INTEGER REFERENCES atendimentos(id),
  animal_id               INTEGER REFERENCES animais(id),
  tutor_id                INTEGER REFERENCES tutores(id),
  profissional_id         INTEGER REFERENCES usuarios(id),
  tipo_atendimento        TEXT,
  forma                   TEXT NOT NULL DEFAULT 'particular' CHECK (forma IN ('particular','convenio')),
  convenio_id             INTEGER REFERENCES convenios(id),
  -- Desconto sobre o total
  desconto_tipo           TEXT CHECK (desconto_tipo IN ('valor','percentual')),
  desconto_valor          REAL,
  desconto_justificativa  TEXT,
  desconto_por            INTEGER REFERENCES usuarios(id),
  desconto_em             TEXT,
  desconto_autorizado_por INTEGER REFERENCES usuarios(id),
  subtotal                REAL NOT NULL DEFAULT 0,  -- soma dos itens (já com desconto por item)
  total                   REAL NOT NULL DEFAULT 0,  -- FATURADO (após descontos)
  status                  TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','quitado','baixado','cancelado')),
  baixa_justificativa     TEXT,
  baixa_por               INTEGER REFERENCES usuarios(id),
  baixa_em                TEXT,
  cancelado_motivo        TEXT,
  cancelado_por           INTEGER REFERENCES usuarios(id),
  cancelado_em            TEXT,
  observacoes             TEXT,
  criado_por              INTEGER REFERENCES usuarios(id),
  criado_em               TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_lanc_data ON lancamentos(data);
CREATE TRIGGER IF NOT EXISTS lancamentos_sem_delete BEFORE DELETE ON lancamentos
BEGIN SELECT RAISE(ABORT, 'Lançamentos não são apagados; use cancelamento.'); END;

CREATE TABLE IF NOT EXISTS lancamento_itens (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  lancamento_id           INTEGER NOT NULL REFERENCES lancamentos(id),
  catalogo_id             INTEGER REFERENCES catalogo(id),
  tipo                    TEXT NOT NULL CHECK (tipo IN ('servico','produto')),
  descricao               TEXT NOT NULL,
  quantidade              REAL NOT NULL DEFAULT 1,
  valor_unitario          REAL NOT NULL DEFAULT 0,
  valor_catalogo          REAL,               -- valor de tabela no momento do lançamento
  valor_alterado_por      INTEGER REFERENCES usuarios(id),
  desconto_tipo           TEXT CHECK (desconto_tipo IN ('valor','percentual')),
  desconto_valor          REAL,
  desconto_justificativa  TEXT,
  desconto_por            INTEGER REFERENCES usuarios(id),
  total                   REAL NOT NULL DEFAULT 0,
  observacoes             TEXT
);

CREATE TABLE IF NOT EXISTS pagamentos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  lancamento_id       INTEGER NOT NULL REFERENCES lancamentos(id),
  data                TEXT NOT NULL,
  valor               REAL NOT NULL,
  forma_pagamento_id  INTEGER REFERENCES formas_pagamento(id),
  observacao          TEXT,
  registrado_por      INTEGER NOT NULL REFERENCES usuarios(id),
  registrado_em       TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  estornado_em        TEXT,
  estornado_por       INTEGER REFERENCES usuarios(id),
  estorno_motivo      TEXT
);
CREATE TRIGGER IF NOT EXISTS pagamentos_sem_delete BEFORE DELETE ON pagamentos
BEGIN SELECT RAISE(ABORT, 'Pagamentos não são apagados; use estorno.'); END;

-- 5.7 Comissões e repasses: SOMENTE ESTRUTURA (decisão pendente da responsável)
CREATE TABLE IF NOT EXISTS comissao_regras (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  profissional_id    INTEGER NOT NULL REFERENCES usuarios(id),
  modalidade         TEXT CHECK (modalidade IN ('percentual','valor')),
  valor              REAL,
  base               TEXT CHECK (base IN ('faturado','recebido','item')),
  catalogo_tipo      TEXT CHECK (catalogo_tipo IN ('servico','produto')),
  catalogo_id        INTEGER REFERENCES catalogo(id),
  momento            TEXT CHECK (momento IN ('lancamento','recebimento','fechamento')),
  tratamento_descontos TEXT,
  tratamento_cancelamentos TEXT,
  vigencia_inicio    TEXT,
  vigencia_fim       TEXT,
  ativo              INTEGER NOT NULL DEFAULT 1,
  criado_por         INTEGER REFERENCES usuarios(id),
  criado_em          TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS repasse_regras (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  parceiro           TEXT NOT NULL,
  modalidade         TEXT CHECK (modalidade IN ('percentual','valor')),
  valor              REAL,
  base               TEXT,
  catalogo_id        INTEGER REFERENCES catalogo(id),
  momento            TEXT,
  vigencia_inicio    TEXT,
  vigencia_fim       TEXT,
  observacoes        TEXT,
  ativo              INTEGER NOT NULL DEFAULT 1,
  criado_em          TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ---------------------------------------------------------------------
-- 6. ESTOQUE
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS produtos (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nome              TEXT NOT NULL,
  codigo            TEXT UNIQUE,
  categoria         TEXT,
  unidade_medida    TEXT,
  apresentacao      TEXT,
  observacoes       TEXT,
  estoque_minimo    REAL,
  estoque_desejado  REAL,
  controlado        INTEGER NOT NULL DEFAULT 0,  -- controlado / uso restrito (informativo)
  kit_visita        INTEGER NOT NULL DEFAULT 0,  -- acompanha visitas domiciliares
  fornecedor        TEXT,
  custo             REAL,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS lotes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_id  INTEGER NOT NULL REFERENCES produtos(id),
  lote        TEXT NOT NULL,
  validade    TEXT,
  criado_em   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (produto_id, lote)
);

-- Movimentações são imutáveis: correção somente por movimentação inversa
CREATE TABLE IF NOT EXISTS movimentacoes (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_id          INTEGER NOT NULL REFERENCES produtos(id),
  lote_id             INTEGER REFERENCES lotes(id),
  tipo                TEXT NOT NULL CHECK (tipo IN ('entrada','saida','ajuste','perda','inventario','correcao')),
  motivo              TEXT,        -- compra, doação, devolução, consumo_atendimento, uso_interno, transferencia, vencimento, quebra, avaria, outro...
  quantidade          REAL NOT NULL,  -- com sinal (+ entrada / - saída)
  saldo_apos          REAL NOT NULL,
  saldo_lote_apos     REAL,
  data                TEXT NOT NULL,
  referencia          TEXT,        -- nota / documento
  atendimento_id      INTEGER REFERENCES atendimentos(id),
  animal_id           INTEGER REFERENCES animais(id),
  profissional_id     INTEGER REFERENCES usuarios(id),
  inventario_id       INTEGER REFERENCES inventarios(id),
  corrige_id          INTEGER REFERENCES movimentacoes(id),
  justificativa       TEXT,
  usuario_id          INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em           TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_mov_produto ON movimentacoes(produto_id);
CREATE TRIGGER IF NOT EXISTS mov_sem_update BEFORE UPDATE ON movimentacoes
BEGIN SELECT RAISE(ABORT, 'Movimentações não são editadas; registre uma movimentação inversa.'); END;
CREATE TRIGGER IF NOT EXISTS mov_sem_delete BEFORE DELETE ON movimentacoes
BEGIN SELECT RAISE(ABORT, 'Movimentações não são excluídas.'); END;

CREATE TABLE IF NOT EXISTS inventarios (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  data          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','aprovado','cancelado')),
  observacoes   TEXT,
  criado_por    INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  aprovado_por  INTEGER REFERENCES usuarios(id),
  aprovado_em   TEXT
);
CREATE TABLE IF NOT EXISTS inventario_itens (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  inventario_id       INTEGER NOT NULL REFERENCES inventarios(id) ON DELETE CASCADE,
  produto_id          INTEGER NOT NULL REFERENCES produtos(id),
  saldo_sistema       REAL NOT NULL,
  quantidade_contada  REAL,
  diferenca           REAL,
  contado_por         INTEGER REFERENCES usuarios(id),
  contado_em          TEXT,
  UNIQUE (inventario_id, produto_id)
);
