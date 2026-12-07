DO $$ BEGIN
  CREATE TYPE public.reservation_status AS ENUM (
    'pending',
    'confirmed',
    'cancelled',
    'seated',
    'no_show'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.reservations (
  id             uuid                      PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid                      NOT NULL,
  restaurant_id  uuid                      NOT NULL,
  table_id       uuid                      NULL,
  customer_name  text                      NOT NULL,
  customer_phone text                      NOT NULL,
  customer_email text                      NULL,
  party_size     integer                   NOT NULL,
  reserved_for   timestamptz               NOT NULL,
  status         public.reservation_status NOT NULL DEFAULT 'pending',
  notes          text                      NULL,
  created_at     timestamptz               NOT NULL DEFAULT now(),
  updated_at     timestamptz               NOT NULL DEFAULT now(),

  CONSTRAINT reservations_party_size_check CHECK (party_size > 0 AND party_size <= 50),

  CONSTRAINT reservations_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT reservations_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT reservations_table_fk
    FOREIGN KEY (tenant_id, restaurant_id, table_id)
    REFERENCES public.restaurant_tables(tenant_id, restaurant_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS reservations_tenant_restaurant_reserved_idx
  ON public.reservations (tenant_id, restaurant_id, reserved_for);

CREATE INDEX IF NOT EXISTS reservations_tenant_restaurant_status_idx
  ON public.reservations (tenant_id, restaurant_id, status);

DROP TRIGGER IF EXISTS reservations_set_updated_at ON public.reservations;
CREATE TRIGGER reservations_set_updated_at
  BEFORE UPDATE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.set_ordering_updated_at();

ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.reservations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.reservations TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read reservations" ON public.reservations;
CREATE POLICY "Restaurant members can read reservations"
  ON public.reservations
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

DROP POLICY IF EXISTS "Restaurant members can create reservations" ON public.reservations;
CREATE POLICY "Restaurant members can create reservations"
  ON public.reservations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

DROP POLICY IF EXISTS "Restaurant members can update reservations" ON public.reservations;
CREATE POLICY "Restaurant members can update reservations"
  ON public.reservations
  FOR UPDATE
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  )
  WITH CHECK (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );
