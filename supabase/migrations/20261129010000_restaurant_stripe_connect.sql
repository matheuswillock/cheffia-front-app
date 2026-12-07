-- Add Stripe Connect fields to restaurants for API-managed onboarding
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS stripe_account_id text NULL,
  ADD COLUMN IF NOT EXISTS stripe_connect_status text NOT NULL DEFAULT 'not_started';

CREATE UNIQUE INDEX IF NOT EXISTS restaurants_stripe_account_id_uk
  ON public.restaurants (stripe_account_id)
  WHERE stripe_account_id IS NOT NULL;
