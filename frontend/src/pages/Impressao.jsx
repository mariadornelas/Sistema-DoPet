import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtData, fmtDataHora, idade, rotuloTipo, useApoio } from '../components/ui';

const NOMES = { prontuario: 'Prontuário', receita: 'Receita', termo: 'Termo de ciência', atestado: 'Atestado' };

/** Versão impressa / PDF (via "Salvar como PDF" do navegador). Registra quem imprimiu/exportou e quando. */
export default function Impressao() {
  const { tipo, id } = useParams();
  const [atendId, idx] = String(id).split('-');
  const { user } = useAuth();
  const apoio = useApoio();
  const [a, setA] = useState(null);
  const [erro, setErro] = useState('');
  const [saida, setSaida] = useState(null);

  useEffect(() => { api.get(`/atendimentos/${atendId}`).then(setA).catch((e) => setErro(e.message)); }, [atendId]);

  const registrar = async (acao) => {
    try {
      const r = await api.post(`/atendimentos/${atendId}/registrar-saida`, { acao, documento: NOMES[tipo] });
      setSaida({ ...r, acao });
      setTimeout(() => window.print(), 100);
    } catch (e) { setErro(e.message); }
  };

  if (erro) return <div className="print-page"><div className="alerta err">{erro}</div></div>;
  if (!a || !apoio.carregado) return <div className="print-page">Carregando…</div>;

  const clinica = apoio.config?.clinica || {};
  const modelos = apoio.modelos || [];
  const subst = (txt) => (txt || '')
    .replace(/\{clinica\}/g, clinica.nome || '').replace(/\{veterinario\}/g, a.veterinario_nome).replace(/\{registro\}/g, a.veterinario_registro || '')
    .replace(/\{animal\}/g, a.animal_nome).replace(/\{responsavel\}/g, a.tutor.nome).replace(/\{data\}/g, fmtData(a.data));
  const d = a.dados || {};
  const pode = a.permissoes;

  const Cab = () => (
    <div className="print-cab">
      <img className="print-logo" src="/logo-dopet.png" alt="DoPet" />
      <div>
        <h1>{NOMES[tipo]}</h1>
        <div style={{ fontWeight: 600 }}>{clinica.nome || 'DoPet'}</div>
        <div className="small">{[clinica.endereco, clinica.telefone, clinica.documento].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );
  const Rodape = () => (
    <div className="print-rodape">
      Atendimento {a.numero}{a.versao > 1 ? ` (versão ${a.versao})` : ''} · Status: {a.status}
      {saida ? ` · ${saida.acao === 'exportar' ? 'Exportado' : 'Impresso'} por ${saida.por} em ${fmtDataHora(saida.em)}` : ` · Gerado por ${user.nome}`}
    </div>
  );
  const Linha = ({ l, v }) => (v ? <div><strong>{l}:</strong> <span className="pre">{v}</span></div> : null);
  const Assin = () => (
    <div style={{ display: 'flex', gap: 40, marginTop: 40 }}>
      {['veterinario', 'responsavel'].map((p) => {
        const s = a.assinaturas.filter((x) => x.papel === p).pop();
        return (
          <div key={p} style={{ flex: 1, textAlign: 'center' }}>
            {s?.imagem ? <img src={s.imagem} alt="" style={{ maxHeight: 60 }} /> : <div style={{ height: 60 }} />}
            <div style={{ borderTop: '1px solid #333' }}>{p === 'veterinario' ? `${a.veterinario_nome}${a.veterinario_registro ? ' — ' + a.veterinario_registro : ''}` : a.tutor.nome}</div>
            {s && <div className="small mute">{s.modo === 'ciencia' ? 'Ciência registrada' : 'Assinado'} em {fmtDataHora(s.registrado_em)}</div>}
          </div>
        );
      })}
    </div>
  );

  let corpo;
  if (tipo === 'receita') {
    const p = a.prescricoes[Number(idx) || 0];
    const m = modelos.find((x) => String(x.id) === String(p?.modelo_id)) || modelos.find((x) => x.tipo === 'receita');
    corpo = !p ? <div className="alerta warn">Receita não encontrada. Salve o prontuário e tente novamente.</div> : (<>
      {m?.cabecalho && <div className="pre" style={{ textAlign: 'center', fontWeight: 600 }}>{subst(m.cabecalho)}</div>}
      <p><strong>Animal:</strong> {a.animal_nome} ({a.animal.especie || '—'}) · <strong>Responsável:</strong> {a.tutor.nome} · <strong>Data:</strong> {fmtData(a.data)}</p>
      {m?.corpo && <div className="pre">{subst(m.corpo)}</div>}
      <ol style={{ fontSize: 14 }}>{p.itens.map((i) => (
        <li key={i.id} style={{ marginBottom: 10 }}><strong>{i.item}</strong>{i.apresentacao && ` — ${i.apresentacao}`}<div>{i.posologia}</div>{i.orientacoes && <div className="small">{i.orientacoes}</div>}</li>
      ))}</ol>
      {p.observacoes && <p className="pre">{p.observacoes}</p>}
      <div style={{ marginTop: 50, textAlign: 'center' }}>
        <div style={{ borderTop: '1px solid #333', width: 300, margin: '0 auto' }}>{m?.rodape ? subst(m.rodape) : `${a.veterinario_nome} ${a.veterinario_registro || ''}`}</div>
      </div>
    </>);
  } else if (tipo === 'termo' || tipo === 'atestado') {
    const m = modelos.find((x) => x.tipo === tipo);
    corpo = (<>
      {m?.cabecalho && <div className="pre" style={{ textAlign: 'center', fontWeight: 600 }}>{subst(m.cabecalho)}</div>}
      <div className="pre" style={{ fontSize: 14, margin: '20px 0' }}>{m ? subst(m.corpo) : 'Modelo não configurado (Configurações → Modelos de documentos).'}</div>
      {tipo === 'termo' && (d.orientacoes || d.sinais_alerta) && <><h2>Orientações</h2><div className="pre">{d.orientacoes}</div>{d.sinais_alerta && <><h2>Sinais de alerta</h2><div className="pre">{d.sinais_alerta}</div></>}</>}
      <p>{fmtData(a.data)}</p>
      <Assin />
      {m?.rodape && <div className="pre small" style={{ marginTop: 20 }}>{subst(m.rodape)}</div>}
    </>);
  } else {
    const dom = d.domiciliar || {};
    corpo = (<>
      <h2>Identificação do atendimento</h2>
      <div className="pg">
        <Linha l="Número" v={a.numero} /><Linha l="Data" v={`${fmtData(a.data)} ${a.hora || ''}`} /><Linha l="Tipo" v={rotuloTipo(a.tipo, a.tipo_outro)} />
        <Linha l="Local" v={a.local} /><Linha l="Forma" v={a.forma === 'convenio' ? `Convênio ${a.convenio_nome || ''}` : 'Particular'} />
        <Linha l="Médico-veterinário" v={`${a.veterinario_nome}${a.veterinario_registro ? ' — ' + a.veterinario_registro : ''}`} />
      </div>
      <h2>Responsável</h2>
      <div className="pg"><Linha l="Nome" v={a.tutor.nome} /><Linha l="CPF" v={a.tutor.cpf} /><Linha l="Telefone" v={a.tutor.telefones.map((t) => t.numero).join(', ')} />
        <Linha l="Endereço" v={[a.tutor.logradouro, a.tutor.numero, a.tutor.bairro, a.tutor.cidade].filter(Boolean).join(', ')} /></div>
      <h2>Animal</h2>
      <div className="pg">
        <Linha l="Nome" v={a.animal_nome} /><Linha l="Espécie" v={a.animal.especie} /><Linha l="Raça" v={a.animal.raca} />
        <Linha l="Sexo" v={{ macho: 'Macho', femea: 'Fêmea' }[a.animal.sexo]} /><Linha l="Idade" v={idade(a.animal.data_nascimento) || a.animal.idade_informada} />
        <Linha l="Reprodutivo" v={{ sim: 'Castrado', nao: 'Não castrado' }[a.animal.castrado]} /><Linha l="Temperamento" v={a.animal.temperamento} />
      </div>
      <h2>Motivo da consulta e histórico</h2>
      <Linha l="Queixa principal" v={d.queixa} /><Linha l="Início e evolução" v={d.inicio_evolucao} /><Linha l="Histórico médico e cirúrgico" v={d.historico_medico} />
      <Linha l="Medicamentos e suplementos em uso" v={d.medicamentos_uso} /><Linha l="Alimentação, ambiente e rotina" v={d.alimentacao} />
      <Linha l="Alergias ou reações" v={d.alergias} /><Linha l="Relato do responsável (não é achado clínico)" v={d.relato_responsavel} />
      <h2>Avaliação clínica</h2>
      <Linha l="Estado geral" v={d.estado_geral} /><Linha l="Comportamento" v={d.comportamento} />
      {a.parametros.length > 0 && <table><tbody>{a.parametros.map((p) => <tr key={p.id}><td>{p.nome}</td><td>{p.valor} {p.unidade}</td><td className="small">{fmtDataHora(p.aferido_em)} {p.aferido_por_nome}</td></tr>)}</tbody></table>}
      {Object.entries(d.exame_sistemas || {}).filter(([, v]) => v.achados || v.obs).map(([s, v]) => <Linha key={s} l={s} v={[v.achados, v.obs].filter(Boolean).join(' — ')} />)}
      {a.exames.length > 0 && <><h2>Exames complementares</h2>{a.exames.map((e) => <div key={e.id} style={{ marginBottom: 6 }}><strong>{e.tipo}</strong> ({e.status}, sol. {fmtData(e.data_solicitacao)}){e.resultado_texto && <div className="pre">{e.resultado_texto}</div>}{e.conclusao && <div><em>Conclusão:</em> {e.conclusao}</div>}</div>)}</>}
      <h2>Avaliação, diagnóstico e conduta</h2>
      {d.problemas?.filter(Boolean).length > 0 && <div><strong>Problemas:</strong><ol>{d.problemas.filter(Boolean).map((p, i) => <li key={i}>{p}</li>)}</ol></div>}
      <Linha l="Hipóteses" v={d.hipoteses} /><Linha l="Diagnóstico" v={d.diagnostico} /><Linha l="Plano terapêutico" v={d.plano_terapeutico} /><Linha l="Orientações" v={d.orientacoes} />
      {a.prescricoes.map((p, i) => <div key={p.id}><strong>Prescrição {i + 1}:</strong><ul>{p.itens.map((it) => <li key={it.id}>{it.item} {it.apresentacao} — {it.posologia} {it.orientacoes}</li>)}</ul></div>)}
      {a.procedimentos.length > 0 && <div><strong>Procedimentos:</strong><ul>{a.procedimentos.map((p) => <li key={p.id}>{p.descricao} ({p.situacao}, {fmtData(p.data)}, {p.profissional_nome})</li>)}</ul></div>}
      {a.encaminhamentos.length > 0 && <div><strong>Encaminhamentos:</strong><ul>{a.encaminhamentos.map((e) => <li key={e.id}>{e.destino} {e.especialidade} — {e.motivo} ({fmtData(e.data)})</li>)}</ul></div>}
      <Linha l="Retorno" v={[d.retorno_data && fmtData(d.retorno_data), d.retorno_intervalo].filter(Boolean).join(' / ')} /><Linha l="Sinais de alerta" v={d.sinais_alerta} />
      {(a.tipo === 'domiciliar' || a.mostrar_domiciliar) && <><h2>Atendimento domiciliar</h2>
        <Linha l="Horários" v={[dom.hora_saida && `saída ${dom.hora_saida}`, dom.hora_chegada && `chegada ${dom.hora_chegada}`, dom.hora_saida_local && `saída do local ${dom.hora_saida_local}`, dom.hora_retorno && `retorno ${dom.hora_retorno}`].filter(Boolean).join(' · ')} />
        <Linha l="Deslocamento" v={dom.deslocamento} /><Linha l="Condições do ambiente" v={[...(dom.condicoes_tags || []), dom.condicoes_ambiente].filter(Boolean).join('; ')} />
        <Linha l="Procedimentos no local" v={dom.procedimentos_local} /><Linha l="Limitações / intercorrências" v={[...(dom.limitacoes_tags || []), dom.limitacoes].filter(Boolean).join('; ')} /></>}
      <h2>Comunicação e encerramento</h2>
      <Linha l="Dúvidas e respostas" v={d.duvidas} /><Linha l="Compreensão das orientações" v={d.compreensao_confirmada ? `Confirmada pelo profissional${d.compreensao_obs ? ' — ' + d.compreensao_obs : ''}` : null} />
      <Linha l="Observações adicionais" v={d.observacoes_finais} />
      <Assin />
    </>);
  }

  return (
    <>
      <div className="print-toolbar">
        {pode.imprimir && <button className="btn primary" onClick={() => registrar('imprimir')}>Imprimir</button>}
        {pode.exportar && <button className="btn" onClick={() => registrar('exportar')}>Salvar como PDF</button>}
        <button className="btn" onClick={() => window.close()}>Fechar</button>
        {!pode.imprimir && !pode.exportar && <span className="alerta err">Seu perfil não tem permissão para imprimir ou exportar.</span>}
      </div>
      <div className="print-page" style={!pode.imprimir && !pode.exportar ? { display: 'none' } : null}>
        <Cab />
        {corpo}
        <Rodape />
      </div>
    </>
  );
}
