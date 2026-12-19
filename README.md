# DOPET — Sistema Digital de Prontuário Veterinário

Implementação do roteiro "Sistema Digital de Prontuário Veterinário": prontuário clínico, acesso e segurança, auditoria, financeiro, estoque e configurações.

| Camada | Tecnologia |
|---|---|
| Banco de dados | SQLite embutido no Node.js (`node:sqlite`, arquivo único, nada para compilar). Schema em `backend/src/db/schema.sql` |
| Back-end (API) | Node.js 22.13+ e Express |
| Front-end | React 18 e Vite, responsivo para celular, tablet e computador |

## Como executar

Pré-requisito: **Node.js 22.13 ou superior** (a versão LTS do site nodejs.org serve). Não é preciso instalar Visual Studio nem Python.

```bash
npm run instalar      # instala dependências do back e do front
npm run build         # compila o front-end
npm start             # sobe a API e serve o front em http://localhost:3001
```

**Primeiro acesso:** `admin@dopet.local` / `Dopet@2026`. A troca de senha é obrigatória no primeiro login.
Para definir outro acesso inicial, use as variáveis `ADMIN_EMAIL` e `ADMIN_SENHA` antes do primeiro `npm start`.

**Desenvolvimento** (com recarga automática), em dois terminais:

```bash
npm run dev:api       # API em :3001
npm run dev:web       # front em http://localhost:5173 (encaminha /api para :3001)
```

### Variáveis de ambiente (opcionais)

| Variável | Uso |
|---|---|
| `PORT` | Porta da API (padrão 3001) |
| `DATA_DIR` | Pasta do banco e dos anexos (padrão `backend/data`) |
| `COOKIE_SECURE=1` | Cookie de sessão só via HTTPS (use em produção) |
| `TRUST_PROXY=1` | Quando estiver atrás de proxy reverso (nginx etc.) |
| `APP_URL` | URL pública, usada no link de recuperação de senha |

**Backup:** copie a pasta `DATA_DIR` inteira (`dopet.db` e `anexos/`). Copie-a com o servidor parado, ou use `sqlite3 dopet.db ".backup copia.db"`.

## Estrutura

```
backend/
  src/db/schema.sql        tabelas, índices e travas de imutabilidade
  src/db/seed.js           carga inicial: perfil admin, listas, parâmetros
  src/constants.js         módulos da matriz de permissões e configurações padrão
  src/middleware/auth.js   sessão, permissões, escopo de prontuários
  src/services/            segurança (senha, 2º fator), auditoria, configurações
  src/routes/              auth, usuarios, config, cadastro, agenda, atendimentos, financeiro, estoque
frontend/
  src/pages/               telas (Prontuario.jsx é o editor do atendimento)
  src/components/          componentes de interface, busca, assinatura em tela
```

## Como cada item do roteiro foi atendido

**2. Prontuário clínico**
- **Número do atendimento:** gerado pelo sistema (`AT-AAAA-000001`) e sem edição manual.
- **Ciclo do atendimento:** rascunho → em andamento → concluído, ou cancelado (com motivo e usuário).
- **Salvamento:** automático a cada 2 s. Sem conexão, o rascunho fica guardado no próprio aparelho e é enviado quando a rede volta.
- **Após concluir:** a edição direta fica bloqueada. Alterações passam a ser feitas por **correção com justificativa**, e a versão anterior continua disponível para consulta (tabela `atendimento_versoes`, imutável).
- **Histórico do animal:** cada campo mostra os registros anteriores para consulta, sem copiar o texto. Os parâmetros mostram o valor anterior só como histórico, sem interpretação.
- **Campos do roteiro:** todos os campos dos itens 2.1 a 2.9 estão no editor. O relato do responsável fica destacado como "não é achado clínico".
- **Exames e anexos:** cada exame tem resultado em texto e conclusão do profissional. Os anexos podem ser pré-visualizados, os tipos e tamanhos aceitos são configuráveis e a remoção é apenas lógica, com auditoria.
- **Bloco domiciliar:** aparece quando o tipo é domiciliar, ou em qualquer tipo se isso for habilitado nas configurações. Tem horários e condições do ambiente em opções clicáveis.
- **Assinaturas:** em tela, digitalizada ou registro de ciência.
- **Impressão e PDF:** o prontuário, a receita, o atestado e o termo saem com a identificação de quem imprimiu ou exportou.

**4. Acesso e segurança**
- **Perfis e permissões:** os perfis são configuráveis, com uma matriz módulo × ação (ver, criar, editar, corrigir, excluir, imprimir, exportar) e um resumo legível. Quem tem vários perfis soma as permissões.
- **Escopo de prontuários:** todos, só os da unidade ou só os do próprio profissional, mais acessos temporários com prazo.
- **Dados sensíveis do responsável:** permissão separada. Sem ela, CPF, endereço e contatos aparecem mascarados.
- **Senhas e sessão:** política de senha configurável (com histórico e troca periódica), bloqueio por tentativas, encerramento por inatividade com aviso e opção de sessão única.
- **Segundo fator:** por aplicativo autenticador (TOTP) ou por código enviado por e-mail.
- **Auditoria:** registra criação, edição, correção, exclusão, impressão, exportação, login, logout, falhas, bloqueios, acessos negados e mudanças de permissão. O banco **impede** alterar ou apagar a trilha.

**5. Financeiro**
- **Faturado, recebido e pendente:** sempre separados em todas as telas e relatórios.
- **Descontos:** por item ou sobre o total, com justificativa e limite por perfil. Acima do limite, é preciso a autorização de outro usuário.
- **Pagamentos:** parciais, em várias formas e com estorno.
- **Sem apagar:** um lançamento nunca é apagado (o banco bloqueia); ele é cancelado.
- **Relatórios:** por profissional, recebimentos e pendências, com exportação em CSV.
- **Comissões e repasses:** só a estrutura de dados, sem nenhum cálculo, conforme o item 5.7.

**6. Estoque**
- **Movimentações:** entradas, saídas, perdas, ajustes (com permissão própria) e inventário com aprovação.
- **Correções:** as movimentações não podem ser editadas; um erro é corrigido com uma movimentação inversa.
- **Saldo:** calculado a partir das movimentações.
- **Lotes e alertas:** lotes com validade e alertas de mínimo, vencimento, zerado, sem movimentação e sem inventário. A saída de item vencido pode só avisar ou ser bloqueada.
- **Baixa no atendimento:** feita pelo prontuário, com kit de visita. **Não gera cobrança.**

## Pendências que dependem da responsável (item 7)

Os valores abaixo vêm preenchidos só para o sistema funcionar e **devem ser revistos** em *Configurações*. Nenhum deles é decisão do roteiro:
- tamanho de senha, tempo de sessão, número de tentativas e duração do bloqueio
- antecedência dos alertas de estoque e tipos e tamanhos de anexo
- os perfis de exemplo (Médico-veterinário, Auxiliar, Recepção etc.) e as permissões de cada um
- campos obrigatórios para concluir (nenhum por padrão), formas de assinatura e modelos de documentos
- regras de comissão e repasse, prazo de guarda e validade jurídica das assinaturas

## Limitações desta versão

- **E-mail:** sem servidor configurado, os e-mails (código de acesso e recuperação de senha) aparecem no console do servidor. Para uso real, integre um provedor de e-mail em `backend/src/services/security.js` (função `enviarEmail`).
- **PDF:** é gerado pelo "Salvar como PDF" do navegador, na tela de impressão.
- **Assinatura eletrônica com validação** (certificado digital): só a opção está prevista; a integração não está feita.
- **Envio de resumo ao responsável** (item 8): não implementado, porque o roteiro deixa "a definir".
- **Banco:** o SQLite atende bem uma clínica. Para várias unidades com muito uso simultâneo, o schema pode ser migrado para PostgreSQL.
