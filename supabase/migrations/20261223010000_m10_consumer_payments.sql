-- M10: Consumer Payments (Stripe Payment Element + Stripe Connect, feature-flagged)

DO $$ BEGIN
  CREATE TYPE public.consumer_payment_method AS ENUM (
    'card',
    'pix',
    'wallet',
    'cash'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.consumer_payment_status AS ENUM (
    'pending',
    'requires_action',
    'succeeded',
    'failed',
    'refunded',
    'disputed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS consumer_payments_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS require_payment_before_kds boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.consumer_payments (
  id                       uuid                           PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid                           NOT NULL,
  restaurant_id            uuid                           NOT NULL,
  order_id                 uuid                           NOT NULL,
  table_session_id         uuid                           NOT NULL,
  provider                 text                           NOT NULL DEFAULT 'stripe',
  method                   public.consumer_payment_method NOT NULL,
  status                   public.consumer_payment_status NOT NULL DEFAULT 'pending',
  amount_cents             integer                        NOT NULL CHECK (amount_cents > 0),
  currency                 char(3)                        NOT NULL DEFAULT 'BRL',
  application_fee_cents    integer                        NOT NULL DEFAULT 0 CHECK (application_fee_cents >= 0),
  stripe_payment_intent_id text                           NULL UNIQUE,
  stripe_charge_id         text                           NULL,
  stripe_transfer_id       text                           NULL,
  idempotency_key          text                           NOT NULL,
  refunded_cents           integer                        NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0),
  dispute_id               text                           NULL,
  dispute_status           text                           NULL,
  metadata                 jsonb                          NOT NULL DEFAULT '{}'::jsonb,
  created_at               timestamptz                    NOT NULL DEFAULT now(),
  updated_at               timestamptz                    NOT NULL DEFAULT now(),

  CONSTRAINT consumer_payments_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT consumer_payments_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT consumer_payments_order_fk
    FOREIGN KEY (tenant_id, restaurant_id, order_id)
    REFERENCES public.orders(tenant_id, restaurant_id, id) ON DELETE CASCADE,

  CONSTRAINT consumer_payments_session_fk
    FOREIGN KEY (tenant_id, restaurant_id, table_session_id)
    REFERENCES public.table_sessions(tenant_id, restaurant_id, id) ON DELETE RESTRICT,

  CONSTRAINT consumer_payments_idempotency_uk
    UNIQUE (tenant_id, restaurant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS consumer_payments_tenant_restaurant_order_idx
  ON public.consumer_payments (tenant_id, restaurant_id, order_id, created_at DESC);

DROP TRIGGER IF EXISTS consumer_payments_set_updated_at ON public.consumer_payments;
CREATE TRIGGER consumer_payments_set_updated_at
  BEFORE UPDATE ON public.consumer_payments
  FOR EACH ROW EXECUTE FUNCTION public.set_ordering_updated_at();

ALTER TABLE public.consumer_payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.consumer_payments FROM anon, authenticated;
GRANT SELECT ON TABLE public.consumer_payments TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read consumer payments" ON public.consumer_payments;
CREATE POLICY "Restaurant members can read consumer payments"
  ON public.consumer_payments
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

CREATE TABLE IF NOT EXISTS public.consumer_payment_events (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL,
  restaurant_id   uuid        NOT NULL,
  payment_id      uuid        NOT NULL,
  stripe_event_id text        NULL UNIQUE,
  event_type      text        NOT NULL,
  amount_cents    integer     NOT NULL DEFAULT 0,
  payload         jsonb       NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT consumer_payment_events_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT consumer_payment_events_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT consumer_payment_events_payment_fk
    FOREIGN KEY (payment_id)
    REFERENCES public.consumer_payments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS consumer_payment_events_payment_idx
  ON public.consumer_payment_events (tenant_id, restaurant_id, payment_id, created_at DESC);

ALTER TABLE public.consumer_payment_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.consumer_payment_events FROM anon, authenticated;
GRANT SELECT ON TABLE public.consumer_payment_events TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read consumer payment events" ON public.consumer_payment_events;
CREATE POLICY "Restaurant members can read consumer payment events"
  ON public.consumer_payment_events
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );
