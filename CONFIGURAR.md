# Configurar o servidor (Supabase)

Faça uma vez. Os nomes dos menus podem variar um pouco no painel do Supabase.

## 1. Criar o projeto
1. Entre em https://supabase.com e crie uma conta.
2. **New project** → escolha um nome (ex.: `capas-pagamento`), uma senha para o banco (guarde-a) e a região **South America (São Paulo)**.

## 2. Fechar o cadastro público
**Authentication → Sign In / Providers → Email**: desligue **Allow new users to sign up**. Assim só entra quem você cadastrar.

## 3. Criar o banco
**SQL Editor → New query** → cole todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
Deve aparecer "Success". Pode rodar de novo sem perder dados.

## 4. Publicar a função que lê as capas
1. **Edge Functions → Deploy a new function → Via Editor**.
2. Nome: `ler-capa` (exatamente assim).
3. Apague o exemplo, cole todo o conteúdo de [`supabase/functions/ler-capa/index.ts`](supabase/functions/ler-capa/index.ts) → **Deploy**.
4. Em **Details/Settings** da função, **desligue "Verify JWT"** (ou "Enforce JWT verification"). A própria função confere o login de quem chama; a verificação antiga do Supabase não aceita as chaves novas e faria a leitura falhar.

## 5. Cadastrar a chave do Claude
**Edge Functions → Secrets → Add new secret**:
- Name: `ANTHROPIC_API_KEY`
- Value: sua chave (console.anthropic.com → API Keys)

Dica: no console da Anthropic, defina um limite de gasto mensal.

## 6. Ligar o app ao projeto
**Project Settings → API** (ou **Data API**): copie
- **Project URL** (ex.: `https://abcd1234.supabase.co`)
- a chave **anon public**

e coloque em [`config.js`](config.js). Nos projetos novos, use a **publishable key** (`sb_publishable_...`) no lugar da *anon*.
A chave *anon*/*publishable* é pública por natureza; **nunca** coloque a *service_role* nem a *secret key* (`sb_secret_...`) no app nem a envie a ninguém: a função do servidor já recebe a dela automaticamente.

## 7. Cadastrar a equipe
**Authentication → Users → Add user → Create new user**: e-mail e senha de cada pessoa, com **Auto Confirm User** marcado.
Para trocar a senha de alguém, faça pelo mesmo menu.

## 8. Definir os setores
A conta mais antiga do projeto (quem criou o Supabase) vira **administrador** automaticamente.
A pessoa entra, informa o nome e fica na tela **Aguardando liberação**. No app do dono, ela aparece no alto de **Ajustes** (com um número no menu): toque em **Liberar acesso** e escolha o que ela abre: **Processos de pagamento** (na divisão **Compras** ou **Controle Interno**), Contratos (como **CPL**, **Contabilidade** ou só consulta) e Tombamento (com as secretarias). O app dela abre sozinho.
Com "As duas, só consulta", a pessoa abre Compras e Controle Interno sem poder mexer. No banco, as duas divisões são `'pagamento'` em `perfis.divisoes` mais o `perfis.setor`.

Pronto: cada pessoa abre o app, entra com e-mail e senha e, em **Ajustes**, coloca o próprio nome.

## 9. Notificações no celular (opcional)
Avisos que chegam com o app fechado:
- **Processo chegou ao meu setor**: quando outra pessoa manda um processo para o seu setor ou o devolve.
- **Mensalidades atrasadas**: de segunda a sexta, às 8h. Só para o Compras e o administrador.
- **Certidões vencendo**: de segunda a sexta, às 8h, 7 dias antes de vencer e no dia. Para quem tem setor e o administrador.

Para ativar:
1. **Banco:** rode o `schema.sql` de novo, como em [Atualizações do banco](#atualizações-do-banco).
2. **Chaves:** na pasta do app, rode no seu terminal:
   ```powershell
   node supabase/chaves-notificacao.mjs
   ```
   - A chave pública é gravada sozinha no `config.js`.
   - A privada aparece **uma única vez**. Não a coloque no repositório, no app nem no chat.
3. **Segredos:** em **Edge Functions → Secrets → Add new secret**, crie `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` com os dois valores mostrados.
4. **Função:** em **Edge Functions → Deploy a new function → Via Editor**:
   - Nome: `notify`.
   - Cole todo o conteúdo de [`supabase/functions/notify/index.ts`](supabase/functions/notify/index.ts) e clique em **Deploy**.
   - **Desligue "Verify JWT"**, porque quem chama a função é o agendamento do banco. Ela é segura assim: só envia o que já está na fila.
5. **Conferência:** abra `https://SEU-PROJETO.supabase.co/functions/v1/notify` no navegador. A resposta esperada é `{"notificacoes":0,...}`.
   - Um erro sobre VAPID quer dizer que falta um segredo.
   - Um erro que cita `403` ou `notificacoes` quer dizer que o `schema.sql` não foi rodado.
6. **Agendamento:** no **SQL Editor**, rode [`supabase/notificacoes.sql`](supabase/notificacoes.sql).
   - Para conferir: `select jobname, schedule, active from cron.job;`
7. **App:** publique o app com o `config.js` novo.
8. **Em cada aparelho:** abra o app, vá em **Ajustes → Notificações neste aparelho → Ativar notificações** e toque em **Enviar teste**.
   - No iPhone, só funciona com o app instalado na Tela de Início (iOS 16.4 ou mais recente). Pelo Safari, não.

Trocar as chaves desliga as notificações de todos os aparelhos. Depois disso, cada pessoa precisa ativar de novo.

## 10. Calendário de certidões
A aba **Certidões** usa a tabela `certidoes` e o bucket privado `certidoes`, criados pelo `supabase/schema.sql`
(rode o arquivo de novo no SQL Editor se o banco for de antes desta aba). Não há chave nem função para configurar:
o app lê os PDFs no próprio aparelho, sem enviá-los para leitura. PDFs digitalizados (sem texto) são preenchidos à mão.

**Importar de uma pasta do computador.** No Chrome ou no Edge, clique em **Ligar pasta** e escolha a pasta com os PDFs (só leitura).
Com o app aberto, ele confere a pasta ao abrir, ao voltar para a janela e a cada 5 minutos. Nos outros navegadores o botão é **Importar pasta**
e a pasta é escolhida a cada vez. O nome do arquivo é usado neste padrão: `Empresa - CND estadual - val 25-12-2026.pdf`
(tipos: CND/CNDA estadual ou municipal, CND federal, CNDT trabalhista, CRF FGTS; outros entram como "outra").
Arquivos com o mesmo nome da certidão terminados em `- validação` (ou `- histórico do empregador`, no FGTS) são anexados a ela como validação. Consultas do Simples e SICAF são ignorados. De cada empresa e tipo, a de validade mais longe é a atual; as outras vão para o histórico (**Ver anteriores**, no detalhe da empresa).
A empresa é achada pelo nome e CNPJ que estão nos documentos; fornecedor novo (com nome e CNPJ no documento e nenhum parecido na lista) é cadastrado sozinho por quem é do Compras ou administrador. PDFs sem texto usam o nome da pasta, se só um credor começa com ele. Na dúvida, o app pergunta.
A ligação com a pasta, as empresas confirmadas e a lista do que já foi importado ficam guardadas só naquele computador.

## 11. Divisão Tombamento
Usa as tabelas `tomb_…`, criadas pelo `supabase/schema.sql`. Para começar:
1. Em **Tombamento → Configuração**, preencha o órgão e cadastre as secretarias.
2. Em **Ajustes → Equipe → Mudar acesso**, marque **Tombamento** para cada pessoa.
3. Na mesma janela, escolha o perfil e as secretarias (também dá em **Tombamento → Configuração → Usuários**). Só o dono do app faz isso. O usuário comum cadastra e corrige os próprios lançamentos até a conferência; o administrador do patrimônio faz o resto.
4. Ajuste a vida útil e o residual **antes** de importar a planilha: a mudança não altera bens já cadastrados.

O número da plaqueta é dado pelo banco e nunca se repete. Bem não é excluído: erro de registro vira baixa.

## 12. Pareceres (Controle Interno)
Rode [`supabase/pareceres.sql`](supabase/pareceres.sql) no SQL Editor, depois do `schema.sql` e do `contratos.sql`. **A partir daí, enviar para pagamento exige parecer favorável ou favorável com ressalvas, inclusive nos processos que já estão no Controle.**

O parecer precisa sair "favorável com ressalvas" (ou contrário) quando algum item da verificação recebe "Não", quando o credor tem certidão vencida ou quando os pagamentos do mesmo empenho passam do valor empenhado. O motivo é escrito no documento. A comparação é com o empenho, mesmo que o contrato do processo seja outro. O valor do empenho vem da nota anexada em Contratos; se ela não estiver lá, é digitado no parecer.

Antes do primeiro parecer:
1. Em **Controle Interno → Pareceres → Assinantes e numeração**, cadastre quem assina (nome, cargo e portaria).
2. Na mesma janela, informe o último número usado no ano. Sem isso, a contagem começa em 001.
3. Os textos "favorável com ressalvas" e "contrária" foram aprovados em 24/12/2026. Revise os dados da Prefeitura, na tabela `par_config`.

Para desligar a exigência: `update public.par_config set d = '{"exige": false}' where chave = 'regras';`

## 13. Divisão Contratos
1. Rode [`supabase/contratos.sql`](supabase/contratos.sql) no SQL Editor, depois do `schema.sql`. Ele cria as tabelas `cont_…`, o campo `cont_papel` em `perfis` e o bucket privado `contabilidade`. Compras e Controle só leem as fichas já encaminhadas, os empenhos e os PDFs delas, para preencher o processo e o parecer; não alteram nada e não veem fichas em elaboração nem o histórico.
2. Publique a função `diario` (**Edge Functions**, código em `supabase/functions/diario/index.ts`), com **Verify JWT desligado**: ela mesma confere o login. Não precisa de chave. Sem ela, só a busca no Diário Oficial deixa de funcionar.
3. Em **Ajustes → Equipe → Mudar acesso**, marque **Contratos** e escolha o que a pessoa faz.

O PDF do contrato é lido no próprio aparelho. A busca nos portais públicos (PNCP e SINC-CONTRATA) sai direto do navegador, sem senha.

## Atualizações do banco
Quando uma versão nova do app trouxer mudanças em `supabase/schema.sql`, cole o arquivo inteiro de novo no
**SQL Editor** e clique em **Run** *antes* de publicar o app. Ele só acrescenta o que falta e converte os dados.

Mudanças que exigem rodar o `schema.sql` de novo:
- **17/12/2026 (capas-v27):** campo `solicitada` em `mensais_meses` (a fatura foi pedida à empresa). A função `mensais_atrasadas` deixa de contar as solicitadas como atrasadas.
- **18/12/2026 (capas-v28):** o dia limite das mensalidades (`mensais.dia`) passa a ser opcional. Sem dia, a mensalidade nunca fica atrasada; `mensais_atrasadas` ignora essas.
- **21/12/2026 (capas-v31):** campo `forma_envio` em `processos` (`fisico` ou `foto`), gravado por `mover_processo` ao encaminhar para pagamento e apagado por `desfazer_movimento`; os processos antigos são preenchidos pelo histórico. Usado na opção "7.1. Foto enviada" do filtro "Por etapa".
- **22/12/2026 (capas-v33):** `renomear_credor` também corrige o nome nas certidões (`certidoes`).
- **22/12/2026 (capas-v38):** campo `validacao` em `certidoes` (PDF da validação, no bucket `certidoes`).
- **22/12/2026 (capas-v41):** `perfis` ganha `dono` (uma só conta) e `divisoes`. Só o dono muda setor, administrador e divisões; conta nova nasce sem acesso; só lê os dados de Pagamento quem tem essa divisão. Para passar a posse, no SQL Editor: tirar `dono` de uma conta e marcar na outra.
- **23/12/2026 (capas-v41):** divisão Tombamento: tabelas `tomb_config`, `tomb_unidades`, `tomb_bens`, `tomb_invs` e `tomb_marcas`; campos `tomb_adm` e `tomb_uns` em `perfis` (só o dono muda).
- **23/12/2026 (capas-v42):**
  - `mover_processo` exige credor e valor para sair das etapas 1 e 5.
  - Aviso novo `certidao` (função `certidoes_vencendo`, enviada por `fila_resumo_diario`). O agendamento é o mesmo: não precisa rodar `notificacoes.sql` de novo.
  - O aviso de processo passa a levar o endereço dele (`./?processo=<id>`).
  - Funções internas deixam de poder ser chamadas por quem não está logado.
  - A tabela `nao_mensais` sai do `schema.sql`. No banco ela continua, sem uso; para apagar, rode `supabase/limpeza.sql` (não tem volta).
  - Republicar a função `notify` (opcional): com vários processos num aviso só, tocar abre a lista "Com meu setor".
- **23/12/2026 (capas-v46):** rode, nesta ordem, `schema.sql`, `contratos.sql` e `pareceres.sql`, **antes** de publicar o app: sem as tabelas novas, a atualização ao vivo pode parar para todos. Faça um backup antes. Depois publique as funções `diario`, `notify` e `ler-capa` e inclua no backup diário as tabelas `tomb_…` (com `tomb_inv_bens`), `pareceres`, `par_…`, `cont_…` e o bucket `contabilidade`.
  - O `schema.sql` pode ser rodado de novo sozinho, sem tirar permissões.
  - Ao rodar, credores repetidos só pela grafia "S.A." ou "S/A" são juntados em um cadastro.
  - Parecer emitido antes de uma correção não vale mais: cancele e emita outro.
  - Do pagamento em diante, credor, empenho, referente e valores ficam travados.
