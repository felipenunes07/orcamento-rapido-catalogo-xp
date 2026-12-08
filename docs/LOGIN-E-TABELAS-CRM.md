# Cadastro opcional e tabelas do CRM

O catálogo continua público. O botão **Entrar / cadastrar** aceita e-mail ou telefone brasileiro com DDD e senha. O cadastro pede nome e contato; loja, cidade, UF e endereço são opcionais. A conta fica disponível após o cadastro, sem envio de código. A equipe XP confere o contato por um canal conhecido antes de vincular o CL ou liberar a primeira tabela diferenciada.

Apenas contas criadas pelo catálogo entram neste painel. Novas contas começam no **Mais 5**. A equipe pode fixar uma tabela ou usar a fidelidade configurada no CRM. A aba **Pedidos recentes** só exibe compras da loja após a conferência e o vínculo da conta.

## Ativação

1. Aplicar as migrações de cadastro e senha no projeto **gxvxgpwdgkeskttasrfz**, do catálogo.
2. Publicar a função `catalog-password` nesse projeto. Ela usa as chaves de servidor do ambiente das Edge Functions e valida o token de cliente ao devolver o próprio perfil. A origem web permitida é a URL de produção do catálogo.
3. Publicar o CRM. O backend reutiliza a conexão existente quando está no mesmo projeto. Para outro projeto CRM, configurar `CATALOG_SUPABASE_URL` e `CATALOG_SUPABASE_SERVICE_ROLE_KEY` exclusivamente no servidor.
4. O build na Vercel habilita o botão de conta. A variável `VITE_CATALOG_ACCOUNTS_ENABLED=false` no ambiente da Vercel permite pausar a interface no próximo deploy.

## Preços e sessão

- A disponibilidade segue a regra original do campo Ativo: S e Últimas Unidades aparecem, N fica oculto e se mantém a compatibilidade com o campo vazio. DOC de carga continua com quantidade em múltiplos de cinco. O resumo reconsulta o catálogo e impede o envio de um item que tenha sido desativado depois de entrar no carrinho.
- Mais 5 conserva o preço normal. Mais 1..4 usa o cabeçalho numérico correspondente da planilha. Não é um desconto percentual nem uma subtração fixa.
- Coluna vazia, inválida, zerada ou ausente conserva o preço normal do item. Isso inclui baterias sem tabela diferenciada. Peças com promoção usam exatamente o valor promocional do catálogo, inclusive quando alguma tabela ou código antigo resultar em valor inferior. O resumo bloqueia itens removidos ou desativados na planilha antes de salvar. A economia no carrinho e no resumo compara os mesmos itens e quantidades com a tabela Mais 5, considerando as promoções nos dois totais.
- Para contas logadas, a tabela do banco tem prioridade sobre qualquer código antigo. Visitantes mantêm o uso anterior dos códigos; sem código, o padrão é Mais 5.
- O catálogo consulta a configuração a cada 30 segundos e ao voltar à janela. A atualização alcança todos os itens do carrinho, inclusive os ocultos pelos filtros. O resumo consulta os produtos novamente antes de salvar. Produtos são reencontrados pelo SKU, pois o número da linha da planilha pode mudar.
- A sessão é persistida e renovada pelo Supabase no mesmo navegador. Sair, limpar dados do navegador, navegar em modo privado ou revogar a sessão pode exigir novo login. Não configurar prazo absoluto/inatividade no projeto se a intenção é manter o acesso contínuo.
- A API do CRM calcula a tabela efetiva e o catálogo a reconfirma antes de compartilhar um orçamento. Se o CRM ficar indisponível, o perfil do Supabase ainda pode mostrar a tabela manual ou +5. A confirmação do envio exige uma leitura atual do CRM.

## Segurança e verificação

`catalog_customers` fica disponível ao servidor. A função devolve o perfil associado ao token validado. As contas do catálogo recebem o papel de Auth `catalog_customer`, sem associação a um papel do banco ou permissões de equipe. O e-mail interno do Auth fica separado do contato informado. O gatilho cria o perfil em Mais 5 quando recebe metadados do servidor e ignora eventuais valores de tabela ou CL enviados pelo cliente. A tabela `catalog_customer_changes` registra alterações de preço/CL e o operador do CRM. Alterar duas vezes a mesma versão gera conflito no CRM.

Execute `npm test` com Node 24+ e `npm run build`. Em um banco de teste com a migração aplicada, execute `supabase/tests/catalog_customers.sql`; as inserções de teste são revertidas ao final. O teste SQL cobre isolamento entre contas, escrita proibida, tabela padrão, auditoria e confirmação de identidade.

A recuperação sem código é tratada pela equipe XP. Antes de alterar a senha no Auth, confirme a identidade e use o identificador do cadastro correspondente.
