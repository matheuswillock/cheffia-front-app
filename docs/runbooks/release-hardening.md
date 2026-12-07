# Release Hardening, Rollback & Correlation Runbook (M8)

## 1. Observabilidade e Rastreio por `X-Request-Id` (`correlation_id`)

Todas as rotas da API (`ordering`, `billing`, `auth`, `reservations`, `team`, `catalog`, `tables`, `health`) recebem ou geram o header `X-Request-Id` e o devolvem na resposta.

- **Pedido / KDS:** consultar `order_state_transitions.request_id` e `audit_logs.request_id`.
- **Outbox / Realtime:** consultar `outbox_events` (`status`, `retry_count`, `last_error`, `lease_expires_at`).
- **Assinatura Stripe:** consultar `subscription_events` (`stripe_event_id`, `event_type`, `created_at`) e `subscriptions`. Detalhes da arquitetura e resolução dinâmica por `lookup_key` em [`docs/architecture/stripe-billing.md`](../architecture/stripe-billing.md).
- **Saúde:** `GET /api/health` retorna `latencyMs`, `dependencies.database` e métricas do Outbox (`pending`, `processing`, `failed`, `totalRetries`, `oldestPendingSeconds`).

## 2. Smoke de Release e Pós-Deploy

```bash
SMOKE_BASE_URL=https://cheffia.vercel.app bun scripts/smoke-release.mjs
```

> Nota: caso o WAF/Bot Protection da Vercel retorne `429` para clientes automatizados em previews protegidos, configurar Vercel Protection Bypass ou executar o smoke a partir de um runner autenticado.

## 3. Backup, Recuperação e Rollback Compatível

- **Migrations:** seguem padrão `expand/contract` em `supabase/migrations/`.
- **Rollback de aplicação:** reverter o deployment na Vercel para o release anterior (compatível com o schema expandido).
- **Banco de dados:** backups automáticos diários no Supabase (`dcicvvxuzfdidaefwerq`); nunca editar migrations já aplicadas em `main` — correções nascem como nova migration.

## 4. Checklist Pré-Lançamento (`main`)

- [ ] Rotacionar credencial histórica exposta na branch `migration-backend` (`MVP-M1-T08`).
- [ ] Confirmar `CRON_SECRET`, variáveis Stripe Live/Test (`STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`), `lookup_key` dos Prices ativos na Stripe e `NEXT_PUBLIC_ENABLE_CONSUMER_CHECKOUT` (desligado no MVP) na Vercel.
- [ ] Confirmar histórico remoto no Supabase GitHub Integration antes de promover `release → main`.
- [ ] Aprovação final de lançamento (owner, engenharia e operação).
