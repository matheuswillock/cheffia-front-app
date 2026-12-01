-- Operational settings per restaurant for table sessions, order acceptance, and KDS modes
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS accepting_orders boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS public_menu_mode text NOT NULL DEFAULT 'order',
  ADD COLUMN IF NOT EXISTS session_idle_timeout_minutes integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS prep_mode text NOT NULL DEFAULT 'ticket',
  ADD COLUMN IF NOT EXISTS delivery_mode text NOT NULL DEFAULT 'kitchen';

DO $$ BEGIN
  ALTER TABLE public.restaurants
    ADD CONSTRAINT restaurants_public_menu_mode_check
    CHECK (public_menu_mode IN ('order', 'browse'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.restaurants
    ADD CONSTRAINT restaurants_session_idle_timeout_check
    CHECK (session_idle_timeout_minutes >= 5 AND session_idle_timeout_minutes <= 120);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.restaurants
    ADD CONSTRAINT restaurants_prep_mode_check
    CHECK (prep_mode IN ('ticket', 'item'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.restaurants
    ADD CONSTRAINT restaurants_delivery_mode_check
    CHECK (delivery_mode IN ('kitchen', 'waiter'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Table soft-archiving
ALTER TABLE public.restaurant_tables
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

-- Snapshot prep/delivery mode on each new order ticket
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS prep_mode text NOT NULL DEFAULT 'ticket',
  ADD COLUMN IF NOT EXISTS delivery_mode text NOT NULL DEFAULT 'kitchen';
