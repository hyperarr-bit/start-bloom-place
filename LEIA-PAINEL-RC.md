# Painel /vendas: Apple e Play pelo RevenueCat (01/12/2026)

Ramo `painel-lojas-rc`, feito a partir do `origin/main` 8c2d0df0. O `vendas-painel` do `origin/main` é igual ao que está no ar (`wt-black-30-11`). **Nada foi publicado:** sem push, sem deploy e sem SQL aplicado.

## O desenho escolhido: o diário que já existe

Não foi preciso criar tabela nem webhook novo. O `revenuecat-webhook` que está no ar já grava **cada evento** do RevenueCat em `public.revenuecat_events`. Cada linha traz `transaction_id`, `price_in_purchased_currency` (R$ pagos, bruto), `purchased_at`, `environment`, `store`, `type` e `motivo`. Esse diário está completo desde ~10/11: de 10/11 a 01/12, todas as cobranças do RevenueCat estão nele. Ficam faltando 28/10 a 09/11, que a reposição (SQL abaixo) completa.

Por que não as outras opções:
- **(a) gráfico `/charts/revenue`:** aceita `currency=BRL`, mas converte o total em dólar por um câmbio único (5,50). Também ignora o `timezone`, corta o dia em UTC e desconta o reembolso no dia em que ele acontece, inclusive o de compras de outubro. Não chega aos R$ 20.168.
- **(b) tabela nova + webhook + conferência diária:** a tabela e o webhook já existem (`revenuecat_events`). Bastou ler o diário e repor uma vez o que faltava.

**Peças novas:** 1 módulo puro (`_shared/lojas-caixa.ts`), a troca da fonte no `vendas-painel` e um SQL de dados que roda uma vez só. Não tem migração de esquema, cron nem secret obrigatório.

## A régua (`supabase/functions/_shared/lojas-caixa.ts`)

- **Cobrança:** eventos `INITIAL_PURCHASE`, `RENEWAL`, `NON_RENEWING_PURCHASE` e `PRODUCT_CHANGE` com valor > 0. Conta **1 vez por `transaction_id`**. Se o mesmo id vier do webhook e da reposição, vale o do webhook.
- **Valor:** `price_in_purchased_currency`, o bruto em R$ que a pessoa pagou. O preço de tabela nunca entra.
- **Dia:** `purchased_at` em BRT, ou seja, o dia em que a loja cobrou, e não o dia em que o aviso chegou.
- **Reembolso: ZERA a transação no dia dela.** Vem como `CANCELLATION` com motivo `CUSTOMER_SUPPORT` e valor negativo. Um reembolso parcial desconta só a parte reembolsada; um `REFUND_REVERSED` devolve o valor. É o mesmo que o RevenueCat faz na transação, por isso o mês bate com a conta tx a tx. **Efeito colateral:** um dia já fechado pode cair depois, quando chega um reembolso. Reembolso de compra anterior à janela do painel não mexe em nada.
- **Fica de fora:** sandbox, loja que não é App Store nem Play, conta interna (admin em `user_roles` ou e-mail de teste, a mesma regex do painel) e teste grátis.
- **Não mudou:** o resto do painel. Líquido Apple 80,30/57,34/20,42 (ou ×0,82 no resto), Play ×0,85, imposto de 15,5%, Meta +12,15%, Pix, Hotmart, Stripe e anúncio continuam iguais. As abas "Vendas de hoje" e "Dias" passam a usar `vendasDoDia(..., itensLoja)`.
- **Se o diário falhar** numa chamada, o painel usa a conta antiga naquela vez e responde `fonteLojas: "marcadores"`. A resposta normal traz `fonteLojas: "revenuecat"`.

## Prova: novembro inteiro

Rodei `node scripts/painel-rc/conferir.mjs`, só leitura. Ele usa a mesma função do painel sobre o diário lido como admin, somado às linhas de reposição tiradas da API do RC, e compara com o painel antigo (auditoria `apple-03`) e com o RC tx a tx (`apple-05`, lido às 18:57 de 01/12).

| dia | Apple antigo | Apple NOVO | Apple RC tx a tx | Play antigo | Play NOVO | Play RC tx a tx |
|---|---|---|---|---|---|---|
| 01/11 | 13 · 952,70 | 14 · 1.040,60 | 14 · 1.040,60 | 4 · 172,60 | 4 · 172,60 | 4 · 172,60 |
| 02/11 | 18 · 1.022,20 | 18 · 1.027,20 | 18 · 1.027,20 | 11 · 638,90 | 12 · 663,80 | 12 · 663,80 |
| 03/11 | 14 · 1.000,60 | 12 · 955,80 | 12 · 955,80 | 9 · 297,10 | 8 · 272,20 | 8 · 272,20 |
| 04/11 | 24 · 1.372,60 | 19 · 1.185,10 | 19 · 1.185,10 | 9 · 735,10 | 8 · 637,20 | 8 · 637,20 |
| 05/11 | 25 · 1.757,50 | 26 · 1.906,43 | 26 · 1.906,43 | 7 · 466,30 | 6 · 368,40 | 6 · 368,40 |
| 06/11 | 22 · 1.659,80 | 18 · 1.369,20 | 18 · 1.369,20 | 7 · 393,30 | 8 · 418,20 | 8 · 418,20 |
| 07/11 | 18 · 1.223,20 | 21 · 1.360,90 | 21 · 1.360,90 | 4 · 318,60 | 4 · 318,60 | 4 · 318,60 |
| 08/11 | 12 · 877,80 | 13 · 1.053,70 | 13 · 1.053,70 | 12 · 809,80 | 14 · 786,60 | 14 · 786,60 |
| 09/11 | 15 · 1.047,50 | 8 · 682,20 | 8 · 682,20 | 6 · 149,40 | 3 · 74,70 | 3 · 74,70 |
| 10/11 | 12 · 698,80 | 13 · 650,70 | 13 · 650,70 | 4 · 172,60 | 2 · 122,80 | 2 · 122,80 |
| 11/11 | 10 · 727,00 | 12 · 859,08 | 12 · 859,08 | 3 · 147,70 | 2 · 122,80 | 2 · 122,80 |
| 12/11 | 8 · 418,20 | 7 · 466,30 | 7 · 466,30 | 3 · 147,70 | 4 · 172,60 | 4 · 172,60 |
| 13/11 | 11 · 897,90 | 8 · 604,20 | 8 · 604,20 | 0 · 0,00 | 2 · 49,80 | 2 · 49,80 |
| 14/11 | 10 · 679,00 | 8 · 511,20 | 8 · 511,20 | 6 · 441,40 | 7 · 466,30 | 7 · 466,30 |
| 15/11 | 10 · 596,00 | 10 · 596,00 | 10 · 596,00 | 4 · 255,60 | 4 · 245,60 | 4 · 245,60 |
| 16/11 | 16 · 1.122,40 | 12 · 881,80 | 12 · 881,80 | 7 · 622,30 | 7 · 622,30 | 7 · 622,30 |
| 17/11 | 6 · 531,40 | 5 · 287,50 | 5 · 287,50 | 3 · 293,70 | 3 · 293,70 | 3 · 293,70 |
| 18/11 | 18 · 1.497,20 | 7 · 375,30 | 7 · 375,30 | 0 · 0,00 | 0 · 0,00 | 0 · 0,00 |
| 19/11 | 9 · 570,10 | 11 · 619,90 | 11 · 619,90 | 3 · 293,70 | 4 · 318,60 | 4 · 318,60 |
| 20/11 | 11 · 602,90 | 8 · 337,20 | 8 · 337,20 | 2 · 132,80 | 3 · 157,70 | 3 · 157,70 |
| 21/11 | 11 · 529,90 | 10 · 505,00 | 9 · 480,10 | 2 · 132,80 | 2 · 132,80 | 2 · 132,80 |
| 22/11 | 7 · 382,30 | 6 · 357,40 | 6 · 357,40 | 4 · 328,60 | 4 · 328,60 | 4 · 328,60 |
| 23/11 | 7 · 420,30 | 3 · 202,70 | 3 · 202,70 | 2 · 69,80 | 4 · 119,60 | 4 · 119,60 |
| 24/11 | 6 · 402,40 | 3 · 209,70 | 3 · 209,70 | 2 · 62,80 | 4 · 109,60 | 4 · 109,60 |
| 25/11 | 5 · 315,50 | 2 · 167,80 | 2 · 167,80 | 0 · 0,00 | 0 · 0,00 | 0 · 0,00 |
| 26/11 | 4 · 272,60 | 4 · 272,60 | 4 · 272,60 | 1 · 34,90 | 1 · 34,90 | 1 · 34,90 |
| 27/11 | 7 · 566,30 | 7 · 415,30 | 7 · 415,30 | 0 · 0,00 | 0 · 0,00 | 0 · 0,00 |
| 28/11 | 7 · 531,30 | 6 · 433,40 | 6 · 433,40 | 4 · 328,60 | 4 · 328,60 | 4 · 328,60 |
| 29/11 | 7 · 297,30 | 5 · 252,50 | 5 · 252,50 | 1 · 97,90 | 2 · 122,80 | 2 · 122,80 |
| 30/11 | 6 · 531,40 | 9 · 606,10 | 9 · 606,10 | 1 · 97,90 | 2 · 122,80 | 2 · 122,80 |
| **NOV** | **349 · 23.504,10** | **305 · 20.192,81** | **304 · 20.167,91** | **121 · 7.641,90** | **128 · 7.584,20** | **128 · 7.584,20** |
| 01/12 (parcial, até 18:57) | — | 7 · 430,30 | 7 · 430,30 | — | 0 | 0 |

- **A única diferença em 30 dias × 2 lojas:** 21/11, Apple, +R$ 24,90. É uma renovação mensal real (produção) de cliente **anônimo**, sem conta no CORE (`$RCAnonymousID`) e, portanto, sem linha em `subscriptions`. A auditoria montou a lista a partir das linhas de `subscriptions` e não viu essa cobrança. O diário viu, e ela é dinheiro de verdade.
- **Dias com reembolso** (o novo bate com o RC):
  - 14/11: 3 reembolsos (69,90 + 97,90 + 97,90). O antigo mostrava 10 · 679,00; o novo mostra 8 · 511,20.
  - 20/11: 2 reembolsos.
  - 11/11: reembolso **parcial** de 96,72 sobre 97,90. Sobra R$ 1,18, igual ao RC.
  - Total: 13 transações de nov com reembolso descontado (lista em `conferir.mjs`, seção 7).
- **Só o diário, sem a reposição, de 10 a 30/11:** Apple R$ 9.708,40 e Play R$ 3.871,90, iguais ao RC. A reposição só é necessária para 28/10–09/11 e para 1 reembolso parcial que o webhook não gravou.

## Testes automatizados

`src/test/lojas-caixa.test.ts` tem 12 testes:
- dedupe por transação, valor pago e dia BRT;
- sandbox, conta interna e teste grátis ficando de fora;
- reembolso total e parcial, cancelamento comum e reembolso fora da janela;
- Play e renovação;
- reposição idempotente;
- `vendasDoDia` sem a dupla contagem marcador + aviso;
- o **handler de verdade** com banco em memória, no padrão e no rollback `PAINEL_LOJAS_FONTE=marcadores`.

Rodar: `npx vitest run src/test/lojas-caixa.test.ts src/test/vendas-painel.test.ts src/test/vendas-painel-dias.test.ts`. Resultado: 31 de 31 passaram, e o `aviso-venda.test.ts` também passa. O `tsc -p tsconfig.app.json` não deu erro nesses arquivos.

## Deploy, nesta ordem

1. **Reposição do diário (dados, roda uma vez só):** `scripts/painel-rc/reposicao-lojas.sql` tem 266 linhas: 265 cobranças de 25/10 a 09/11 e 1 reembolso parcial. Todas com `origem='backfill'` e id `api:…`, sem conta de usuário e com `ON CONFLICT DO NOTHING`. Precisa do service role, porque o admin não escreve. Cole o arquivo no **SQL Editor do Supabase** ou rode `psql "$DB_URL" -f scripts/painel-rc/reposicao-lojas.sql`. Neste Mac não tem `supabase` no PATH: use o CLI que a sessão de deploy já usa. **Não** é migração: não vai para `supabase/migrations` nem para `db push`. A tabela viva só aceita `origem` igual a `webhook` ou `backfill`, por isso o SQL usa `backfill`.
   Se publicar a função antes deste passo, os dias 28/10–09/11 aparecem **baixos**, só com o que o webhook gravou.
2. **Função:**
   ```
   cd /Users/joao/core/wt-painel-rc && supabase functions deploy vendas-painel
   ```
   Ela usa as mesmas secrets de antes (`SUPABASE_*`, `META_ADS_TOKEN`, `REVENUECAT_SECRET_KEY`). Não tem secret nova obrigatória. A opcional `PAINEL_LOJAS_FONTE` vale `rc` por padrão.
3. **Conferir:** abra /vendas → Dias. Nov/Apple deve somar cerca de 305 · R$ 20.193 e Play 128 · R$ 7.584. A resposta da função deve trazer `fonteLojas: "revenuecat"`.

Para gerar o SQL de novo com uma leitura mais nova da API: rode `/Users/joao/core/escala-50k-01-12/scripts/apple-05-rc-transacoes.mjs` e depois `node scripts/painel-rc/conferir.mjs <json> <hora ISO do início da leitura>`.

## Como voltar atrás

- **Na hora, sem deploy:** `supabase secrets set PAINEL_LOJAS_FONTE=marcadores` volta à conta antiga (marcador + aviso).
- **Código:** publique o `vendas-painel` do `origin/main` (8c2d0df0) de novo.
- **Dados:** `DELETE FROM public.revenuecat_events WHERE origem = 'backfill' AND id LIKE 'api:%';`. A reposição não muda nada fora do painel: nenhuma outra função lê cobrança desse diário.

## O que fica de fora

- O push "💰 Venda" (`avisar-venda` / `venda_avisada`) continua com a regra antiga. Este conserto vale só para o painel.
- Vitalício (compra única) que entrar pela reposição usa o preço da linha em `subscriptions`, porque a API só dá dólar para compra única. Pelo webhook vem o R$ real.
- Reembolso de novembro que só chegar em dezembro vai derrubar o dia de novembro dele quando chegar. É o comportamento escolhido.
