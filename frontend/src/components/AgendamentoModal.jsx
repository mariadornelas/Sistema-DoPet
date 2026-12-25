import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { Busca } from './extras';
import { Field, Input, Modal, Select, TextArea, useAcao, useApoio } from './ui';

/**
 * Janela de novo agendamento / reagendamento, usada pela Agenda e pelo prontuário.
 * `inicial` traz os campos já preenchidos (inclusive origem e procedimento_id, quando vem do prontuário).
 * `onSalvo(id)` recebe o id do agendamento criado ou editado.
 */
export default function AgendamentoModal({ inicial, onClose, onSalvo, aviso }) {
  const apoio = useApoio();
  const acao = useAcao();
  const [edit, setEdit] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  const vets = (apoio.profissionais || []).filter((p) => p.ativo);
  const set = (k) => (v) => setEdit((e) => ({ ...e, [k]: v }));

  const salvar = async () => {
    setSalvando(true);
    const r = await acao(() => (edit.id ? api.put(`/agenda/${edit.id}`, edit) : api.post('/agenda', edit)), edit.id ? 'Agendamento atualizado.' : 'Agendado.');
    setSalvando(false);
    if (r) onSalvo?.(edit.id || r.id);
  };

  // Portal: desenha a janela no corpo da página, acima de qualquer quadro (ex.: coluna lateral do prontuário).
  return createPortal(
    <Modal titulo={edit.id ? 'Editar / reagendar' : 'Novo agendamento'} largo onClose={onClose}
      acoes={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={salvar} disabled={salvando}>Salvar</button></>}>
      {aviso && <div className="alerta info" style={{ marginBottom: 12 }}>{aviso}</div>}
      <div className="grid">
        <Field label="Animal" span={2}>
          {edit.animal_id ? <div className="acoes"><strong>{edit.animal}</strong> <span className="mute">{edit.tutor}</span>{!edit.origem && <button className="btn sm" onClick={() => setEdit({ ...edit, animal_id: null, animal: null, tutor_id: null })}>Trocar</button>}</div>
            : <Busca url="/animais" placeholder="Buscar animal" render={(a) => <>{a.nome} <span className="mute small">{a.tutor}</span></>} onSelect={(a) => setEdit({ ...edit, animal_id: a.id, animal: a.nome, tutor_id: a.tutor_id, tutor: a.tutor })} />}
        </Field>
        <Field label="Data e hora"><Input type="datetime-local" value={edit.inicio} onChange={set('inicio')} /></Field>
        <Field label="Duração (min)" opcional><Input type="number" value={edit.duracao_min} onChange={set('duracao_min')} /></Field>
        <Field label="Tipo"><Select value={edit.tipo} onChange={set('tipo')} options={apoio.listaCod('tipo_atendimento')} /></Field>
        <Field label="Profissional"><Select value={edit.veterinario_id} onChange={set('veterinario_id')} options={vets} /></Field>
        <Field label="Ordem da visita no dia" opcional><Input type="number" min="1" value={edit.ordem_visita} onChange={set('ordem_visita')} /></Field>
        <Field label="Deslocamento estimado (min)" opcional><Input type="number" value={edit.deslocamento_min} onChange={set('deslocamento_min')} /></Field>
        <Field label="Endereço" opcional span={4} hint="Em visitas domiciliares, se vazio, usa o endereço do responsável."><Input value={edit.endereco} onChange={set('endereco')} /></Field>
        <Field label="Observações" opcional span={4}><TextArea rows={2} value={edit.observacoes} onChange={set('observacoes')} /></Field>
      </div>
    </Modal>,
    document.body,
  );
}
