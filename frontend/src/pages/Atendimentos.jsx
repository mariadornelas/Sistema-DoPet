import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Busca } from '../components/extras';
import { Badge, Card, Carregando, Field, fmtData, hojeISO, Input, Page, rotuloTipo, Select, useAcao, useApi, useApoio, useForm, Vazio } from '../components/ui';

const STATUS = [{ value: 'rascunho', label: 'Rascunho' }, { value: 'em_andamento', label: 'Em andamento' }, { value: 'concluido', label: 'Concluído' }, { value: 'cancelado', label: 'Cancelado' }];

export function AtendimentosLista() {
  const { pode } = useAuth();
  const apoio = useApoio();
  const nav = useNavigate();
  const [f, set] = useForm({ q: '', status: '', tipo: '', veterinario_id: '', de: '', ate: '' });
  const [filtro, setFiltro] = useState(f);
  useEffect(() => { const t = setTimeout(() => setFiltro(f), 300); return () => clearTimeout(t); }, [f]);
  const { data, loading } = useApi('/atendimentos' + qs(filtro));
  return (
    <Page titulo="Atendimentos" acoes={pode('clinico', 'criar') && <Link className="btn primary" to="/atendimentos/novo">+ Novo atendimento</Link>}>
      <Card>
        <div className="filtros">
          <Field label="Buscar"><Input value={f.q} onChange={set('q')} placeholder="Nº, animal ou responsável" /></Field>
          <Field label="Status"><Select value={f.status} onChange={set('status')} options={STATUS} vazio="Todos" /></Field>
          <Field label="Tipo"><Select value={f.tipo} onChange={set('tipo')} options={apoio.listaCod('tipo_atendimento')} vazio="Todos" /></Field>
          <Field label="Profissional"><Select value={f.veterinario_id} onChange={set('veterinario_id')} options={(apoio.profissionais || []).map((p) => ({ value: p.id, label: p.nome }))} vazio="Todos" /></Field>
          <Field label="De"><Input type="date" value={f.de} onChange={set('de')} /></Field>
          <Field label="Até"><Input type="date" value={f.ate} onChange={set('ate')} /></Field>
        </div>
        {loading ? <Carregando /> : !data?.length ? <Vazio /> : (
          <div className="tabela-wrap"><table>
            <thead><tr><th>Nº</th><th>Data</th><th>Animal</th><th>Responsável</th><th>Tipo</th><th>Profissional</th><th>Status</th></tr></thead>
            <tbody>{data.map((a) => (
              <tr key={a.id} className="click" onClick={() => nav(`/atendimentos/${a.id}`)}>
                <td className="small">{a.numero}</td><td>{fmtData(a.data)} <span className="mute small">{a.hora}</span></td>
                <td><strong>{a.animal}</strong><div className="mute small">{a.especie}</div></td><td>{a.tutor}</td>
                <td>{rotuloTipo(a.tipo, a.tipo_outro)}<div className="mute small">{a.forma === 'convenio' ? 'Convênio' : 'Particular'}</div></td>
                <td>{a.veterinario}</td><td><Badge v={a.status} /></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </Page>
  );
}

export function NovoAtendimento() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const acao = useAcao();
  const apoio = useApoio();
  const { user } = useAuth();
  const [animal, setAnimal] = useState(null);
  const agora = new Date();
  const [f, set] = useForm({
    tipo: sp.get('tipo') || '', data: hojeISO(), hora: `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`,
    forma: 'particular', veterinario_id: user.registro_profissional ? user.id : '', agenda_id: sp.get('agenda') || '',
  });

  useEffect(() => {
    if (sp.get('animal')) api.get(`/animais/${sp.get('animal')}`).then(setAnimal);
  }, [sp]);
  useEffect(() => { if (sp.get('vet')) set('veterinario_id', sp.get('vet')); }, [sp, set]);

  const criar = async (e) => {
    e.preventDefault();
    const r = await acao(() => api.post('/atendimentos', { ...f, animal_id: animal.id }));
    if (r) nav(`/atendimentos/${r.id}`, { replace: true });
  };

  const vets = (apoio.profissionais || []).filter((p) => p.ativo);
  return (
    <Page titulo="Novo atendimento" sub="O número do prontuário é gerado pelo sistema ao criar.">
      <form onSubmit={criar}>
        <Card titulo="Animal">
          {animal ? (
            <div className="acoes"><strong>{animal.nome}</strong><span className="mute">{animal.especie} · Responsável: {animal.tutor}</span>
              <button type="button" className="btn sm" onClick={() => setAnimal(null)}>Trocar</button></div>
          ) : (
            <div className="grid g2">
              <Field label="Buscar animal"><Busca autoFocus url="/animais" placeholder="Nome do animal ou do responsável" render={(a) => <><strong>{a.nome}</strong> <span className="mute small">{a.especie} · {a.tutor}</span></>} onSelect={setAnimal} /></Field>
              <Field label=" "><div className="acoes"><Link className="btn" to="/tutores/novo">+ Responsável</Link><Link className="btn" to="/animais/novo">+ Animal</Link></div></Field>
            </div>
          )}
        </Card>
        <Card titulo="Identificação do atendimento">
          <div className="grid">
            <Field label="Data"><Input type="date" value={f.data} onChange={set('data')} /></Field>
            <Field label="Horário"><Input type="time" value={f.hora} onChange={set('hora')} /></Field>
            <Field label="Tipo de atendimento"><Select value={f.tipo} onChange={set('tipo')} options={apoio.listaCod('tipo_atendimento')} required /></Field>
            {f.tipo === 'outro' ? <Field label="Descreva o tipo"><Input value={f.tipo_outro} onChange={set('tipo_outro')} /></Field> : <span />}
            <Field label="Médico-veterinário responsável" span={2}>
              <Select value={f.veterinario_id} onChange={set('veterinario_id')} options={vets.map((p) => ({ value: p.id, label: `${p.nome}${p.registro_profissional ? ' — ' + p.registro_profissional : ''}` }))} required />
            </Field>
            <Field label="Local" opcional span={2}><Input value={f.local} onChange={set('local')} /></Field>
          </div>
        </Card>
        <div className="acoes"><button className="btn primary" disabled={!animal || !f.tipo || !f.veterinario_id}>Criar e abrir prontuário</button><button type="button" className="btn" onClick={() => nav(-1)}>Cancelar</button></div>
      </form>
    </Page>
  );
}
