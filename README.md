# ProCont

PWA (iPhone e Android) usado pela equipe para acompanhar o processo de pagamento da Prefeitura de Maracaçumé, da montagem da capa até a volta à Contabilidade depois do pagamento.

- **Lançamento:** o Compras fotografa as capas; as fotos são lidas no servidor pela API do Claude.
- **Fluxo em 9 etapas:** 1 Montagem (Compras) → 2 Encaminhado à Contabilidade → 3 Devolvido pela Contabilidade (o Compras registra e encaminha) → 4 Controle Interno → 7 Encaminhado p/ pagamento → 8 Controle após pagamento → 9 Contabilidade (final); com devolução opcional 5 ao Compras p/ correção e 6 volta ao Controle corrigido. Cada passo registra quem fez, quando e uma observação (obrigatória na devolução).
- **Setores:** todos veem tudo; só o setor responsável pela etapa (Compras ou Controle Interno) mexe no processo. O Controle registra os passos da Contabilidade e do Financeiro, que não usam o app. O administrador define os setores em Ajustes. As travas valem no banco, não só na tela.
- **Alertas:** processo parado na mesma etapa, ISS/IRRF retido em processo pago ainda não recolhido, conta Valor − ISS − IRRF ≠ Líquido, percentuais fora do padrão, dúvidas de leitura e duplicatas.
- **Pareceres:** o Controle Interno emite o parecer de cada processo (ou um avulso), com número em sequência por ano e PDF. Sem parecer favorável, o processo não segue para pagamento; diárias não pedem parecer.
- **Relatório:** marque os processos e gere o PDF agrupado por credor, com subtotais e total geral.
- **Edição simultânea:** cada pessoa grava só o que mudou; se duas mudarem o mesmo campo, o app pergunta.
- **Mover vários:** processos da mesma etapa andam juntos, cada um com a sua linha no histórico.
- **Onde está:** quantos processos, quanto em dinheiro e há quanto tempo espera o mais antigo em cada lugar.
- **Aparência:** tema escuro, claro ou igual ao do aparelho, em Ajustes.

## Divisões
O app tem quatro divisões, trocadas no alto da tela: **Compras** e **Controle Interno** (tudo o que está descrito acima: os processos são os mesmos, mas cada divisão abre na sua fila, só mexe no que está com ela, e as capas novas entram pelo Compras), **Contratos** (a CPL insere o contrato e confere a ficha, a Contabilidade anexa a nota de empenho; no banco, `contabilidade`) e **Tombamento** (bens da prefeitura: cadastro, plaquetas, transferências, depreciação, inventário, baixa, termos e relatórios). A lista fica em `DIVISOES`, no `app.js`.

## Estrutura
- `index.html`, `app.js`, `sw.js`, `manifest.webmanifest`: o app (publicado no GitHub Pages).
- `tombamento.html`, `tombamento.js`: a divisão Tombamento. Abre num quadro dentro do `index.html`, que entrega o login e o menu (funções `tomb…` do `app.js`). 
- `pareceres.js`: aba Pareceres do Controle Interno. `contabilidade.js`: divisão Contratos, com `ficha-timbre.png` e `ficha-carimbo.png` usadas no PDF da ficha. Os dois são carregados antes do `app.js`.
- A versão aparece em vários lugares e precisa ser a mesma em todos: `app.js`, `index.html`, `sw.js` e `tombamento.html`.
- `config.js`: endereço e chave pública do Supabase.
- `supabase/schema.sql`: banco, regras de acesso, histórico de status, fotos.
- `supabase/contratos.sql` e `supabase/pareceres.sql`: tabelas e regras dos dois módulos. Rode depois do `schema.sql`.
- `supabase/functions/diario/`: busca o extrato do contrato no Diário Oficial do município.
- `supabase/limpeza.sql`: opcional, apaga uma tabela sem uso.
- `supabase/functions/ler-capa/`: função que lê a foto com o Claude (a chave da API fica só no servidor).

Para configurar o servidor, veja [CONFIGURAR.md](CONFIGURAR.md).

## Instalar no iPhone
Abra o endereço no Safari → Compartilhar → "Adicionar à Tela de Início".
