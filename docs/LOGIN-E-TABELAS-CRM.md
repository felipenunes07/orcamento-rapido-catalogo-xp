# Cadastro opcional e tabelas do CRM

O catálogo continua público. O botão **Entrar / cadastrar** aceita e-mail ou telefone brasileiro com DDD e senha. O cadastro pede nome e contato; loja, cidade, UF e endereço são opcionais. E-mail e telefone usam a confirmação configurada no Supabase. Recuperação de senha usa link por e-mail ou código por SMS.

Apenas contas criadas pelo catálogo entram neste painel. Novas contas começam no **Mais 5**. A equipe identifica o cadastro no CRM, vincula um CL existente e escolhe Mais 1, 2, 3, 4 ou 5. O login do catálogo não concede acesso ao CRM.

## Ativação

1. Aplicar `supabase/migrations/20261207232612_catalog_customer_accounts.sql` no projeto **gxvxgpwdgkeskttasrfz**, do catálogo. Não executar no banco do CRM.
2. Em Authentication, habilitar cadastro por e-mail/senha e configurar confirmação e envio de e-mail. Habilitar telefone/senha e um provedor SMS antes de oferecer cadastro por telefone. Sem provedor SMS, a interface informa a indisponibilidade; não há conta de telefone fictícia nem envio pelo WhatsApp.
3. Configurar Site URL e Redirect URLs com a origem de produção do catálogo (também usada para confirmação e recuperação). Para desenvolvimento, incluir a origem local usada no teste.
4. No backend do CRM, definir `CATALOG_SUPABASE_URL=https://gxvxgpwdgkeskttasrfz.supabase.co` e `CATALOG_SUPABASE_SERVICE_ROLE_KEY` com a chave de servidor **deste projeto**. Nunca colocar essa chave no frontend ou em variável `VITE_`.
5. Publicar a mudança do CRM. Após validar a migração, o envio de e-mail e SMS e a integração com o CRM, definir `VITE_CATALOG_ACCOUNTS_ENABLED=true` no deploy do catálogo. O botão de conta só aparece com essa variável ativa. Para testar localmente com a integração configurada, iniciar o Vite com a mesma variável.

## Preços e sessão

- A disponibilidade segue a regra original do campo Ativo: S e Últimas Unidades aparecem, N fica oculto e se mantém a compatibilidade com o campo vazio. DOC de carga continua com quantidade em múltiplos de cinco. O resumo reconsulta o catálogo e impede o envio de um item que tenha sido desativado depois de entrar no carrinho.
- Mais 5 conserva o preço normal. Mais 1..4 usa o cabeçalho numérico correspondente da planilha. Não é um desconto percentual nem uma subtração fixa.
- Coluna vazia, inválida, zerada ou ausente conserva o preço normal do item. Isso inclui baterias sem tabela diferenciada. Peças com promoção usam exatamente o valor promocional do catálogo, inclusive quando alguma tabela ou código antigo resultar em valor inferior. O resumo bloqueia itens removidos ou desativados na planilha antes de salvar. A economia no carrinho e no resumo compara os mesmos itens e quantidades com a tabela Mais 5, considerando as promoções nos dois totais.
- Para contas logadas, a tabela do banco tem prioridade sobre qualquer código antigo. Visitantes mantêm o uso anterior dos códigos; sem código, o padrão é Mais 5.
- O catálogo consulta a configuração a cada 30 segundos e ao voltar à janela. A atualização alcança todos os itens do carrinho, inclusive os ocultos pelos filtros. O resumo consulta os produtos novamente antes de salvar. Produtos são reencontrados pelo SKU, pois o número da linha da planilha pode mudar.
- A sessão é persistida e renovada pelo Supabase no mesmo navegador. Sair, limpar dados do navegador, navegar em modo privado ou revogar a sessão pode exigir novo login. Não configurar prazo absoluto/inatividade no projeto se a intenção é manter o acesso contínuo.
- Se a consulta da tabela falhar, o catálogo informa a falha e usa Mais 5 até reconectar. A tabela não é autorizada por metadados editáveis ou por localStorage.

## Segurança e verificação

`catalog_customers` permite ao cliente somente ler a própria linha. Não há INSERT/UPDATE pelo navegador; o gatilho de Auth cria o perfil em Mais 5 e ignora tabela/CL enviados nos metadados. A tabela `catalog_customer_changes` registra alterações de preço/CL e o operador do CRM. Alterar duas vezes a mesma versão gera conflito no CRM em vez de sobrescrever silenciosamente.

Execute `npm test` com Node 24+ e `npm run build`. Em um banco de teste com a migração aplicada, execute `supabase/tests/catalog_customers.sql`; as inserções de teste são revertidas ao final. O teste SQL cobre isolamento entre contas, escrita proibida, tabela padrão, auditoria e confirmação de identidade.

Validação desta entrega: build de produção, testes de preço, teste SQL em PostgreSQL embarcado (PGlite) e navegação automatizada com APIs simuladas. A checagem de tipos é executada com `npx tsc --noEmit -p tsconfig.app.json`. Envio real de e-mail/SMS, políticas de sessão do projeto e integração em produção precisam ser verificados após a ativação; a sessão conectada não tem acesso ao projeto Supabase do catálogo.
