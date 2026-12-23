-- M11: Menu Importer & Durable At-Least-Once Queue

DO $$ BEGIN
  CREATE TYPE public.menu_import_source_type AS ENUM (
    'csv',
    'excel',
    'url'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.menu_import_status AS ENUM (
    'queued',
    'parsing',
    'draft_ready',
    'approved',
    'failed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.queue_message_status AS ENUM (
    'pending',
    'processing',
    'completed',
    'dead_letter'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.menu_import_jobs (
  id                  uuid                           PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid                           NOT NULL,
  restaurant_id       uuid                           NOT NULL,
  created_by_user_id  uuid                           NOT NULL,
  source_type         public.menu_import_source_type NOT NULL,
  source_ref          text                           NULL,
  raw_payload         text                           NULL,
  idempotency_key     text                           NOT NULL,
  status              public.menu_import_status      NOT NULL DEFAULT 'queued',
  draft_items         jsonb                          NOT NULL DEFAULT '[]'::jsonb,
  warnings            jsonb                          NOT NULL DEFAULT '[]'::jsonb,
  approved_at         timestamptz                    NULL,
  approved_by_user_id uuid                           NULL,
  last_error          text                           NULL,
  created_at          timestamptz                    NOT NULL DEFAULT now(),
  updated_at          timestamptz                    NOT NULL DEFAULT now(),

  CONSTRAINT menu_import_jobs_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT menu_import_jobs_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE,

  CONSTRAINT menu_import_jobs_idempotency_uk
    UNIQUE (tenant_id, restaurant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS menu_import_jobs_tenant_restaurant_idx
  ON public.menu_import_jobs (tenant_id, restaurant_id, created_at DESC);

DROP TRIGGER IF EXISTS menu_import_jobs_set_updated_at ON public.menu_import_jobs;
CREATE TRIGGER menu_import_jobs_set_updated_at
  BEFORE UPDATE ON public.menu_import_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_ordering_updated_at();

ALTER TABLE public.menu_import_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.menu_import_jobs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.menu_import_jobs TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read import jobs" ON public.menu_import_jobs;
CREATE POLICY "Restaurant members can read import jobs"
  ON public.menu_import_jobs
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

DROP POLICY IF EXISTS "Restaurant members can create import jobs" ON public.menu_import_jobs;
CREATE POLICY "Restaurant members can create import jobs"
  ON public.menu_import_jobs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

DROP POLICY IF EXISTS "Restaurant members can update import jobs" ON public.menu_import_jobs;
CREATE POLICY "Restaurant members can update import jobs"
  ON public.menu_import_jobs
  FOR UPDATE
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  )
  WITH CHECK (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );

CREATE TABLE IF NOT EXISTS public.durable_queue_messages (
  id            uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid                        NOT NULL,
  restaurant_id uuid                        NOT NULL,
  topic         text                        NOT NULL,
  event_id      text                        NOT NULL UNIQUE,
  payload       jsonb                       NOT NULL DEFAULT '{}'::jsonb,
  status        public.queue_message_status NOT NULL DEFAULT 'pending',
  attempts      integer                     NOT NULL DEFAULT 0,
  max_attempts  integer                     NOT NULL DEFAULT 5,
  visible_at    timestamptz                 NOT NULL DEFAULT now(),
  lease_token   text                        NULL,
  last_error    text                        NULL,
  completed_at  timestamptz                 NULL,
  created_at    timestamptz                 NOT NULL DEFAULT now(),
  updated_at    timestamptz                 NOT NULL DEFAULT now(),

  CONSTRAINT durable_queue_messages_tenant_fk
    FOREIGN KEY (tenant_id)
    REFERENCES public.tenants(id) ON DELETE CASCADE,

  CONSTRAINT durable_queue_messages_restaurant_fk
    FOREIGN KEY (tenant_id, restaurant_id)
    REFERENCES public.restaurants(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS durable_queue_messages_claim_idx
  ON public.durable_queue_messages (topic, status, visible_at);

DROP TRIGGER IF EXISTS durable_queue_messages_set_updated_at ON public.durable_queue_messages;
CREATE TRIGGER durable_queue_messages_set_updated_at
  BEFORE UPDATE ON public.durable_queue_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_ordering_updated_at();

ALTER TABLE public.durable_queue_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.durable_queue_messages FROM anon, authenticated;
GRANT SELECT ON TABLE public.durable_queue_messages TO authenticated;

DROP POLICY IF EXISTS "Restaurant members can read queue messages" ON public.durable_queue_messages;
CREATE POLICY "Restaurant members can read queue messages"
  ON public.durable_queue_messages
  FOR SELECT
  TO authenticated
  USING (
    public.has_restaurant_membership(tenant_id, restaurant_id)
  );
