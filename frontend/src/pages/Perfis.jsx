import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Carregando, Check, Field, Input, Modal, Page, Select, TextArea, useAcao, useApi, Vazio } from '../components/ui';

const ESCOPOS = [
  { value: 'todos', label: 'Todos os prontuários da clínica' },
  { value: 'unidade', label: 'Próprios + da sua unidade' },
  { value: 'proprios', label: 'Somente atendimentos do próprio profissional' },
];
const ROT_ACAO = { visualizar: 'Ver', criar: 'Criar', editar: 'Editar', corrigir: 'Corrigir', excluir: 'Excluir', imprimir: 'Imprimir', exportar: 'Exportar' };

/** Resumo legível do que o perfil pode fazer. */
function resumo(perfil, modulos) {
  const linhas = Object.entries(perfil.permissoes || {}).filter(([, a]) => a.length).map(([m, a]) => `${modulos[m] || m}: ${a.map((x) => ROT_ACAO[x]).join(', ')}`);
  return linhas.length ? linhas : ['Nenhuma permissão concedida.'];
}

export default function Perfis() {
  const { pode } = useAuth();
  const { data, loading, reload } = useApi('/perfis');
  const { data: cat } = useApi('/permissoes/catalogo');
  const [edit, setEdit] = useState(null);
  if (loading || !cat) return <Page titulo="Perfis e permissões"><Carregando /></Page>;
  return (
    <Page titulo="Perfis e permissões" sub="Perfis não são fixos: crie, nomeie, edite e desative conforme a rotina. Um usuário pode acumular perfis (permissões somadas)."
      acoes={pode('usuarios', 'criar') && <button className="btn primary" onClick={() => setEdit({ nome: '', escopo_prontuario: 'proprios', ativo: 1, permissoes: {} })}>+ Novo perfil</button>}>
      {!data.length ? <Vazio /> : data.map((p) => (
        <Card key={p.id} titulo={<>{p.nome} {!p.ativo && <Badge v="Inativo" tom="mute" />}</>} acoes={<>
          <span className="mute small">{p.usuarios} usuário(s)</span>
          {pode('usuarios', 'editar') && <button className="btn sm" onClick={() => setEdit(JSON.parse(JSON.stringify(p)))}>Editar matriz</button>}
          {pode('usuarios', 'criar') && <button className="btn sm" onClick={() => setEdit({ ...JSON.parse(JSON.stringify(p)), id: undefined, nome: `${p.nome} (cópia)` })}>Duplicar</button>}
        </>}>
          {p.descricao && <p className="small mute" style={{ marginTop: 0 }}>{p.descricao}</p>}
          <div className="small"><strong>Escopo de prontuários:</strong> {ESCOPOS.find((e) => e.value === p.escopo_prontuario)?.label}
            {' · '}<strong>Limite de desconto:</strong> {p.limite_desconto_percentual != null ? `${p.limite_desconto_percentual}%` : 'não configurado'}</div>
          <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18 }}>{resumo(p, cat.modulos).map((l) => <li key={l}>{l}</li>)}</ul>
        </Card>
      ))}
      {edit && <MatrizModal p={edit} cat={cat} onClose={(ok) => { setEdit(null); if (ok) reload(); }} />}
    </Page>
  );
}

function MatrizModal({ p, cat, onClose }) {
  const acao = useAcao();
  const [f, setF] = useState(p);
  const acoes = Object.keys(cat.acoes);
  const tem = (m, a) => (f.permissoes[m] || []).includes(a);
  const toggle = (m, a) => {
    const atual = new Set(f.permissoes[m] || []);
    atual.has(a) ? atual.delete(a) : atual.add(a);
    setF({ ...f, permissoes: { ...f.permissoes, [m]: [...atual] } });
  };
  const linha = (m, on) => setF({ ...f, permissoes: { ...f.permissoes, [m]: on ? [...acoes] : [] } });
  const salvar = async () => { if (await acao(() => (f.id ? api.put(`/perfis/${f.id}`, f) : api.post('/perfis', f)), 'Perfil salvo. Alteração registrada em auditoria.')) onClose(true); };
  return (
    <Modal titulo={f.id ? `Perfil: ${p.nome}` : 'Novo perfil'} largo onClose={() => onClose(false)} acoes={<><button className="btn" onClick={() => onClose(false)}>Cancelar</button><button className="btn primary" onClick={salvar}>Salvar</button></>}>
      <div className="grid">
        <Field label="Nome" span={2}><Input value={f.nome} onChange={(v) => setF({ ...f, nome: v })} /></Field>
        <Field label="Escopo de acesso aos prontuários" span={2}><Select value={f.escopo_prontuario} onChange={(v) => setF({ ...f, escopo_prontuario: v })} options={ESCOPOS} vazio={false} /></Field>
        <Field label="Descrição" span={3}><TextArea rows={2} value={f.descricao} onChange={(v) => setF({ ...f, descricao: v })} /></Field>
        <Field label="Limite de desconto (%)" opcional hint="Vazio = não configurado. Acima do limite, exige autorização."><Input type="number" step="0.01" value={f.limite_desconto_percentual} onChange={(v) => setF({ ...f, limite_desconto_percentual: v })} /></Field>
        {f.id && <Field label="Situação"><Check label="Perfil ativo" checked={f.ativo} onChange={(v) => setF({ ...f, ativo: v })} /></Field>}
      </div>
      <h3 style={{ fontSize: 15, margin: '16px 0 8px' }}>Matriz de permissões (módulos × ações)</h3>
      <div className="tabela-wrap">
        <table className="matriz">
          <thead><tr><th>Módulo / área</th>{acoes.map((a) => <th key={a} title={cat.acoes[a]}>{ROT_ACAO[a]}</th>)}<th>Todas</th></tr></thead>
          <tbody>{Object.entries(cat.modulos).map(([m, label]) => (
            <tr key={m}>
              <td className="small">{label}</td>
              {acoes.map((a) => <td key={a}><input type="checkbox" checked={tem(m, a)} onChange={() => toggle(m, a)} aria-label={`${label}: ${a}`} /></td>)}
              <td><input type="checkbox" checked={(f.permissoes[m] || []).length === acoes.length} onChange={(e) => linha(m, e.target.checked)} /></td>
            </tr>))}</tbody>
        </table>
      </div>
      <details className="hist" style={{ marginTop: 10 }}><summary>O que significa cada ação</summary>{acoes.map((a) => <div key={a} className="h-item"><strong>{ROT_ACAO[a]}:</strong> {cat.acoes[a]}</div>)}</details>
      <h3 style={{ fontSize: 15, margin: '16px 0 8px' }}>Resumo</h3>
      <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{resumo(f, cat.modulos).map((l) => <li key={l}>{l}</li>)}</ul>
    </Modal>
  );
}
