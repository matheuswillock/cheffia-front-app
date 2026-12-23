-- M9: Experience (Brand Hub, NFC pilot, Post-delivery reviews, Anonymous journey events, Visual menu mode)

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS tagline text NULL,
  ADD COLUMN IF NOT EXISTS logo_path text NULL,
  ADD COLUMN IF NOT EXISTS cover_path text NULL,
  ADD COLUMN IF NOT EXISTS google_review_url text NULL,
  ADD COLUMN IF NOT EXISTS wifi_ssid text NULL,
  ADD COLUMN IF NOT EXISTS wifi_password text NULL,
  ADD COLUMN IF NOT EXISTS visual_menu_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.order_reviews (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid        NOT NULL,
  restaurant_id      uuid        NOT NULL,
  order_id           uuid        NOT NULL,
  table_session_id   uuid        NOT NULL,
  rating             smallint    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags               text[]      NOT NULL DEFAULT '{}',
  comment            text        NULL,
  source             text        NOT NULL DEFAULT 'table_hub',
  google_prompted_at timestamptz NULL,
  google_clicked_at  timestamptz NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT order_reviews_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT order_reviews_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT order_reviews_order_fk
    FOREIGN KEY (tenant_id, restaurant_id, order_id)
    REFERENCES public.orders(tenant_id, restaurant_id, id) ON DELETE CASCADE,

  CONSTRAINT order_reviews_session_fk
    FOREIGN KEY (tenant_id, restaurant_id, table_session_id)
    REFERENCES public.table_sessions(tenant_id, restaurant_id, id) ON DELETE RESTRICT,

  CONSTRAINT order_reviews_order_uk
    UNIQUE (tenant_id, restaurant_id, order_id)
);

CREATE INDEX IF NOT EXISTS order_reviews_tenant_restaurant_created_idx
  ON public.order_reviews (tenant_id, restaurant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS order_reviews_tenant_restaurant_rating_idx
  ON public.order_reviews (tenant_id, restaurant_id, rating);

ALTER TABLE public.order_reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_reviews FROM anon, authenticated;
GRANT SELECT ON TABLE public.order_reviews TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read order reviews" ON public.order_reviews;
CREATE POLICY "Restaurant members can read order reviews"
  ON public.order_reviews
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

CREATE TABLE IF NOT EXISTS public.journey_events (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL,
  restaurant_id    uuid        NOT NULL,
  table_session_id uuid        NULL,
  event_name       text        NOT NULL,
  channel          text        NOT NULL DEFAULT 'qr',
  metadata         jsonb       NOT NULL DEFAULT '{}'::jsonb,
  retain_until     timestamptz NOT NULL DEFAULT (now() + interval '180 days'),
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT journey_events_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT journey_events_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS journey_events_tenant_restaurant_event_idx
  ON public.journey_events (tenant_id, restaurant_id, event_name, created_at DESC);

ALTER TABLE public.journey_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.journey_events FROM anon, authenticated;
GRANT SELECT ON TABLE public.journey_events TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read journey events" ON public.journey_events;
CREATE POLICY "Restaurant members can read journey events"
  ON public.journey_events
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );
