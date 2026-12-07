DO $$ BEGIN
  CREATE TYPE public.invite_status AS ENUM (
    'pending',
    'accepted',
    'revoked',
    'expired',
    'superseded'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.restaurant_invites (
  id                 uuid                 PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid                 NOT NULL,
  restaurant_id      uuid                 NOT NULL,
  email              text                 NOT NULL,
  role               public.membership_role NOT NULL,
  token_hash         text                 NOT NULL UNIQUE,
  status             public.invite_status NOT NULL DEFAULT 'pending',
  invited_by_user_id uuid                 NOT NULL,
  expires_at         timestamptz          NOT NULL,
  accepted_at        timestamptz          NULL,
  revoked_at         timestamptz          NULL,
  created_at         timestamptz          NOT NULL DEFAULT now(),
  updated_at         timestamptz          NOT NULL DEFAULT now(),

  CONSTRAINT restaurant_invites_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT restaurant_invites_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS restaurant_invites_tenant_restaurant_status_idx
  ON public.restaurant_invites (tenant_id, restaurant_id, status);

CREATE INDEX IF NOT EXISTS restaurant_invites_tenant_restaurant_email_idx
  ON public.restaurant_invites (tenant_id, restaurant_id, email);

DROP TRIGGER IF EXISTS restaurant_invites_set_updated_at ON public.restaurant_invites;
CREATE TRIGGER restaurant_invites_set_updated_at
  BEFORE UPDATE ON public.restaurant_invites
  FOR EACH ROW EXECUTE FUNCTION public.set_ordering_updated_at();

ALTER TABLE public.restaurant_invites ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.restaurant_invites FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.restaurant_invites TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read invites" ON public.restaurant_invites;
CREATE POLICY "Restaurant members can read invites"
  ON public.restaurant_invites
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

DROP POLICY IF EXISTS "Restaurant members can create invites" ON public.restaurant_invites;
CREATE POLICY "Restaurant members can create invites"
  ON public.restaurant_invites
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

DROP POLICY IF EXISTS "Restaurant members can update invites" ON public.restaurant_invites;
CREATE POLICY "Restaurant members can update invites"
  ON public.restaurant_invites
  FOR UPDATE
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  )
  WITH CHECK (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS retain_until timestamptz NOT NULL DEFAULT (now() + interval '5 years');
