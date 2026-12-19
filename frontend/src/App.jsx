import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import { Login, TrocarSenhaObrigatoria, RedefinirSenha } from './pages/Login';
import Painel from './pages/Painel';
import Agenda from './pages/Agenda';
import { TutoresLista, TutorDetalhe, TutorForm } from './pages/Tutores';
import { AnimaisLista, AnimalFicha, AnimalForm } from './pages/Animais';
import { AtendimentosLista, NovoAtendimento } from './pages/Atendimentos';
import Prontuario from './pages/Prontuario';
import Impressao from './pages/Impressao';
import Financeiro, { LancamentoDetalhe, LancamentoForm } from './pages/Financeiro';
import Estoque, { ProdutoDetalhe, InventarioDetalhe } from './pages/Estoque';
import { UsuariosLista, UsuarioDetalhe } from './pages/Usuarios';
import Perfis from './pages/Perfis';
import Auditoria from './pages/Auditoria';
import Configuracoes from './pages/Configuracoes';
import MinhaConta from './pages/MinhaConta';

function Protegida({ perm, children }) {
  const { pode } = useAuth();
  if (perm && !pode(...perm.split(':'))) return <div className="page"><div className="alerta err">Seu perfil não tem acesso a esta área.</div></div>;
  return children;
}

export default function App() {
  const { user } = useAuth();
  if (user === undefined) return <div className="splash">Carregando…</div>;

  if (!user) {
    return (
      <Routes>
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  if (user.deve_trocar_senha) return <TrocarSenhaObrigatoria />;

  return (
    <Routes>
      <Route path="/imprimir/:tipo/:id" element={<Impressao />} />
      <Route element={<Layout />}>
        <Route index element={<Painel />} />
        <Route path="agenda" element={<Protegida perm="agenda"><Agenda /></Protegida>} />
        <Route path="atendimentos" element={<Protegida perm="clinico"><AtendimentosLista /></Protegida>} />
        <Route path="atendimentos/novo" element={<Protegida perm="clinico:criar"><NovoAtendimento /></Protegida>} />
        <Route path="atendimentos/:id" element={<Protegida perm="clinico"><Prontuario /></Protegida>} />
        <Route path="tutores" element={<Protegida perm="cadastro"><TutoresLista /></Protegida>} />
        <Route path="tutores/novo" element={<Protegida perm="cadastro:criar"><TutorForm /></Protegida>} />
        <Route path="tutores/:id" element={<Protegida perm="cadastro"><TutorDetalhe /></Protegida>} />
        <Route path="tutores/:id/editar" element={<Protegida perm="cadastro:editar"><TutorForm /></Protegida>} />
        <Route path="animais" element={<Protegida perm="cadastro"><AnimaisLista /></Protegida>} />
        <Route path="animais/novo" element={<Protegida perm="cadastro:criar"><AnimalForm /></Protegida>} />
        <Route path="animais/:id" element={<Protegida perm="cadastro"><AnimalFicha /></Protegida>} />
        <Route path="animais/:id/editar" element={<Protegida perm="cadastro:editar"><AnimalForm /></Protegida>} />
        <Route path="financeiro" element={<Protegida perm="financeiro"><Financeiro /></Protegida>} />
        <Route path="financeiro/novo" element={<Protegida perm="financeiro:criar"><LancamentoForm /></Protegida>} />
        <Route path="financeiro/:id" element={<Protegida perm="financeiro"><LancamentoDetalhe /></Protegida>} />
        <Route path="financeiro/:id/editar" element={<Protegida perm="financeiro:editar"><LancamentoForm /></Protegida>} />
        <Route path="estoque" element={<Protegida perm="estoque"><Estoque /></Protegida>} />
        <Route path="estoque/produtos/:id" element={<Protegida perm="estoque"><ProdutoDetalhe /></Protegida>} />
        <Route path="estoque/inventarios/:id" element={<Protegida perm="estoque_ajustes"><InventarioDetalhe /></Protegida>} />
        <Route path="usuarios" element={<Protegida perm="usuarios"><UsuariosLista /></Protegida>} />
        <Route path="usuarios/:id" element={<Protegida perm="usuarios"><UsuarioDetalhe /></Protegida>} />
        <Route path="perfis" element={<Protegida perm="usuarios"><Perfis /></Protegida>} />
        <Route path="auditoria" element={<Protegida perm="auditoria"><Auditoria /></Protegida>} />
        <Route path="configuracoes" element={<Protegida perm="configuracoes"><Configuracoes /></Protegida>} />
        <Route path="minha-conta" element={<MinhaConta />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Route>
    </Routes>
  );
}
