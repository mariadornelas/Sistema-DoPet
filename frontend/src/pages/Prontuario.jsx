import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import AgendamentoModal from '../components/AgendamentoModal';
import { Busca, lerImagem, SignaturePad } from '../components/extras';
import {
  agoraLocal, Badge, Card, Carregando, Check, Chips, Erro, Field, fmtData, fmtDataHora, hojeISO, idade, Input, Modal, Page,
  rotuloTipo, Select, TextArea, useAcao, useApoio, useDialog,
} from '../components/ui';

/* Seções do prontuário (navegação com indicação do que falta preencher — item 3) */
const SECOES = [
  ['identificacao', 'Identificação', () => true],
  ['historico', 'Motivo e histórico', (d) => d.queixa || d.historico_medico || d.relato_responsavel],
  ['avaliacao', 'Avaliação clínica', (d, f) => d.estado_geral || f.parametros?.some((p) => p.valor)],
  ['exames', 'Exames e anexos', (d, f, a) => a.exames?.length || a.anexos?.length],
  ['conduta', 'Diagnóstico e conduta', (d) => d.hipoteses || d.diagnostico || d.plano_terapeutico],
  ['domiciliar', 'Atendimento domiciliar', (d) => d.domiciliar && Object.values(d.domiciliar).some((v) => (Array.isArray(v) ? v.length : v))],
  ['encerramento', 'Comunicação e encerramento', (d) => d.compreensao_confirmada || d.duvidas],
];
const SECAO_DOS_CAMPOS = {
  queixa: 'historico', inicio_evolucao: 'historico', historico_medico: 'historico', medicamentos_uso: 'historico', alimentacao: 'historico', alergias: 'historico', relato_responsavel: 'historico',
  estado_geral: 'avaliacao', comportamento: 'avaliacao', problemas: 'conduta', hipoteses: 'conduta', diagnostico: 'conduta', plano_terapeutico: 'conduta',
  orientacoes: 'conduta', retorno: 'conduta', sinais_alerta: 'conduta', duvidas: 'encerramento', compreensao_confirmada: 'encerramento', observacoes_finais: 'encerramento',
};
const MODOS_ASSIN = { tela: 'Assinatura em tela', digitalizada: 'Assinatura digitalizada', eletronica: 'Assinatura eletrônica com validação', ciencia: 'Registro de ciência (data, hora e usuário)' };

const doServidor = (a) => ({
  data: a.data, hora: a.hora, local: a.local, tipo: a.tipo, tipo_outro: a.tipo_outro, forma: a.forma, convenio_id: a.convenio_id,
  origem: a.origem, origem_outro: a.origem_outro, veterinario_id: a.veterinario_id, mostrar_domiciliar: !!a.mostrar_domiciliar,
  dados: a.dados || {}, parametros: a.parametros || [], procedimentos: a.procedimentos || [], encaminhamentos: a.encaminhamentos || [],
  prescricoes: (a.prescricoes || []).map((p) => ({ modelo_id: p.modelo_id, observacoes: p.observacoes, itens: p.itens || [] })),
});

export default function Prontuario() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, pode } = useAuth();
  const apoio = useApoio();
  const dlg = useDialog();
  const acao = useAcao();
  const [a, setA] = useState(null);
  const [erro, setErro] = useState('');
  const [f, setF] = useState(null);
  const [corrigindo, setCorrigindo] = useState(false);
  const [salvo, setSalvo] = useState({ estado: 'ok', em: null });
  const [modal, setModal] = useState(null);
  const sujo = useRef(false);
  const fRef = useRef(null);
  const LS = `dopet-rascunho-${id}`;

  const carregar = useCallback(async () => {
    try {
      const r = await api.get(`/atendimentos/${id}`);
      setA(r);
      const base = doServidor(r);
      // Recupera rascunho local não sincronizado (queda de conexão)
      const local = JSON.parse(localStorage.getItem(LS) || 'null');
      if (local && ['rascunho', 'em_andamento'].includes(r.status) && local.salvoEm > new Date(r.atualizado_em?.replace(' ', 'T')).getTime()) {
        setF(local.f); sujo.current = true; setSalvo({ estado: 'pendente', em: null });
        dlg.toast('Rascunho local não sincronizado foi recuperado. Ele será enviado automaticamente.');
      } else { localStorage.removeItem(LS); setF(base); sujo.current = false; }
      setCorrigindo(false);
    } catch (e) { setErro(e.message); }
  }, [id]); // eslint-disable-line
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { fRef.current = f; }, [f]);

  const editavel = a && ['rascunho', 'em_andamento'].includes(a.status) && a.permissoes.editar;
  const ro = !(editavel || corrigindo);
  const cfgP = apoio.config?.prontuario || {};
  const oculto = (k) => (cfgP.campos_ocultos || []).includes(k);
  const obrig = (k) => (cfgP.campos_obrigatorios_conclusao || []).includes(k);

  /* ---------- Salvamento automático com tolerância a queda de conexão ---------- */
  const salvar = useCallback(async (extra = {}) => {
    if (!fRef.current || !sujo.current) return true;
    const payload = { ...fRef.current, ...extra, _autosave: !extra.status };
    localStorage.setItem(LS, JSON.stringify({ f: fRef.current, salvoEm: Date.now() }));
    setSalvo({ estado: 'salvando' });
    try {
      const r = await api.put(`/atendimentos/${id}`, payload);
      sujo.current = false;
      localStorage.removeItem(LS);
      setSalvo({ estado: 'ok', em: r.atualizado_em });
      if (r.status !== a?.status) setA((x) => ({ ...x, status: r.status }));
      return true;
    } catch (e) {
      setSalvo({ estado: e.data?.offline ? 'offline' : 'erro', msg: e.message });
      return false;
    }
  }, [id, a?.status]); // eslint-disable-line

  useEffect(() => {
    if (!editavel || !sujo.current) return;
    setSalvo((s) => (s.estado === 'offline' ? s : { estado: 'pendente' }));
    localStorage.setItem(LS, JSON.stringify({ f, salvoEm: Date.now() }));
    const t = setTimeout(() => salvar(), 2000);
    return () => clearTimeout(t);
  }, [f, editavel, salvar]); // eslint-disable-line

  useEffect(() => {
    if (!editavel) return;
    const retry = () => sujo.current && salvar();
    window.addEventListener('online', retry);
    const t = setInterval(retry, 15000);
    const sair = (e) => { if (sujo.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', sair);
    return () => { window.removeEventListener('online', retry); clearInterval(t); window.removeEventListener('beforeunload', sair); };
  }, [editavel, salvar]);

  /* ---------- setters ---------- */
  const setCampo = (k, v) => { sujo.current = true; setF((o) => ({ ...o, [k]: v })); };
  const setDado = (k, v) => { sujo.current = true; setF((o) => ({ ...o, dados: { ...o.dados, [k]: v } })); };
  const setDom = (k, v) => setDado('domiciliar', { ...(f.dados.domiciliar || {}), [k]: v });
  const D = f?.dados || {};

  /* ---------- ações ---------- */
  const iniciar = async () => { sujo.current = true; await salvar({ status: 'em_andamento' }); carregar(); };
  const concluir = async () => {
    if (!(await salvar())) return;
    if (!(await dlg.confirm('Concluir atendimento', 'Após concluir, o texto fica bloqueado para edição direta; alterações passam a exigir correção com justificativa.'))) return;
    if (await acao(() => api.post(`/atendimentos/${id}/concluir`), 'Atendimento concluído.')) carregar();
  };
  const salvarCorrecao = async () => {
    const j = await dlg.prompt('Salvar correção', { label: 'Justificativa da correção (obrigatória)', texto: 'O conteúdo anterior será preservado como versão consultável.' });
    if (!j) return;
    if (await acao(() => api.post(`/atendimentos/${id}/corrigir`, { ...f, justificativa: j }), 'Correção registrada.')) carregar();
  };
  const cancelar = async () => {
    const m = await dlg.prompt('Cancelar atendimento', { label: 'Motivo do cancelamento' });
    if (m && await acao(() => api.post(`/atendimentos/${id}/cancelar`, { motivo: m }), 'Atendimento cancelado.')) carregar();
  };
  const imprimir = async (doc = 'prontuario', docId = id) => {
    if (sujo.current) await salvar();
    window.open(`/imprimir/${doc}/${docId}`, '_blank');
  };

  const ultimoParam = useMemo(() => {
    const m = {};
    (a?.parametros_anteriores || []).forEach((p) => { if (!m[p.nome]) m[p.nome] = p; });
    return m;
  }, [a]);

  if (erro) return <Page titulo="Prontuário"><Erro msg={erro} /></Page>;
  if (!a || !f || !apoio.carregado) return <Page titulo="Prontuário"><Carregando /></Page>;

  const mostrarDom = f.tipo === 'domiciliar' || f.mostrar_domiciliar;
  const secoes = SECOES.filter(([k]) => k !== 'domiciliar' || mostrarDom);
  const secaoObrigFaltando = new Set(
    (cfgP.campos_obrigatorios_conclusao || []).filter((k) => {
      const v = k === 'retorno' ? D.retorno_data || D.retorno_intervalo : D[k];
      return Array.isArray(v) ? !v.filter(Boolean).length : !v;
    }).map((k) => SECAO_DOS_CAMPOS[k])
  );
  const vets = (apoio.profissionais || []).filter((p) => p.ativo || p.id === a.veterinario_id);
  const vetSel = apoio.profissionais?.find((p) => String(p.id) === String(f.veterinario_id));

  /** Histórico anterior de um campo, para consulta rápida (sem copiar automaticamente). */
  const Hist = ({ k }) => {
    const itens = a.anteriores.filter((x) => x.dados?.[k] && (Array.isArray(x.dados[k]) ? x.dados[k].length : true));
    if (!itens.length) return null;
    return (
      <details className="hist"><summary>Ver registros anteriores ({itens.length})</summary>
        {itens.map((x) => <div key={x.id} className="h-item"><span className="mute small">{fmtData(x.data)} · {x.numero} · {x.veterinario}</span><div>{Array.isArray(x.dados[k]) ? x.dados[k].join('; ') : String(x.dados[k])}</div></div>)}
      </details>
    );
  };
  const Campo = ({ k, label, rows = 3, relato, span = 4 }) => oculto(k) ? null : (
    <Field label={<>{label}{obrig(k) && <span style={{ color: 'var(--err)' }}> *</span>}</>} span={span} className={relato ? 'relato' : ''}>
      <TextArea rows={rows} value={D[k]} onChange={(v) => setDado(k, v)} />
      {Hist({ k })}
    </Field>
  );

  return (
    <Page titulo={null}>
      {/* ---------- Cabeçalho fixo ---------- */}
      <div className="pront-head">
        <div className="linha">
          <span className="pront-num" title="Número gerado pelo sistema">{a.numero}</span>
          <h1 style={{ fontSize: 20 }}><Link to={`/animais/${a.animal_id}`} style={{ color: 'inherit' }}>{a.animal_nome}</Link></h1>
          <span className="mute">{[a.animal?.especie, a.animal?.raca, idade(a.animal?.data_nascimento) || a.animal?.idade_informada].filter(Boolean).join(' · ')}</span>
          <Badge v={a.status} />
          {a.versao > 1 && <Badge v={`versão ${a.versao}`} tom="info" />}
          {editavel && <span className={`salvo ${salvo.estado === 'offline' || salvo.estado === 'erro' ? 'offline' : salvo.estado !== 'ok' ? 'pendente' : ''}`}>
            {{ ok: salvo.em ? `Salvo às ${salvo.em.slice(11, 16)}` : 'Salvo', pendente: 'Alterações não salvas…', salvando: 'Salvando…', offline: 'Sem conexão — rascunho guardado neste dispositivo', erro: `Erro ao salvar: ${salvo.msg}` }[salvo.estado]}
          </span>}
          {corrigindo && <Badge v="Modo correção" tom="warn" />}
          <div className="acoes" style={{ marginLeft: 'auto' }}>
            {a.status === 'rascunho' && editavel && <button className="btn" onClick={iniciar}>Iniciar atendimento</button>}
            {editavel && <button className="btn primary" onClick={concluir}>Concluir</button>}
            {a.status === 'concluido' && a.permissoes.corrigir && !corrigindo && <button className="btn" onClick={() => setCorrigindo(true)}>Corrigir</button>}
            {corrigindo && <><button className="btn primary" onClick={salvarCorrecao}>Salvar correção</button><button className="btn" onClick={carregar}>Descartar</button></>}
            {(a.permissoes.imprimir || a.permissoes.exportar) && <button className="btn" onClick={() => imprimir()}>Imprimir / PDF</button>}
            <MenuMais itens={[
              pode('financeiro', 'criar') && a.status !== 'cancelado' && ['Lançar no financeiro', () => nav(`/financeiro/novo?atendimento=${id}`)],
              pode('estoque', 'criar') && a.status !== 'cancelado' && ['Baixa de materiais (estoque)', () => setModal({ tipo: 'estoque' })],
              (a.permissoes.imprimir || a.permissoes.exportar) && ['Termo de ciência', () => imprimir('termo')],
              (a.permissoes.imprimir || a.permissoes.exportar) && ['Atestado', () => imprimir('atestado')],
              a.permissoes.excluir && a.status !== 'cancelado' && ['Cancelar atendimento', cancelar, 'danger'],
            ]} />
          </div>
        </div>
        <nav className="secoes">
          {secoes.map(([k, l, ok]) => <a key={k} href={`#${k}`} className={secaoObrigFaltando.has(k) ? 'obrig' : ok(D, f, a) ? 'ok' : 'falta'}>{l}</a>)}
        </nav>
      </div>

      {a.status === 'cancelado' && <div className="alerta err">Cancelado em {fmtDataHora(a.cancelado_em)} por {a.cancelado_por_nome}. Motivo: {a.cancelado_motivo}</div>}
      {a.status === 'concluido' && !corrigindo && <div className="alerta ok">Concluído em {fmtDataHora(a.concluido_em)} por {a.concluido_por_nome}. Edição direta bloqueada{a.permissoes.corrigir ? '; use "Corrigir" para alterar com justificativa.' : '.'}</div>}
      {corrigindo && <div className="alerta warn">Modo correção: as alterações serão registradas com justificativa e a versão atual será preservada.</div>}

      <div className="cols">
        <div>
          <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            {/* ---------- 2.1 Identificação ---------- */}
            <Card titulo="Identificação do atendimento" id="identificacao">
              <div className="grid">
                <Field label="Data"><Input type="date" value={f.data} onChange={(v) => setCampo('data', v)} /></Field>
                <Field label="Horário"><Input type="time" value={f.hora} onChange={(v) => setCampo('hora', v)} /></Field>
                <Field label="Local" opcional span={2}><Input value={f.local} onChange={(v) => setCampo('local', v)} /></Field>
                <Field label="Tipo de atendimento"><Select value={f.tipo} onChange={(v) => setCampo('tipo', v)} options={apoio.listaCod('tipo_atendimento')} vazio={false} /></Field>
                {f.tipo === 'outro' ? <Field label="Descreva o tipo"><Input value={f.tipo_outro} onChange={(v) => setCampo('tipo_outro', v)} /></Field>
                  : cfgP.domiciliar_sempre_disponivel && f.tipo !== 'domiciliar' ? <Field label=" "><Check label="Abrir bloco domiciliar" checked={f.mostrar_domiciliar} onChange={(v) => setCampo('mostrar_domiciliar', v)} /></Field> : <span />}
                <Field label="Médico-veterinário responsável" span={2} hint={vetSel ? `Registro profissional: ${vetSel.registro_profissional || 'não cadastrado'} (definido no cadastro do usuário)` : null}>
                  <Select value={f.veterinario_id} onChange={(v) => setCampo('veterinario_id', v)} options={vets.map((p) => ({ value: p.id, label: p.nome }))} vazio={false} />
                </Field>
                <Field label="Forma de atendimento"><Select value={f.forma} onChange={(v) => setCampo('forma', v)} options={[{ value: 'particular', label: 'Particular' }, { value: 'convenio', label: 'Convênio' }]} vazio={false} /></Field>
                {f.forma === 'convenio' ? <Field label="Convênio" opcional><Select value={f.convenio_id} onChange={(v) => setCampo('convenio_id', v)} options={apoio.convenios} /></Field> : <span />}
                <Field label="Como soube da DOPET" opcional><Select value={f.origem} onChange={(v) => setCampo('origem', v)} options={apoio.listaCod('origem')} /></Field>
                {f.origem === 'outro' ? <Field label="Origem (texto livre)"><Input value={f.origem_outro} onChange={(v) => setCampo('origem_outro', v)} /></Field> : <span />}
              </div>
            </Card>

            {/* ---------- 2.4 Motivo e histórico ---------- */}
            <Card titulo="Motivo da consulta e histórico" id="historico">
              <div className="grid">
                {Campo({ k: 'queixa', label: 'Queixa principal', span: 2 })}
                {Campo({ k: 'inicio_evolucao', label: 'Início e evolução', span: 2 })}
                {Campo({ k: 'historico_medico', label: 'Histórico médico e cirúrgico', span: 2 })}
                {Campo({ k: 'medicamentos_uso', label: 'Medicamentos e suplementos em uso', span: 2 })}
                {Campo({ k: 'alimentacao', label: 'Alimentação, ambiente e rotina', span: 2 })}
                {Campo({ k: 'alergias', label: 'Alergias ou reações conhecidas', span: 2 })}
                {Campo({ k: 'relato_responsavel', label: 'Informações relatadas pelo responsável', relato: true })}
              </div>
            </Card>

            {/* ---------- 2.5 Avaliação clínica ---------- */}
            <Card titulo="Avaliação clínica e parâmetros" id="avaliacao">
              <div className="grid g2">
                {Campo({ k: 'estado_geral', label: 'Estado geral', span: 1, rows: 2 })}
                {Campo({ k: 'comportamento', label: 'Comportamento', span: 1, rows: 2 })}
              </div>
              <h3 style={{ fontSize: 15, margin: '16px 0 8px' }}>Peso e parâmetros</h3>
              <Parametros f={f} setCampo={setCampo} apoio={apoio} ultimo={ultimoParam} user={user} ro={ro} />
              <h3 style={{ fontSize: 15, margin: '16px 0 8px' }}>Exame por sistemas / regiões</h3>
              <div className="grid g2">
                {apoio.lista('sistema_exame').map((s) => {
                  const v = D.exame_sistemas?.[s] || {};
                  const set = (k, val) => setDado('exame_sistemas', { ...(D.exame_sistemas || {}), [s]: { ...v, [k]: val } });
                  return (
                    <div key={s} className="item-linha" style={{ gridTemplateColumns: '1fr' }}>
                      <strong className="small">{s}</strong>
                      <TextArea rows={2} placeholder="Achados" value={v.achados} onChange={(x) => set('achados', x)} />
                      <Input placeholder="Observações" value={v.obs} onChange={(x) => set('obs', x)} />
                    </div>
                  );
                })}
              </div>
            </Card>
          </fieldset>

          {/* ---------- 2.6 Exames e anexos (ações próprias) ---------- */}
          <Exames a={a} recarregar={carregar} apoio={apoio} />

          <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            {/* ---------- 2.7 Avaliação, diagnóstico e conduta ---------- */}
            <Card titulo="Avaliação, diagnóstico e conduta" id="conduta">
              {!oculto('problemas') && <Field label={<>Lista de problemas / achados relevantes{obrig('problemas') && <span style={{ color: 'var(--err)' }}> *</span>}</>}>
                <ListaTexto itens={D.problemas || []} onChange={(v) => setDado('problemas', v)} ro={ro} placeholder="Problema ou achado" />
                {Hist({ k: 'problemas' })}
              </Field>}
              <div className="grid" style={{ marginTop: 12 }}>
                {Campo({ k: 'hipoteses', label: 'Hipóteses / avaliação clínica', span: 2 })}
                {Campo({ k: 'diagnostico', label: 'Diagnóstico (quando estabelecido pelo profissional)', span: 2 })}
                {Campo({ k: 'plano_terapeutico', label: 'Plano terapêutico', span: 2 })}
                {Campo({ k: 'orientacoes', label: 'Orientações ao responsável', span: 2 })}
              </div>

              <h3 style={{ fontSize: 15, margin: '18px 0 8px' }}>Prescrições e receitas <span className="mute small">— o sistema não sugere doses</span></h3>
              <Prescricoes f={f} setCampo={setCampo} apoio={apoio} ro={ro} imprimir={(i) => imprimir('receita', `${id}-${i}`)} podeImprimir={a.permissoes.imprimir || a.permissoes.exportar} />

              <h3 style={{ fontSize: 15, margin: '18px 0 8px' }}>Procedimentos realizados ou agendados</h3>
              <ListaObjetos itens={f.procedimentos} onChange={(v) => setCampo('procedimentos', v)} ro={ro} novo={{ situacao: 'realizado', data: hojeISO(), profissional_id: a.veterinario_id }}
                campos={(it, set) => <>
                  <Field label="Descrição"><Input value={it.descricao} onChange={set('descricao')} /></Field>
                  <Field label="Situação"><Select value={it.situacao} onChange={set('situacao')} options={[{ value: 'realizado', label: 'Realizado' }, { value: 'agendado', label: 'Agendado' }]} vazio={false} /></Field>
                  <Field label="Data"><Input type="date" value={it.data} onChange={set('data')} /></Field>
                  <Field label="Profissional"><Select value={it.profissional_id} onChange={set('profissional_id')} options={vets} /></Field>
                </>} />

              <h3 style={{ fontSize: 15, margin: '18px 0 8px' }}>Encaminhamentos</h3>
              <ListaObjetos itens={f.encaminhamentos} onChange={(v) => setCampo('encaminhamentos', v)} ro={ro} novo={{ data: hojeISO() }}
                campos={(it, set) => <>
                  <Field label="Para (profissional/serviço)"><Input value={it.destino} onChange={set('destino')} /></Field>
                  <Field label="Especialidade" opcional><Input value={it.especialidade} onChange={set('especialidade')} /></Field>
                  <Field label="Motivo"><Input value={it.motivo} onChange={set('motivo')} /></Field>
                  <Field label="Data"><Input type="date" value={it.data} onChange={set('data')} /></Field>
                </>} />

              {!oculto('retorno') && <div className="grid" style={{ marginTop: 16 }}>
                <Field label={<>Retorno recomendado — data{obrig('retorno') && <span style={{ color: 'var(--err)' }}> *</span>}</>} opcional><Input type="date" value={D.retorno_data} onChange={(v) => setDado('retorno_data', v)} /></Field>
                <Field label="ou intervalo" opcional><Input value={D.retorno_intervalo} onChange={(v) => setDado('retorno_intervalo', v)} placeholder="definido pelo profissional" /></Field>
                {Campo({ k: 'sinais_alerta', label: 'Sinais de alerta explicados ao responsável', span: 2, rows: 2 })}
              </div>}
            </Card>

            {/* ---------- 2.8 Domiciliar ---------- */}
            {mostrarDom && (
              <Card titulo="Registro do atendimento domiciliar" id="domiciliar">
                <div className="grid">
                  <Field label="Saída (origem)" opcional><Input type="time" value={D.domiciliar?.hora_saida} onChange={(v) => setDom('hora_saida', v)} /></Field>
                  <Field label="Chegada ao local" opcional><Input type="time" value={D.domiciliar?.hora_chegada} onChange={(v) => setDom('hora_chegada', v)} /></Field>
                  <Field label="Saída do local" opcional><Input type="time" value={D.domiciliar?.hora_saida_local} onChange={(v) => setDom('hora_saida_local', v)} /></Field>
                  <Field label="Retorno" opcional><Input type="time" value={D.domiciliar?.hora_retorno} onChange={(v) => setDom('hora_retorno', v)} /></Field>
                  <Field label="Deslocamento" opcional span={4}><Input value={D.domiciliar?.deslocamento} onChange={(v) => setDom('deslocamento', v)} placeholder="Trajeto, distância, observações" /></Field>
                  <Field label="Condições relevantes do ambiente" opcional span={4}>
                    <Chips opcoes={apoio.lista('condicao_ambiente')} value={D.domiciliar?.condicoes_tags} onChange={(v) => setDom('condicoes_tags', v)} disabled={ro} />
                    <TextArea rows={2} value={D.domiciliar?.condicoes_ambiente} onChange={(v) => setDom('condicoes_ambiente', v)} placeholder="Complemento em texto livre" />
                  </Field>
                  <Field label="Procedimentos realizados no local" span={4}><TextArea rows={2} value={D.domiciliar?.procedimentos_local} onChange={(v) => setDom('procedimentos_local', v)} /></Field>
                  <Field label="Limitações ou intercorrências durante a visita" opcional span={4}>
                    <Chips opcoes={apoio.lista('limitacao_visita')} value={D.domiciliar?.limitacoes_tags} onChange={(v) => setDom('limitacoes_tags', v)} disabled={ro} />
                    <TextArea rows={2} value={D.domiciliar?.limitacoes} onChange={(v) => setDom('limitacoes', v)} placeholder="Complemento em texto livre" />
                  </Field>
                </div>
              </Card>
            )}

            {/* ---------- 2.9 Comunicação e encerramento ---------- */}
            <Card titulo="Comunicação e encerramento" id="encerramento">
              <div className="grid">
                {Campo({ k: 'duvidas', label: 'Dúvidas do responsável e respostas fornecidas' })}
                {!oculto('compreensao_confirmada') && <Field label={<>Confirmação de compreensão{obrig('compreensao_confirmada') && <span style={{ color: 'var(--err)' }}> *</span>}</>} span={4}>
                  <Check label="O profissional confirma que as orientações foram compreendidas pelo responsável" checked={D.compreensao_confirmada} onChange={(v) => setDado('compreensao_confirmada', v)} />
                  <Input value={D.compreensao_obs} onChange={(v) => setDado('compreensao_obs', v)} placeholder="Observação (opcional)" />
                </Field>}
                {Campo({ k: 'observacoes_finais', label: 'Observações adicionais' })}
              </div>
            </Card>
          </fieldset>

          <Assinaturas a={a} cfg={cfgP} user={user} recarregar={carregar} />
        </div>

        {/* ---------- Coluna lateral: histórico e vínculos ---------- */}
        <aside>
          <Card titulo="Responsável" className="small">
            <div><Link to={`/tutores/${a.tutor_id}`}><strong>{a.tutor.nome}</strong></Link></div>
            {a.tutor.telefones.map((t, i) => <div key={i}>{t.numero} <span className="mute">{t.tipo}{t.recado ? ' · recado' : ''}</span></div>)}
            <div className="mute">{[a.tutor.logradouro, a.tutor.numero, a.tutor.bairro, a.tutor.cidade].filter(Boolean).join(', ')}</div>
          </Card>
          <Card titulo="Animal" className="small">
            {[['Sexo', { macho: 'Macho', femea: 'Fêmea' }[a.animal.sexo]], ['Porte', a.animal.porte], ['Peso (cadastro)', a.animal.peso_atual && `${a.animal.peso_atual} kg`],
              ['Reprodutivo', { sim: 'Castrado', nao: 'Não castrado' }[a.animal.castrado]], ['Temperamento', a.animal.temperamento],
              ['Últ. vacinação', a.animal.ultima_vacinacao_data && fmtData(a.animal.ultima_vacinacao_data)], ['Últ. antiparasitário', a.animal.ultimo_antiparasitario_data && fmtData(a.animal.ultimo_antiparasitario_data)]]
              .filter(([, v]) => v).map(([l, v]) => <div key={l}><span className="mute">{l}:</span> {v}</div>)}
            {![a.animal.sexo, a.animal.porte, a.animal.peso_atual, a.animal.temperamento, a.animal.ultima_vacinacao_data].some(Boolean) && <div className="mute">Sem dados adicionais no cadastro. <Link to={`/animais/${a.animal_id}/editar`}>Completar</Link></div>}
            {a.animal.temperamento_obs && <div className="alerta warn" style={{ marginTop: 6 }}>{a.animal.temperamento_obs}</div>}
          </Card>
          {pode('agenda', 'visualizar') && <AgendaDoAtendimento id={id} a={a} f={f} ro={ro} setCampo={setCampo} semRetorno={oculto('retorno')} />}
          <Card titulo={`Histórico (${a.anteriores.length})`} className="small side-card">
            {!a.anteriores.length ? <div className="mute">Primeiro atendimento registrado.</div> : a.anteriores.map((x) => (
              <div key={x.id} style={{ borderBottom: '1px solid #eef2f0', padding: '6px 0' }}>
                <Link to={`/atendimentos/${x.id}`}>{fmtData(x.data)} · {rotuloTipo(x.tipo)}</Link> <span className="mute">{x.veterinario}</span>
                {x.dados.queixa && <div><span className="mute">Queixa:</span> {x.dados.queixa}</div>}
                {x.dados.diagnostico && <div><span className="mute">Diagnóstico:</span> {x.dados.diagnostico}</div>}
              </div>
            ))}
          </Card>
          {a.lancamentos && <Card titulo="Financeiro" className="small">
            {!a.lancamentos.length ? <div className="mute">Nenhum lançamento vinculado. O atendimento só gera cobrança por ação explícita.</div>
              : a.lancamentos.map((l) => <div key={l.id}><Link to={`/financeiro/${l.id}`}>{l.numero}</Link> · <Badge v={l.status} /></div>)}
          </Card>}
          {a.movimentacoes?.length > 0 && <Card titulo="Materiais baixados" className="small">
            {a.movimentacoes.map((m) => <div key={m.id}>{Math.abs(m.quantidade)} {m.unidade_medida} · {m.produto}{m.lote ? ` (lote ${m.lote})` : ''}</div>)}
          </Card>}
          {a.versoes.length > 0 && <Card titulo="Versões anteriores" className="small">
            {a.versoes.map((v) => (
              <div key={v.id} style={{ marginBottom: 6 }}>
                <button className="btn link" onClick={() => api.get(`/atendimentos/${id}/versoes/${v.id}`).then((r) => setModal({ tipo: 'versao', v: r }))}>Versão {v.versao}</button>
                <div className="mute">Corrigida em {fmtDataHora(v.corrigido_em)} por {v.corrigido_por_nome}</div><div>“{v.justificativa}”</div>
              </div>))}
          </Card>}
        </aside>
      </div>

      {modal?.tipo === 'versao' && <VersaoModal v={modal.v} onClose={() => setModal(null)} />}
      {modal?.tipo === 'estoque' && <BaixaEstoque a={a} onClose={() => { setModal(null); carregar(); }} />}
    </Page>
  );
}

/* ======================= Subcomponentes ======================= */
function MenuMais({ itens }) {
  const [aberto, setAberto] = useState(false);
  const validos = itens.filter(Boolean);
  if (!validos.length) return null;
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn" onClick={() => setAberto(!aberto)} onBlur={() => setTimeout(() => setAberto(false), 200)}>Mais ▾</button>
      {aberto && <div className="busca-lista" style={{ right: 0, left: 'auto', minWidth: 240 }}>
        {validos.map(([l, fn, tom]) => <li key={l} style={{ listStyle: 'none', color: tom === 'danger' ? 'var(--err)' : undefined }} onMouseDown={fn}>{l}</li>)}
      </div>}
    </div>
  );
}

function ListaTexto({ itens, onChange, ro, placeholder }) {
  return (
    <div className="lista-itens">
      {itens.map((t, i) => (
        <div key={i} style={{ display: 'flex', gap: 6 }}>
          <span style={{ padding: '9px 4px', color: 'var(--mute)' }}>{i + 1}.</span>
          <Input value={t} onChange={(v) => onChange(itens.map((x, j) => (j === i ? v : x)))} placeholder={placeholder} />
          {!ro && <button type="button" className="btn sm danger" onClick={() => onChange(itens.filter((_, j) => j !== i))}>×</button>}
        </div>
      ))}
      {!ro && <div><button type="button" className="btn sm" onClick={() => onChange([...itens, ''])}>+ Adicionar item</button></div>}
    </div>
  );
}

/**
 * Liga o prontuário à Agenda: retorno recomendado e procedimentos marcados como "Agendado"
 * ganham um botão para criar o agendamento, que fica vinculado a este atendimento.
 * Fica fora do formulário para funcionar também com o atendimento concluído.
 */
function AgendaDoAtendimento({ id, a, f, ro, setCampo, semRetorno }) {
  const { pode } = useAuth();
  const [agendas, setAgendas] = useState(null);
  const [modal, setModal] = useState(null);
  const carregar = useCallback(() => api.get('/agenda' + qs({ origem_atendimento_id: id })).then(setAgendas).catch(() => setAgendas([])), [id]);
  useEffect(() => { carregar(); }, [carregar]);

  const D = f.dados || {};
  const lista = agendas || [];
  const ativo = (g) => g && g.status !== 'cancelado';
  const retornos = lista.filter((g) => g.origem === 'retorno');
  const retornoAg = [...retornos].reverse().find(ativo) || retornos[retornos.length - 1];
  const procs = (f.procedimentos || []).map((p, i) => ({ p, i })).filter(({ p }) => p.situacao === 'agendado' && p.descricao);
  const usados = new Set([retornoAg?.id, ...procs.map(({ p }) => Number(p.agenda_id))]);
  const outros = lista.filter((g) => !usados.has(g.id) && ativo(g));
  const temRetorno = !semRetorno && (D.retorno_data || D.retorno_intervalo);
  const podeCriar = pode('agenda', 'criar');
  const base = { animal_id: a.animal_id, animal: a.animal_nome, tutor_id: a.tutor_id, tutor: a.tutor.nome, tipo: a.tipo, veterinario_id: a.veterinario_id, origem_atendimento_id: Number(id) };

  const quando = (g) => (
    <><Link to={`/agenda?data=${g.inicio.slice(0, 10)}`}>{fmtData(g.inicio.slice(0, 10))} às {g.inicio.slice(11, 16)}</Link> <Badge v={g.status} /></>
  );
  const situacao = (g, abrir, rotuloBotao) => (ativo(g) ? <div>Na agenda: {quando(g)}</div> : (
    <div className="acoes" style={{ marginTop: 4 }}>
      {g && <span className="mute">Agendamento cancelado.</span>}
      {podeCriar ? <button className="btn sm primary" onClick={abrir}>{g ? 'Agendar de novo' : rotuloBotao}</button> : !g && <span className="mute">Ainda não está na agenda.</span>}
    </div>
  ));

  const agendarRetorno = () => setModal({
    inicial: { ...base, inicio: `${D.retorno_data || hojeISO()}T08:00`, origem: 'retorno', observacoes: `Retorno${D.retorno_intervalo ? ` (${D.retorno_intervalo})` : ''}` },
  });
  const agendarProc = (p, i) => setModal({
    inicial: { ...base, inicio: `${p.data || hojeISO()}T08:00`, veterinario_id: p.profissional_id || a.veterinario_id, origem: 'procedimento', procedimento_id: p.id, observacoes: `Procedimento: ${p.descricao}` },
    indice: i,
  });
  const salvo = (novoId) => {
    // Em rascunho, guarda o vínculo no próprio item (o salvamento automático o envia ao servidor).
    if (modal.indice !== undefined && !ro) setCampo('procedimentos', f.procedimentos.map((x, j) => (j === modal.indice ? { ...x, agenda_id: novoId } : x)));
    setModal(null);
    carregar();
  };

  return (
    <Card titulo="Agenda" className="small side-card">
      {agendas === null ? <div className="mute">Carregando…</div> : <>
        {!temRetorno && !procs.length && !outros.length && <div className="mute">Para agendar daqui, informe a data de retorno ou marque um procedimento como "Agendado".</div>}
        {temRetorno && (
          <div className="ag-item">
            <strong>Retorno</strong> <span className="mute">{[D.retorno_data && fmtData(D.retorno_data), D.retorno_intervalo].filter(Boolean).join(' · ')}</span>
            {situacao(retornoAg, agendarRetorno, 'Agendar retorno')}
          </div>
        )}
        {procs.map(({ p, i }) => (
          <div key={i} className="ag-item">
            <strong>{p.descricao}</strong> {p.data && <span className="mute">{fmtData(p.data)}</span>}
            {situacao(lista.find((g) => g.id === Number(p.agenda_id)), () => agendarProc(p, i), 'Agendar')}
          </div>
        ))}
        {outros.length > 0 && <div className="ag-item"><span className="mute">Outros agendamentos deste atendimento:</span>{outros.map((g) => <div key={g.id}>{g.origem === 'retorno' ? 'Retorno' : g.procedimento || 'Procedimento'}: {quando(g)}</div>)}</div>}
      </>}
      {modal && <AgendamentoModal inicial={modal.inicial} onClose={() => setModal(null)} onSalvo={salvo} aviso="Este agendamento ficará ligado a este atendimento e aparecerá na Agenda." />}
    </Card>
  );
}

function ListaObjetos({ itens, onChange, ro, novo = {}, campos }) {
  return (
    <div className="lista-itens">
      {itens.map((it, i) => {
        const set = (k) => (v) => onChange(itens.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
        return <div className="item-linha" key={i}>{campos(it, set)}{!ro && <button type="button" className="btn sm danger" onClick={() => onChange(itens.filter((_, j) => j !== i))}>Remover</button>}</div>;
      })}
      {!ro && <div><button type="button" className="btn sm" onClick={() => onChange([...itens, { ...novo }])}>+ Adicionar</button></div>}
      {ro && !itens.length && <div className="mute small">Nenhum registro.</div>}
    </div>
  );
}

function Parametros({ f, setCampo, apoio, ultimo, user, ro }) {
  // Linhas: parâmetros configurados + outros já registrados neste atendimento
  const configurados = apoio.parametros || [];
  const registrados = f.parametros || [];
  const nomes = [...configurados.map((p) => p.nome), ...registrados.map((p) => p.nome).filter((n) => !configurados.some((c) => c.nome === n))];
  const linha = (nome) => registrados.find((p) => p.nome === nome) || {};
  const set = (nome, k, v) => {
    const cfg = configurados.find((c) => c.nome === nome);
    const atual = linha(nome);
    const nova = { parametro_id: cfg?.id, unidade: cfg?.unidade_padrao, aferido_por: user.id, ...atual, nome, [k]: v };
    if (k === 'valor' && !atual.aferido_em) nova.aferido_em = agoraLocal().replace('T', ' ');
    setCampo('parametros', [...registrados.filter((p) => p.nome !== nome), nova]);
  };
  const [outro, setOutro] = useState('');
  return (
    <div className="tabela-wrap">
      <table>
        <thead><tr><th>Parâmetro</th><th>Valor</th><th>Unidade</th><th>Horário da aferição</th><th>Aferido por</th><th>Anterior (histórico)</th></tr></thead>
        <tbody>{nomes.map((n) => {
          const l = linha(n); const ant = ultimo[n];
          return (
            <tr key={n}>
              <td><strong>{n}</strong></td>
              <td style={{ minWidth: 90 }}><Input value={l.valor} onChange={(v) => set(n, 'valor', v)} /></td>
              <td style={{ width: 90 }}><Input value={l.unidade ?? configurados.find((c) => c.nome === n)?.unidade_padrao} onChange={(v) => set(n, 'unidade', v)} /></td>
              <td style={{ minWidth: 170 }}><Input type="datetime-local" value={l.aferido_em?.replace(' ', 'T').slice(0, 16)} onChange={(v) => set(n, 'aferido_em', v.replace('T', ' '))} /></td>
              <td style={{ minWidth: 150 }}><Select value={l.aferido_por} onChange={(v) => set(n, 'aferido_por', v)} options={(apoio.profissionais || []).filter((p) => p.ativo)} vazio="—" /></td>
              <td className="mute small">{ant ? `${ant.valor} ${ant.unidade || ''} em ${fmtData(ant.data)}` : '—'}</td>
            </tr>
          );
        })}</tbody>
      </table>
      {!ro && <div className="acoes" style={{ marginTop: 8 }}>
        <input style={{ maxWidth: 240 }} placeholder="Outro parâmetro" value={outro} onChange={(e) => setOutro(e.target.value)} />
        <button type="button" className="btn sm" disabled={!outro} onClick={() => { set(outro, 'valor', ''); setCampo('parametros', [...registrados.filter((p) => p.nome !== outro), { nome: outro, valor: '', aferido_por: user.id }]); setOutro(''); }}>+ Incluir</button>
      </div>}
    </div>
  );
}

function Prescricoes({ f, setCampo, apoio, ro, imprimir, podeImprimir }) {
  const lista = f.prescricoes || [];
  const setP = (i, v) => setCampo('prescricoes', lista.map((p, j) => (j === i ? v : p)));
  const modelos = (apoio.modelos || []).filter((m) => m.tipo === 'receita');
  return (
    <div className="lista-itens">
      {lista.map((p, i) => (
        <div key={i} className="card" style={{ marginBottom: 0, background: '#fafcfb' }}>
          <div className="card-head"><h2 style={{ fontSize: 14 }}>Receita {i + 1}</h2>
            <div className="acoes">
              <Select value={p.modelo_id} onChange={(v) => setP(i, { ...p, modelo_id: v })} options={modelos} vazio="Modelo padrão" style={{ width: 180 }} />
              {podeImprimir && <button type="button" className="btn sm" onClick={() => imprimir(i)} disabled={false}>Imprimir receita</button>}
              {!ro && <button type="button" className="btn sm danger" onClick={() => setCampo('prescricoes', lista.filter((_, j) => j !== i))}>Remover</button>}
            </div>
          </div>
          <ListaObjetos itens={p.itens || []} ro={ro} onChange={(itens) => setP(i, { ...p, itens })}
            campos={(it, set) => <>
              <Field label="Item"><Input value={it.item} onChange={set('item')} /></Field>
              <Field label="Apresentação"><Input value={it.apresentacao} onChange={set('apresentacao')} /></Field>
              <Field label="Posologia"><Input value={it.posologia} onChange={set('posologia')} /></Field>
              <Field label="Orientações"><Input value={it.orientacoes} onChange={set('orientacoes')} /></Field>
            </>} />
          <Field label="Observações da receita" opcional><TextArea rows={2} value={p.observacoes} onChange={(v) => setP(i, { ...p, observacoes: v })} /></Field>
        </div>
      ))}
      {!ro && <div><button type="button" className="btn sm" onClick={() => setCampo('prescricoes', [...lista, { itens: [{}] }])}>+ Nova receita</button></div>}
      {ro && !lista.length && <div className="mute small">Nenhuma prescrição.</div>}
    </div>
  );
}

function Exames({ a, recarregar, apoio }) {
  const acao = useAcao();
  const dlg = useDialog();
  const [edit, setEdit] = useState(null);
  const [up, setUp] = useState(null);
  const podeEditar = a.status !== 'cancelado' && a.permissoes.editar;
  const salvarExame = async () => {
    const r = await acao(() => (edit.id ? api.put(`/exames/${edit.id}`, edit) : api.post(`/atendimentos/${a.id}/exames`, edit)), 'Exame salvo.');
    if (r) { setEdit(null); recarregar(); }
  };
  const remover = async (url) => {
    const m = await dlg.prompt('Remover', { label: 'Motivo (registrado em auditoria)' });
    if (m && await acao(() => api.post(url, { motivo: m }), 'Removido.')) recarregar();
  };
  const enviar = async () => {
    const fd = new FormData();
    fd.append('arquivo', up.arquivo); fd.append('atendimento_id', a.id);
    if (up.descricao) fd.append('descricao', up.descricao);
    if (up.exame_id) fd.append('exame_id', up.exame_id);
    if (await acao(() => api.post('/anexos', fd), 'Anexo enviado.')) { setUp(null); recarregar(); }
  };
  const cfgAnexo = apoio.config?.anexos || {};
  return (
    <Card titulo="Exames complementares e anexos" id="exames" acoes={podeEditar && <>
      <button className="btn sm" onClick={() => setEdit({ status: 'solicitado', data_solicitacao: hojeISO() })}>+ Exame</button>
      {a.permissoes.editar && <button className="btn sm" onClick={() => setUp({})}>+ Anexo</button>}
    </>}>
      {!a.exames.length ? <div className="mute small">Nenhum exame registrado.</div> : (
        <div className="tabela-wrap"><table>
          <thead><tr><th>Exame</th><th>Solicitação</th><th>Status</th><th>Resultado</th><th></th></tr></thead>
          <tbody>{a.exames.map((e) => (
            <tr key={e.id}>
              <td><strong>{e.tipo}</strong><div className="mute small">{e.laboratorio}</div></td>
              <td className="small">{fmtData(e.data_solicitacao)}<div className="mute">{e.solicitante_nome}</div></td>
              <td><Badge v={e.status} />{e.data_realizacao && <div className="mute small">{fmtData(e.data_realizacao)}</div>}</td>
              <td className="small" style={{ whiteSpace: 'pre-wrap' }}>{e.resultado_texto}{e.conclusao && <div><strong>Conclusão do profissional:</strong> {e.conclusao}</div>}
                {a.anexos.filter((x) => x.exame_id === e.id).map((x) => <div key={x.id}>📎 <a href={`/api/anexos/${x.id}/arquivo`} target="_blank" rel="noreferrer">{x.nome_original}</a></div>)}
              </td>
              <td>{podeEditar && <button className="btn sm" onClick={() => setEdit(e)}>Editar</button>}
                {a.permissoes.excluir && <button className="btn sm danger" onClick={() => remover(`/exames/${e.id}/remover`)}>Remover</button>}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      <h3 style={{ fontSize: 15, margin: '16px 0 8px' }}>Anexos</h3>
      {!a.anexos.length ? <div className="mute small">Nenhum anexo. Anexos não substituem o registro textual do resultado.</div> : (
        <div className="grid">{a.anexos.map((x) => (
          <div key={x.id} className="item-linha" style={{ gridTemplateColumns: '1fr' }}>
            {x.mime?.startsWith('image/') ? <a href={`/api/anexos/${x.id}/arquivo`} target="_blank" rel="noreferrer"><img src={`/api/anexos/${x.id}/arquivo`} alt={x.descricao || x.nome_original} style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 6 }} /></a>
              : <a href={`/api/anexos/${x.id}/arquivo`} target="_blank" rel="noreferrer" className="btn sm">📄 Abrir {x.mime === 'application/pdf' ? 'PDF' : 'arquivo'}</a>}
            <div className="small"><strong>{x.descricao || x.nome_original}</strong><div className="mute">{fmtDataHora(x.enviado_em)} · {x.enviado_por_nome}</div></div>
            <div className="acoes">
              {a.permissoes.exportar && <a className="btn sm" href={`/api/anexos/${x.id}/arquivo?download=1`}>Baixar</a>}
              {a.permissoes.excluir && <button className="btn sm danger" onClick={() => remover(`/anexos/${x.id}/remover`)}>Remover</button>}
            </div>
          </div>))}</div>
      )}

      {edit && (
        <Modal titulo={edit.id ? 'Editar exame' : 'Novo exame'} onClose={() => setEdit(null)} largo acoes={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn primary" onClick={salvarExame}>Salvar</button></>}>
          <div className="grid">
            <Field label="Tipo de exame" span={2}><Input list="tipos-exame" value={edit.tipo} onChange={(v) => setEdit({ ...edit, tipo: v })} /><datalist id="tipos-exame">{apoio.lista('tipo_exame').map((t) => <option key={t} value={t} />)}</datalist></Field>
            <Field label="Data da solicitação"><Input type="date" value={edit.data_solicitacao} onChange={(v) => setEdit({ ...edit, data_solicitacao: v })} /></Field>
            <Field label="Profissional solicitante"><Select value={edit.solicitante_id} onChange={(v) => setEdit({ ...edit, solicitante_id: v })} options={(apoio.profissionais || []).filter((p) => p.ativo)} vazio="(eu)" /></Field>
            <Field label="Laboratório / serviço" opcional span={2}><Input value={edit.laboratorio} onChange={(v) => setEdit({ ...edit, laboratorio: v })} /></Field>
            <Field label="Status"><Select value={edit.status} onChange={(v) => setEdit({ ...edit, status: v })} vazio={false} options={[{ value: 'solicitado', label: 'Solicitado' }, { value: 'realizado', label: 'Realizado' }, { value: 'resultado_recebido', label: 'Resultado recebido' }]} /></Field>
            <Field label="Data de realização" opcional><Input type="date" value={edit.data_realizacao} onChange={(v) => setEdit({ ...edit, data_realizacao: v })} /></Field>
            <Field label="Resultado (texto)" span={4}><TextArea rows={4} value={edit.resultado_texto} onChange={(v) => setEdit({ ...edit, resultado_texto: v })} /></Field>
            <Field label="Conclusão do profissional" span={4}><TextArea rows={2} value={edit.conclusao} onChange={(v) => setEdit({ ...edit, conclusao: v })} /></Field>
          </div>
        </Modal>
      )}
      {up && (
        <Modal titulo="Enviar anexo" onClose={() => setUp(null)} acoes={<><button className="btn" onClick={() => setUp(null)}>Cancelar</button><button className="btn primary" disabled={!up.arquivo} onClick={enviar}>Enviar</button></>}>
          <div className="grid g2">
            <Field label="Arquivo" span={2} hint={`Tipos permitidos: ${(cfgAnexo.tipos_permitidos || []).join(', ') || 'todos'} · até ${cfgAnexo.tamanho_max_mb} MB`}>
              <input type="file" accept={(cfgAnexo.tipos_permitidos || []).join(',')} capture="environment" onChange={(e) => setUp({ ...up, arquivo: e.target.files[0] })} />
            </Field>
            <Field label="Descrição" span={2}><Input value={up.descricao} onChange={(v) => setUp({ ...up, descricao: v })} /></Field>
            <Field label="Vincular ao exame" opcional span={2}><Select value={up.exame_id} onChange={(v) => setUp({ ...up, exame_id: v })} options={a.exames.map((e) => ({ value: e.id, label: `${e.tipo} (${fmtData(e.data_solicitacao)})` }))} vazio="Nenhum" /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Assinaturas({ a, cfg, user, recarregar }) {
  const acao = useAcao();
  const [m, setM] = useState(null);
  const podeAssinar = a.status !== 'cancelado' && a.permissoes.editar;
  const abrir = (papel) => setM({ papel, modo: papel === 'veterinario' ? cfg.assinatura_modo_veterinario || 'ciencia' : cfg.assinatura_modo_responsavel || 'ciencia', nome: papel === 'responsavel' ? a.tutor.nome : user.nome });
  const registrar = async () => {
    if (await acao(() => api.post(`/atendimentos/${a.id}/assinaturas`, m), 'Registrado.')) { setM(null); recarregar(); }
  };
  const lista = (papel) => a.assinaturas.filter((s) => s.papel === papel);
  return (
    <Card titulo="Identificação e assinaturas">
      <div className="grid g2">
        {[['veterinario', `Médico-veterinário: ${a.veterinario_nome}${a.veterinario_registro ? ' — ' + a.veterinario_registro : ''}`], ['responsavel', `Responsável: ${a.tutor.nome}`]].map(([papel, titulo]) => (
          <div key={papel}>
            <strong className="small">{titulo}</strong>
            {lista(papel).map((s) => (
              <div key={s.id} className="small" style={{ margin: '6px 0' }}>
                {s.imagem && <img className="assin-img" src={s.imagem} alt="assinatura" />}
                <div>{MODOS_ASSIN[s.modo]} · {s.nome} · {fmtDataHora(s.registrado_em)} <span className="mute">(registrado por {s.registrado_por_nome})</span></div>
              </div>
            ))}
            {!lista(papel).length && <div className="mute small">Sem registro.</div>}
            {podeAssinar && (papel === 'responsavel' || a.veterinario_id === user.id) && <button className="btn sm" style={{ marginTop: 6 }} onClick={() => abrir(papel)}>{papel === 'responsavel' ? 'Registrar ciência/assinatura' : 'Assinar'}</button>}
          </div>
        ))}
      </div>
      {m && (
        <Modal titulo={m.papel === 'responsavel' ? 'Ciência / assinatura do responsável' : 'Assinatura do médico-veterinário'} onClose={() => setM(null)}
          acoes={<><button className="btn" onClick={() => setM(null)}>Cancelar</button><button className="btn primary" onClick={registrar}>Registrar</button></>}>
          <Field label="Forma"><Select value={m.modo} onChange={(v) => setM({ ...m, modo: v, imagem: null })} vazio={false} options={Object.entries(MODOS_ASSIN).filter(([k]) => k !== 'eletronica').map(([value, label]) => ({ value, label }))} /></Field>
          <Field label="Nome"><Input value={m.nome} onChange={(v) => setM({ ...m, nome: v })} /></Field>
          {m.modo === 'tela' && <Field label="Assine abaixo"><SignaturePad onChange={(img) => setM((x) => ({ ...x, imagem: img }))} /></Field>}
          {m.modo === 'digitalizada' && <Field label="Imagem da assinatura"><input type="file" accept="image/*" onChange={async (e) => setM({ ...m, imagem: await lerImagem(e.target.files[0]) })} /></Field>}
          {m.modo === 'ciencia' && <p className="small mute">Será registrado: data, hora e o usuário <strong>{user.nome}</strong> como responsável pelo registro.</p>}
          <p className="small mute">A validade jurídica da forma de assinatura deve ser confirmada pela responsável com orientação própria.</p>
        </Modal>
      )}
    </Card>
  );
}

function BaixaEstoque({ a, onClose }) {
  const acao = useAcao();
  const dlg = useDialog();
  const [kit, setKit] = useState([]);
  const [itens, setItens] = useState([]);
  useEffect(() => { api.get('/estoque/produtos?kit=1').then(setKit).catch(() => {}); }, []);
  const add = async (p) => {
    if (itens.some((i) => i.produto.id === p.id)) return;
    const det = await api.get(`/estoque/produtos/${p.id}`);
    setItens((x) => [...x, { produto: det, quantidade: 1, lote_id: det.lotes.find((l) => l.saldo > 0)?.id || '' }]);
  };
  const confirmar = async () => {
    for (const it of itens) {
      const body = { produto_id: it.produto.id, tipo: 'saida', motivo: 'consumo_atendimento', quantidade: it.quantidade, lote_id: it.lote_id || null, atendimento_id: a.id };
      try { await api.post('/estoque/movimentacoes', body); }
      catch (e) {
        if (e.data?.confirmar_vencido && await dlg.confirm('Lote vencido', `${it.produto.nome}: ${e.message}`)) {
          if (!await acao(() => api.post('/estoque/movimentacoes', { ...body, confirmar_vencido: true }))) return;
        } else { dlg.toast(`${it.produto.nome}: ${e.message}`, 'err'); return; }
      }
    }
    dlg.toast('Baixa registrada. Nenhuma cobrança foi gerada automaticamente.');
    onClose();
  };
  return (
    <Modal titulo="Baixa de materiais vinculada ao atendimento" largo onClose={onClose} acoes={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!itens.length} onClick={confirmar}>Registrar baixa</button></>}>
      <div className="alerta">O estoque registra consumo, não faturamento. Para cobrar, faça o lançamento no financeiro.</div>
      {kit.length > 0 && <><div className="small mute">Kit de visita:</div><div className="chips" style={{ margin: '6px 0 12px' }}>{kit.map((p) => <button key={p.id} type="button" className="chip" onClick={() => add(p)}>{p.nome} <span className="mute">({p.saldo})</span></button>)}</div></>}
      <Field label="Buscar produto"><Busca url="/estoque/produtos" placeholder="Nome ou código" render={(p) => <>{p.nome} <span className="mute small">saldo {p.saldo} {p.unidade_medida}</span></>} onSelect={add} /></Field>
      <div className="lista-itens" style={{ marginTop: 10 }}>
        {itens.map((it, i) => (
          <div key={it.produto.id} className="item-linha">
            <div><strong>{it.produto.nome}</strong><div className="mute small">saldo {it.produto.saldo} {it.produto.unidade_medida}</div></div>
            <Field label="Quantidade"><Input type="number" min="0" step="any" value={it.quantidade} onChange={(v) => setItens(itens.map((x, j) => (j === i ? { ...x, quantidade: v } : x)))} /></Field>
            <Field label="Lote" opcional><Select value={it.lote_id} onChange={(v) => setItens(itens.map((x, j) => (j === i ? { ...x, lote_id: v } : x)))} vazio="Sem lote"
              options={it.produto.lotes.filter((l) => l.saldo > 0).map((l) => ({ value: l.id, label: `${l.lote} · val. ${fmtData(l.validade)} · ${l.saldo}` }))} /></Field>
            <button className="btn sm danger" onClick={() => setItens(itens.filter((_, j) => j !== i))}>Remover</button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

function VersaoModal({ v, onClose }) {
  const s = v.snapshot;
  const d = s.dados || {};
  const linhas = Object.entries(d).filter(([, val]) => val && typeof val !== 'object');
  return (
    <Modal titulo={`Versão ${v.versao} — preservada em ${fmtDataHora(v.corrigido_em)}`} largo onClose={onClose}>
      <div className="alerta">Justificativa da correção: {v.justificativa}</div>
      <div className="grid g2 small">
        <Field label="Data / tipo"><div>{fmtData(s.data)} {s.hora} · {rotuloTipo(s.tipo, s.tipo_outro)}</div></Field>
        <Field label="Veterinário"><div>{s.veterinario_nome}</div></Field>
        {linhas.map(([k, val]) => <Field key={k} label={k.replace(/_/g, ' ')}><div style={{ whiteSpace: 'pre-wrap' }}>{String(val)}</div></Field>)}
        {d.problemas?.length > 0 && <Field label="Problemas"><div>{d.problemas.join('; ')}</div></Field>}
        {s.parametros?.length > 0 && <Field label="Parâmetros" span={2}><div>{s.parametros.map((p) => `${p.nome}: ${p.valor} ${p.unidade || ''}`).join(' · ')}</div></Field>}
        {s.prescricoes?.length > 0 && <Field label="Prescrições" span={2}><div>{s.prescricoes.flatMap((p) => p.itens).map((i) => `${i.item} ${i.apresentacao || ''} — ${i.posologia || ''}`).join('; ')}</div></Field>}
      </div>
    </Modal>
  );
}
