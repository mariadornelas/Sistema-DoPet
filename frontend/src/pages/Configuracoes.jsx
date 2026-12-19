import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Carregando, Check, Field, Input, Modal, Page, Select, Tabs, TextArea, useAcao, useApi, invalidarApoio } from '../components/ui';

const TIPOS_LISTA = {
  tipo_atendimento: 'Tipos de atendimento', origem: '“Como soube da DOPET”', temperamento: 'Temperamentos', especie: 'Espécies', porte: 'Portes',
  sistema_exame: 'Sistemas / regiões do exame físico', tipo_exame: 'Tipos de exame', condicao_ambiente: 'Condições do ambiente (domiciliar)',
  limitacao_visita: 'Limitações da visita (domiciliar)', unidade_medida: 'Unidades de medida (estoque)', categoria_produto: 'Categorias de produto', tipo_telefone: 'Tipos de telefone',
};

export default function Configuracoes() {
  const [aba, setAba] = useState('geral');
  return (
    <Page titulo="Configurações" sub="Decisões da responsável (item 7). Toda alteração é registrada na auditoria.">
      <Tabs ativa={aba} onChange={setAba} abas={[['geral', 'Clínica e segurança'], ['prontuario', 'Prontuário'], ['listas', 'Listas de seleção'], ['parametros', 'Parâmetros clínicos'], ['tabelas', 'Convênios, pagamentos e unidades'], ['modelos', 'Modelos de documentos'], ['estoque', 'Estoque e anexos']]} />
      {aba === 'geral' && <Geral />}
      {aba === 'prontuario' && <ProntuarioCfg />}
      {aba === 'listas' && <Listas />}
      {aba === 'parametros' && <Tabela url="/parametros-clinicos" titulo="Parâmetros clínicos" colunas={[['nome', 'Nome'], ['unidade_padrao', 'Unidade padrão'], ['ordem', 'Ordem', 'number']]} />}
      {aba === 'tabelas' && <>
        <Tabela url="/convenios" titulo="Convênios" colunas={[['nome', 'Nome'], ['contato', 'Contato'], ['observacoes', 'Observações']]} />
        <Tabela url="/formas-pagamento" titulo="Formas de pagamento" colunas={[['nome', 'Nome']]} />
        <Tabela url="/unidades" titulo="Unidades / filiais" colunas={[['nome', 'Nome'], ['endereco', 'Endereço']]} />
      </>}
      {aba === 'modelos' && <Modelos />}
      {aba === 'estoque' && <EstoqueAnexos />}
    </Page>
  );
}

function useConfig() {
  const { data, loading, reload } = useApi('/configuracoes');
  const acao = useAcao();
  const salvar = async (chave, valor) => { if (await acao(() => api.put(`/configuracoes/${chave}`, valor), 'Configuração salva.')) { invalidarApoio(); reload(); } };
  return { data, loading, salvar };
}

function Bloco({ titulo, valor, onSalvar, children }) {
  const { pode } = useAuth();
  const [f, setF] = useState(valor);
  useEffect(() => setF(valor), [valor]);
  const set = (k) => (v) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Card titulo={titulo} acoes={pode('configuracoes', 'editar') && <button className="btn sm primary" onClick={() => onSalvar(f)}>Salvar</button>}>
      <fieldset disabled={!pode('configuracoes', 'editar')} style={{ border: 0, padding: 0, margin: 0 }}>{children(f, set)}</fieldset>
    </Card>
  );
}

function Geral() {
  const { data, loading, salvar } = useConfig();
  if (loading) return <Carregando />;
  return (<>
    <Bloco titulo="Dados da clínica (cabeçalho de documentos)" valor={data.clinica} onSalvar={(v) => salvar('clinica', v)}>{(f, set) => (
      <div className="grid">
        <Field label="Nome"><Input value={f.nome} onChange={set('nome')} /></Field>
        <Field label="Documento (CNPJ etc.)" opcional><Input value={f.documento} onChange={set('documento')} /></Field>
        <Field label="Telefone" opcional><Input value={f.telefone} onChange={set('telefone')} /></Field>
        <Field label="Endereço" opcional><Input value={f.endereco} onChange={set('endereco')} /></Field>
      </div>)}</Bloco>
    <Bloco titulo="Política de senha, sessão e bloqueio" valor={data.seguranca} onSalvar={(v) => salvar('seguranca', v)}>{(f, set) => (
      <div className="grid">
        <Field label="Tamanho mínimo da senha"><Input type="number" min="4" value={f.senha_tamanho_minimo} onChange={(v) => set('senha_tamanho_minimo')(Number(v))} /></Field>
        <Field label="Complexidade" span={2}>
          <Check label="Exigir letra maiúscula" checked={f.senha_exigir_maiuscula} onChange={set('senha_exigir_maiuscula')} />
          <Check label="Exigir número" checked={f.senha_exigir_numero} onChange={set('senha_exigir_numero')} />
          <Check label="Exigir símbolo" checked={f.senha_exigir_simbolo} onChange={set('senha_exigir_simbolo')} />
        </Field>
        <Field label="Histórico (senhas que não podem repetir)"><Input type="number" min="0" value={f.senha_historico} onChange={(v) => set('senha_historico')(Number(v))} /></Field>
        <Field label="Troca periódica (dias)" hint="0 = sem troca periódica"><Input type="number" min="0" value={f.senha_troca_dias} onChange={(v) => set('senha_troca_dias')(Number(v))} /></Field>
        <Field label="Encerrar sessão após inatividade (min)"><Input type="number" min="1" value={f.sessao_inatividade_min} onChange={(v) => set('sessao_inatividade_min')(Number(v))} /></Field>
        <Field label="Aviso antes do encerramento (s)"><Input type="number" min="10" value={f.sessao_aviso_seg} onChange={(v) => set('sessao_aviso_seg')(Number(v))} /></Field>
        <Field label="Tentativas de login antes do bloqueio"><Input type="number" min="1" value={f.login_max_tentativas} onChange={(v) => set('login_max_tentativas')(Number(v))} /></Field>
        <Field label="Duração do bloqueio temporário (min)"><Input type="number" min="1" value={f.login_bloqueio_min} onChange={(v) => set('login_bloqueio_min')(Number(v))} /></Field>
        <Field label="Acessos simultâneos" span={2}><Check label="Permitir apenas um acesso ativo por usuário" checked={f.sessao_unica} onChange={set('sessao_unica')} /></Field>
        <Field label="Segundo fator" span={2}><Check label="Exigir que usuários mantenham o 2º fator ativo" checked={f.mfa_obrigatorio} onChange={set('mfa_obrigatorio')} /></Field>
        <Field label="Responsável pelo cadastro de usuários e permissões" span={2}><Input value={f.responsavel_permissoes} onChange={set('responsavel_permissoes')} /></Field>
      </div>)}</Bloco>
    <Bloco titulo="Guarda de registros" valor={data.auditoria} onSalvar={(v) => salvar('auditoria', v)}>{(f, set) => (
      <Field label="Prazo de guarda da trilha de auditoria e dos prontuários" hint="Registro da decisão da responsável. O sistema não exclui registros automaticamente."><Input value={f.prazo_guarda} onChange={set('prazo_guarda')} /></Field>
    )}</Bloco>
    <Bloco titulo="Financeiro" valor={data.financeiro} onSalvar={(v) => salvar('financeiro', v)}>{(f, set) => (
      <Check label="Exigir justificativa para qualquer desconto" checked={f.exigir_justificativa_desconto} onChange={set('exigir_justificativa_desconto')} />
    )}</Bloco>
  </>);
}

function ProntuarioCfg() {
  const { data, loading, salvar } = useConfig();
  if (loading) return <Carregando />;
  const campos = data.campos_prontuario;
  const modos = [{ value: 'ciencia', label: 'Registro de ciência (data, hora, usuário)' }, { value: 'tela', label: 'Assinatura em tela' }, { value: 'digitalizada', label: 'Assinatura digitalizada' }];
  return (
    <Bloco titulo="Comportamento do prontuário" valor={data.prontuario} onSalvar={(v) => salvar('prontuario', v)}>{(f, set) => {
      const toggle = (lista, k) => { const s = new Set(f[lista] || []); s.has(k) ? s.delete(k) : s.add(k); set(lista)([...s]); };
      return (<>
        <p className="small mute">Nenhum campo obrigatório impede salvar o rascunho: a obrigatoriedade vale apenas para concluir o atendimento. Campos opcionais podem ser ocultados.</p>
        <div className="tabela-wrap"><table className="matriz">
          <thead><tr><th>Campo</th><th>Obrigatório para concluir</th><th>Ocultar</th></tr></thead>
          <tbody>{Object.entries(campos).map(([k, l]) => (
            <tr key={k}><td>{l}</td>
              <td><input type="checkbox" checked={(f.campos_obrigatorios_conclusao || []).includes(k)} onChange={() => toggle('campos_obrigatorios_conclusao', k)} disabled={(f.campos_ocultos || []).includes(k)} /></td>
              <td><input type="checkbox" checked={(f.campos_ocultos || []).includes(k)} onChange={() => toggle('campos_ocultos', k)} disabled={(f.campos_obrigatorios_conclusao || []).includes(k)} /></td></tr>))}</tbody>
        </table></div>
        <div className="grid" style={{ marginTop: 16 }}>
          <Field label="Assinatura do médico-veterinário"><Select value={f.assinatura_modo_veterinario} onChange={set('assinatura_modo_veterinario')} options={modos} vazio={false} /></Field>
          <Field label="Assinatura/ciência do responsável"><Select value={f.assinatura_modo_responsavel} onChange={set('assinatura_modo_responsavel')} options={modos} vazio={false} /></Field>
          <Field label="Conclusão" span={2}><Check label="Exigir assinatura/ciência do responsável para concluir" checked={f.exigir_assinatura_responsavel} onChange={set('exigir_assinatura_responsavel')} /></Field>
          <Field label="Bloco domiciliar" span={4}><Check label="Permitir abrir o bloco de atendimento domiciliar também em outros tipos de atendimento" checked={f.domiciliar_sempre_disponivel} onChange={set('domiciliar_sempre_disponivel')} /></Field>
        </div>
      </>);
    }}</Bloco>
  );
}

function EstoqueAnexos() {
  const { data, loading, salvar } = useConfig();
  if (loading) return <Carregando />;
  return (<>
    <Bloco titulo="Estoque — alertas e vencimentos" valor={data.estoque} onSalvar={(v) => salvar('estoque', v)}>{(f, set) => (
      <div className="grid">
        <Field label="Antecedência do alerta de vencimento (dias)"><Input type="number" min="0" value={f.alerta_vencimento_dias} onChange={(v) => set('alerta_vencimento_dias')(Number(v))} /></Field>
        <Field label="Alerta de produto sem movimentação (dias)" hint="0 = desativado"><Input type="number" min="0" value={f.dias_sem_movimentacao} onChange={(v) => set('dias_sem_movimentacao')(Number(v))} /></Field>
        <Field label="Periodicidade de inventário (dias)" hint="0 = sem alerta"><Input type="number" min="0" value={f.inventario_periodicidade_dias} onChange={(v) => set('inventario_periodicidade_dias')(Number(v))} /></Field>
        <Field label="Saída de item vencido"><Select value={f.movimentar_vencido} onChange={set('movimentar_vencido')} vazio={false} options={[{ value: 'avisar', label: 'Apenas avisar (exige confirmação)' }, { value: 'bloquear', label: 'Bloquear' }]} /></Field>
      </div>)}</Bloco>
    <Bloco titulo="Anexos" valor={data.anexos} onSalvar={(v) => salvar('anexos', v)}>{(f, set) => (
      <div className="grid g2">
        <Field label="Tipos de arquivo permitidos (MIME, separados por vírgula)" hint="Vazio = todos"><Input value={(f.tipos_permitidos || []).join(', ')} onChange={(v) => set('tipos_permitidos')(v.split(',').map((x) => x.trim()).filter(Boolean))} /></Field>
        <Field label="Tamanho máximo por arquivo (MB)"><Input type="number" min="1" value={f.tamanho_max_mb} onChange={(v) => set('tamanho_max_mb')(Number(v))} /></Field>
      </div>)}</Bloco>
  </>);
}

/** Tabela de apoio simples (CRUD com ativo/inativo). */
function Tabela({ url, titulo, colunas, filtro, extra = {} }) {
  const { pode } = useAuth();
  const acao = useAcao();
  const { data, loading, reload } = useApi(url + (filtro ? `?${filtro}` : ''));
  const [novo, setNovo] = useState({});
  const salvar = async (item) => { if (await acao(() => (item.id ? api.put(`${url}/${item.id}`, item) : api.post(url, { ...item, ...extra })), 'Salvo.')) { invalidarApoio(); setNovo({}); reload(); } };
  if (loading) return <Carregando />;
  return (
    <Card titulo={titulo}>
      <div className="tabela-wrap"><table>
        <thead><tr>{colunas.map(([k, l]) => <th key={k}>{l}</th>)}<th>Ativo</th><th></th></tr></thead>
        <tbody>
          {data.map((r) => <LinhaTabela key={r.id} r={r} colunas={colunas} onSalvar={salvar} pode={pode('configuracoes', 'editar')} />)}
          {pode('configuracoes', 'criar') && <tr>{colunas.map(([k, l, t]) => <td key={k}><Input type={t || 'text'} placeholder={`Novo: ${l.toLowerCase()}`} value={novo[k]} onChange={(v) => setNovo({ ...novo, [k]: v })} /></td>)}<td></td>
            <td><button className="btn sm primary" disabled={!novo[colunas[0][0]]} onClick={() => salvar({ ...novo, ativo: 1 })}>Adicionar</button></td></tr>}
        </tbody>
      </table></div>
    </Card>
  );
}

function LinhaTabela({ r, colunas, onSalvar, pode }) {
  const [f, setF] = useState(r);
  const mudou = JSON.stringify(f) !== JSON.stringify(r);
  return (
    <tr>
      {colunas.map(([k, , t]) => <td key={k}><Input type={t || 'text'} value={f[k]} onChange={(v) => setF({ ...f, [k]: v })} disabled={!pode} /></td>)}
      <td><input type="checkbox" checked={!!f.ativo} disabled={!pode} onChange={(e) => onSalvar({ ...f, ativo: e.target.checked })} /></td>
      <td>{mudou && <button className="btn sm" onClick={() => onSalvar(f)}>Salvar</button>}</td>
    </tr>
  );
}

function Listas() {
  const [tipo, setTipo] = useState('tipo_atendimento');
  return (<>
    <Card>
      <Field label="Lista"><Select value={tipo} onChange={setTipo} vazio={false} options={Object.entries(TIPOS_LISTA).map(([value, label]) => ({ value, label }))} /></Field>
      {tipo === 'tipo_atendimento' && <p className="small mute">O código “domiciliar” habilita o bloco domiciliar; o código “outro” habilita o campo de texto livre.</p>}
      {tipo === 'origem' && <p className="small mute">Um item com código “outro” habilita o campo de texto livre.</p>}
    </Card>
    <Tabela key={tipo} url="/listas" filtro={`tipo=${tipo}`} extra={{ tipo }} titulo={TIPOS_LISTA[tipo]} colunas={[['valor', 'Valor'], ['codigo', 'Código (opcional)'], ['ordem', 'Ordem', 'number']]} />
  </>);
}

function Modelos() {
  const { pode } = useAuth();
  const acao = useAcao();
  const { data, loading, reload } = useApi('/modelos-documento');
  const [edit, setEdit] = useState(null);
  const salvar = async () => { if (await acao(() => (edit.id ? api.put(`/modelos-documento/${edit.id}`, edit) : api.post('/modelos-documento', edit)), 'Modelo salvo.')) { invalidarApoio(); setEdit(null); reload(); } };
  if (loading) return <Carregando />;
  return (
    <Card titulo="Modelos de documentos" acoes={pode('configuracoes', 'criar') && <button className="btn sm" onClick={() => setEdit({ tipo: 'receita', ativo: 1 })}>+ Modelo</button>}>
      <p className="small mute">Variáveis disponíveis: {'{clinica} {veterinario} {registro} {animal} {responsavel} {data}'}. O sistema não sugere doses nem conteúdo clínico.</p>
      <table><thead><tr><th>Tipo</th><th>Nome</th><th>Situação</th></tr></thead>
        <tbody>{data.map((m) => <tr key={m.id} className="click" onClick={() => setEdit(m)}><td>{m.tipo}</td><td>{m.nome}</td><td>{m.ativo ? 'Ativo' : <Badge v="Inativo" tom="mute" />}</td></tr>)}</tbody></table>
      {edit && (
        <Modal titulo="Modelo de documento" largo onClose={() => setEdit(null)} acoes={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button>{pode('configuracoes', 'editar') && <button className="btn primary" onClick={salvar}>Salvar</button>}</>}>
          <div className="grid g2">
            <Field label="Tipo"><Select value={edit.tipo} onChange={(v) => setEdit({ ...edit, tipo: v })} vazio={false} options={[{ value: 'receita', label: 'Receita' }, { value: 'atestado', label: 'Atestado' }, { value: 'termo', label: 'Termo de ciência' }, { value: 'prontuario', label: 'Prontuário impresso' }]} /></Field>
            <Field label="Nome"><Input value={edit.nome} onChange={(v) => setEdit({ ...edit, nome: v })} /></Field>
            <Field label="Cabeçalho" span={2}><TextArea rows={2} value={edit.cabecalho} onChange={(v) => setEdit({ ...edit, cabecalho: v })} /></Field>
            <Field label="Corpo" span={2}><TextArea rows={6} value={edit.corpo} onChange={(v) => setEdit({ ...edit, corpo: v })} /></Field>
            <Field label="Rodapé" span={2}><TextArea rows={2} value={edit.rodape} onChange={(v) => setEdit({ ...edit, rodape: v })} /></Field>
            <Field label="Situação"><Check label="Ativo" checked={edit.ativo} onChange={(v) => setEdit({ ...edit, ativo: v })} /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}
