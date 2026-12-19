/** Áreas/módulos sujeitos à matriz de permissões (itens 4.4 e 4.6 do roteiro). */
const MODULOS = {
  clinico: 'Dados clínicos (prontuário, histórico, exames, anexos)',
  agenda: 'Agenda',
  cadastro: 'Cadastro (responsáveis, animais, convênios)',
  dados_sensiveis: 'Dados sensíveis do responsável (CPF, endereço, contato)',
  financeiro: 'Financeiro (lançamentos, recebimentos, pendências)',
  comissoes: 'Comissões e repasses',
  relatorios: 'Relatórios',
  estoque: 'Estoque (produtos, movimentações)',
  estoque_ajustes: 'Estoque — ajustes e inventários',
  usuarios: 'Usuários, perfis e permissões',
  configuracoes: 'Configurações do sistema',
  auditoria: 'Trilha de auditoria',
};

const ACOES = {
  visualizar: 'Abre e lê o registro, sem alterar.',
  criar: 'Inclui novo registro no módulo.',
  editar: 'Altera registro ainda em andamento ou não concluído.',
  corrigir: 'Altera registro já concluído, sempre com justificativa e registro em auditoria.',
  excluir: 'Remove ou inativa registro, conforme a regra do módulo.',
  imprimir: 'Gera versão impressa do registro.',
  exportar: 'Gera arquivo (PDF, planilha) com o conteúdo do módulo.',
};

/** Configurações padrão — TODOS os valores são editáveis pela responsável (item 7). */
const CONFIG_PADRAO = {
  clinica: { nome: 'DoPet', endereco: '', telefone: '', documento: '' },
  seguranca: {
    senha_tamanho_minimo: 8,
    senha_exigir_maiuscula: true,
    senha_exigir_numero: true,
    senha_exigir_simbolo: false,
    senha_troca_dias: 0, // 0 = sem troca periódica
    senha_historico: 3, // quantas senhas anteriores não podem ser repetidas
    sessao_inatividade_min: 30,
    sessao_aviso_seg: 60,
    login_max_tentativas: 5,
    login_bloqueio_min: 15,
    sessao_unica: false,
    mfa_obrigatorio: false,
    responsavel_permissoes: 'Administrador do sistema',
  },
  anexos: {
    tipos_permitidos: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    tamanho_max_mb: 10,
  },
  prontuario: {
    campos_obrigatorios_conclusao: [], // ex.: ['queixa','diagnostico']
    campos_ocultos: [], // campos opcionais ocultados
    domiciliar_sempre_disponivel: false,
    assinatura_modo_veterinario: 'ciencia', // tela | digitalizada | eletronica | ciencia
    assinatura_modo_responsavel: 'ciencia',
    exigir_assinatura_responsavel: false,
  },
  financeiro: {
    exigir_justificativa_desconto: true,
  },
  estoque: {
    alerta_vencimento_dias: 30,
    dias_sem_movimentacao: 90,
    inventario_periodicidade_dias: 0, // 0 = sem alerta de período sem inventário
    movimentar_vencido: 'avisar', // avisar | bloquear
  },
  auditoria: { prazo_guarda: 'A definir pela responsável' },
};

/** Campos textuais do prontuário (usados para obrigatoriedade/ocultação configurável). */
const CAMPOS_PRONTUARIO = {
  queixa: 'Queixa principal',
  inicio_evolucao: 'Início e evolução',
  historico_medico: 'Histórico médico e cirúrgico',
  medicamentos_uso: 'Medicamentos e suplementos em uso',
  alimentacao: 'Alimentação, ambiente e rotina',
  alergias: 'Alergias ou reações conhecidas',
  relato_responsavel: 'Informações relatadas pelo responsável',
  estado_geral: 'Estado geral',
  comportamento: 'Comportamento',
  problemas: 'Lista de problemas',
  hipoteses: 'Hipóteses / avaliação clínica',
  diagnostico: 'Diagnóstico',
  plano_terapeutico: 'Plano terapêutico',
  orientacoes: 'Orientações ao responsável',
  retorno: 'Retorno recomendado',
  sinais_alerta: 'Sinais de alerta explicados',
  duvidas: 'Dúvidas do responsável e respostas',
  compreensao_confirmada: 'Confirmação de compreensão',
  observacoes_finais: 'Observações adicionais',
};

module.exports = { MODULOS, ACOES, CONFIG_PADRAO, CAMPOS_PRONTUARIO };
