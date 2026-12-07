-- Subscription events table: idempotency deduplication and audit trail for Stripe webhooks
CREATE TABLE IF NOT EXISTS public.subscription_events (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NULL,
  restaurant_id   uuid        NULL,
  stripe_event_id text        NOT NULL UNIQUE,
  event_type      text        NOT NULL,
  payload         jsonb       NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT subscription_events_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT subscription_events_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS subscription_events_tenant_restaurant_created_idx
  ON public.subscription_events (tenant_id, restaurant_id, created_at DESC);

ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Restaurant members can read their subscription events" ON public.subscription_events;
CREATE POLICY "Restaurant members can read their subscription events"
  ON public.subscription_events
  FOR SELECT
  TO authenticated
  USING (
    tenant_id IS NOT NULL
    AND restaurant_id IS NOT NULL
    AND public.has_restaurant_membership(tenant_id, restaurant_id)
  );
