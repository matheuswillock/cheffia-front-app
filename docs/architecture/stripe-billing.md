# Stripe Billing & Connect — Arquitetura e Operação

Este documento descreve como o Cheffia utiliza a Stripe como gateway de pagamento, como a integração está organizada no código e como operar o fluxo em ambiente local (Sandbox/Test) e produção (Live).

---

## 1. Escopo da integração

O Cheffia utiliza a Stripe em três frentes:

1. **Stripe Billing (MVP ativo):** assinatura dos planos (`basic`, `pro`, `complete`) nos ciclos `monthly`, `quarterly`, `semiannual` e `annual`, com suporte a:
   - **Cartão recorrente** (`mode: "subscription"`), incluindo upgrade/downgrade com `proration_behavior: "create_prorations"`.
   - **PIX de ciclo único** (`mode: "payment"`, `payment_method_types: ["pix"]`).
   - **Customer Portal** para gestão de faturas e meio de pagamento.
   - **Cancelamento e reativação** de assinatura.
2. **Stripe Connect (onboarding do restaurante):** criação de conta conectada (`accounts.create`) e link de onboarding (`accountLinks.create`), protegido por autenticação MFA (`requireMfaAal2`).
3. **Checkout do consumidor (pós-MVP):** página [`src/app/order/checkout/page.tsx`](../../src/app/order/checkout/page.tsx) com `@stripe/react-stripe-js` (`Elements`), desabilitada por padrão no MVP via `NEXT_PUBLIC_ENABLE_CONSUMER_CHECKOUT`.

---

## 2. Arquitetura em camadas

| Camada | Arquivos | Responsabilidade |
|---|---|---|
| **Rotas API (App Router)** | `src/app/api/internal/stripe/*/route.ts` | Validação de sessão/MFA, membership no restaurante e retorno HTTP com `X-Request-Id`. |
| **Regras de negócio** | `src/business/billing/*.ts` | Orquestração de checkout, portal, cancelamento, reativação, Connect, exclusão de conta e leitura do plano. |
| **Repositórios** | `src/server/billing/*.ts` | Integração com Prisma e chamadas à API da Stripe. |
| **Infraestrutura Stripe** | `src/utils/stripe.ts`, `src/server/infra/stripe/client.ts`, `src/server/infra/stripe/prices.ts` | Inicialização lazy do client (`getStripeClient`, `stripePromise`) e resolução dinâmica de preços. |

### Rotas internas disponíveis

| Rota | Método | Autorização | Descrição |
|---|---|---|---|
| `/api/internal/stripe/checkout` | `POST` | `owner` ou `manager` | Cria sessão de Checkout (cartão ou PIX) ou atualiza assinatura existente (upgrade/downgrade). |
| `/api/internal/stripe/portal` | `POST` | `owner` ou `manager` | Gera URL do Stripe Billing Portal. |
| `/api/internal/stripe/cancel` | `POST` | `owner` ou `manager` | Cancela assinatura (ao fim do período ou imediatamente). |
| `/api/internal/stripe/reactivate` | `POST` | `owner` ou `manager` | Reativa assinatura marcada para cancelamento no fim do período. |
| `/api/internal/stripe/subscription-status` | `GET` | Membro ativo do restaurante | Retorna plano e status atual da assinatura do restaurante. |
| `/api/internal/stripe/connect` | `POST` | `owner` + **MFA AAL2** | Cria/recupera conta Stripe Connect e gera link de onboarding. |
| `/api/internal/stripe/delete-account` | `POST` | `owner` + **MFA AAL2** | Cancela assinatura/conta na exclusão do restaurante. |
| `/api/internal/stripe/webhook` | `POST` | Assinatura `stripe-signature` | Processa eventos da Stripe e sincroniza `subscriptions` + `subscription_events`. |

---

## 3. Resolução dinâmica de preços (`lookup_key`)

Para evitar depender de deploy ou alteração de variáveis de ambiente sempre que um preço mudar na Stripe, o Cheffia resolve os Prices dinamicamente via **`lookup_key`**:

- **Convenção de `lookup_key` na Stripe:** `<plan>_<billingCycle>`
  - `basic_monthly`, `basic_quarterly`, `basic_semiannual`, `basic_annual`
  - `pro_monthly`, `pro_quarterly`, `pro_semiannual`, `pro_annual`
  - `complete_monthly`, `complete_quarterly`, `complete_semiannual`, `complete_annual`
- **No Checkout (`getActivePriceForPlan` em `src/server/infra/stripe/prices.ts`):**
  1. Consulta `stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })`.
  2. Mantém o resultado em cache em memória com **TTL de 5 minutos**, retornando `priceId` e `unitAmount` (usado também no checkout PIX).
  3. Caso a Stripe não retorne um Price com aquela `lookup_key` (ou em caso de falha de rede), faz fallback para as variáveis `STRIPE_PRICE_*` / IDs padrão de Test mode e para a tabela `PLAN_CYCLE_CENTS` no PIX.
- **No Webhook (`resolvePriceFromStripe` em `src/server/infra/stripe/prices.ts`):**
  1. Lê `item.price.lookup_key` diretamente do payload do evento.
  2. Se ausente, verifica o mapa estático (`STRIPE_PRICE_*` / fallback).
  3. Se ainda desconhecido, consulta `stripe.prices.retrieve(price.id)` (com cache TTL de 5 minutos) e resolve pela `lookup_key` retornada.

> **Importante:** ao criar um novo Price na Stripe (Sandbox ou Live) para substituir um valor existente, transfira a `lookup_key` correspondente para o novo Price ativo. A aplicação passará a usá-lo automaticamente após a expiração do cache (até 5 minutos), sem necessidade de deploy.

---

## 4. Webhooks, idempotência e consistência

O endpoint [`/api/internal/stripe/webhook`](../../src/app/api/internal/stripe/webhook/route.ts) valida o corpo bruto com `stripe.webhooks.constructEvent(payload, signature, STRIPE_WEBHOOK_SECRET)` e trata os seguintes eventos **snapshot**:

- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`

Garantias implementadas:
- **Idempotência:** cada `event.id` processado é registrado na tabela `subscription_events` (`stripe_event_id` único). Eventos repetidos retornam `200 Event already processed`.
- **Proteção contra eventos fora de ordem:** `subscriptionRepository.upsertByStripeSubscriptionId` compara `currentPeriodStart` para evitar sobrescrever o estado com eventos atrasados.
- **Retry automático:** erros inesperados retornam `500` para que a Stripe reenvie o evento.

---

## 5. Variáveis de ambiente

| Variável | Obrigatória | Escopo | Descrição |
|---|---|---|---|
| `STRIPE_SECRET_KEY` | Sim | Server | Chave secreta (`sk_test_...` em Sandbox/Test, `sk_live_...` em produção). |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Sim | Client + Server | Chave pública (`pk_test_...` ou `pk_live_...`). Precisa do prefixo `NEXT_PUBLIC_`. |
| `STRIPE_WEBHOOK_SECRET` | Sim | Server | Segredo do endpoint de webhook (`whsec_...`). |
| `NEXT_PUBLIC_APP_URL` | Em dev/prod | Server | URL base usada nos redirects de `checkout`, `connect` e `portal` (fallback local: `http://localhost:3000`). |
| `STRIPE_PRODUCT_*` / `STRIPE_PRICE_*` | Não (fallback) | Server | Fallback opcional caso os Prices na Stripe ainda não tenham `lookup_key` configurada. |

---

## 6. Desenvolvimento local com Sandbox / Test mode

1. Certifique-se de que a Stripe CLI está instalada e autenticada (`stripe login`).
2. Configure `STRIPE_SECRET_KEY` (`sk_test_...`) e `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (`pk_test_...`) no `.env.local`.
3. Inicie o servidor com:
   ```bash
   bun run dev
   ```
   O script [`scripts/dev-local.mjs`](../../scripts/dev-local.mjs) sobe o `next dev` e inicia automaticamente em paralelo:
   ```bash
   stripe listen --events customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,invoice.payment_failed,checkout.session.completed,checkout.session.async_payment_succeeded --forward-to localhost:3000/api/internal/stripe/webhook
   ```
4. Na primeira execução (ou se o segredo mudar), copie o `whsec_...` exibido no log `[stripe]` para `STRIPE_WEBHOOK_SECRET` no `.env.local`.
5. Caso precise rodar o `next dev` sem o listener da Stripe, use:
   ```bash
   CHEFFIA_SKIP_STRIPE_LISTEN=1 bun run dev
   ```

---

## 7. Observabilidade e troubleshooting

- **Eventos de assinatura:** consultar `subscription_events` (`stripe_event_id`, `event_type`, `created_at`) e `subscriptions` no Postgres/Supabase.
- **Logs de API:** todas as rotas em `/api/internal/stripe/*` logam erros com prefixo `[stripe/<rota>]` e retornam `X-Request-Id` para correlação.
- **Preços desatualizados:** se um Price foi alterado na Stripe e ainda aparece o valor antigo, aguarde até 5 minutos (TTL do cache em memória) ou reinicie o processo/deployment.
