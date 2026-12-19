import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth, useInatividade } from '../auth';
import { Modal } from './ui';

const MENU = [
  { to: '/', label: 'Início', icon: '⌂', fim: true },
  { to: '/agenda', label: 'Agenda', icon: '▦', perm: 'agenda' },
  { to: '/atendimentos', label: 'Atendimentos', icon: '✚', perm: 'clinico' },
  { to: '/tutores', label: 'Responsáveis', icon: '☺', perm: 'cadastro' },
  { to: '/animais', label: 'Animais', icon: '🐾', perm: 'cadastro' },
  { to: '/financeiro', label: 'Financeiro', icon: '$', perm: 'financeiro' },
  { to: '/estoque', label: 'Estoque', icon: '▤', perm: 'estoque' },
  { sep: 'Administração' },
  { to: '/usuarios', label: 'Usuários', icon: '👤', perm: 'usuarios' },
  { to: '/perfis', label: 'Perfis e permissões', icon: '🔑', perm: 'usuarios' },
  { to: '/auditoria', label: 'Auditoria', icon: '🕮', perm: 'auditoria' },
  { to: '/configuracoes', label: 'Configurações', icon: '⚙', perm: 'configuracoes' },
];

export default function Layout() {
  const { user, sair, pode } = useAuth();
  const { restante, continuar } = useInatividade();
  const [aberto, setAberto] = useState(false);
  const loc = useLocation();
  const itens = MENU.filter((m) => m.sep || !m.perm || pode(m.perm));
  const visiveis = itens.filter((m, i) => !m.sep || (itens[i + 1] && !itens[i + 1].sep));

  return (
    <div className={`app ${aberto ? 'menu-aberto' : ''}`}>
      <aside className="sidebar" onClick={() => setAberto(false)}>
        <div className="marca"><img src="/logo-dopet.png" alt="DoPet" />{user.clinica?.nome && !['DOPET','DoPet'].includes(user.clinica.nome) && <div>{user.clinica.nome}</div>}<small>Prontuário veterinário</small></div>
        <nav>
          {visiveis.map((m, i) => m.sep
            ? <div key={i} className="nav-sep">{m.sep}</div>
            : <NavLink key={m.to} to={m.to} end={m.fim}><span className="ic">{m.icon}</span>{m.label}</NavLink>)}
        </nav>
        <div className="user-box">
          <NavLink to="/minha-conta" className="user-link">
            <strong>{user.nome}</strong>
            <small>{user.perfis?.map((p) => p.nome).join(', ') || 'Sem perfil'}</small>
          </NavLink>
          <button className="btn sm ghost" onClick={sair}>Sair</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="hamb" onClick={() => setAberto(!aberto)} aria-label="Menu">☰</button>
          <img className="topbar-logo" src="/logo-simbolo.png" alt="" /><span className="topbar-title">{user.clinica?.nome || 'DoPet'}</span>
        </header>
        <main key={loc.pathname.split('/')[1]}><Outlet /></main>
      </div>
      {restante !== null && (
        <Modal titulo="Sessão prestes a expirar" onClose={continuar} acoes={<>
          <button className="btn" onClick={sair}>Sair agora</button>
          <button className="btn primary" onClick={continuar}>Continuar conectado</button>
        </>}>
          <p>Por inatividade, sua sessão será encerrada em <strong>{restante}s</strong>. Rascunhos em edição são salvos automaticamente.</p>
        </Modal>
      )}
    </div>
  );
}
