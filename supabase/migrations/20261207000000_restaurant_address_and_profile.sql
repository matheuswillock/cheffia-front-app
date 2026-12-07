-- Add restaurant address (CEP, street address, number) and contact/document fields
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS cep text NULL,
  ADD COLUMN IF NOT EXISTS address text NULL,
  ADD COLUMN IF NOT EXISTS address_number text NULL,
  ADD COLUMN IF NOT EXISTS phone_number text NULL,
  ADD COLUMN IF NOT EXISTS owner_full_name text NULL,
  ADD COLUMN IF NOT EXISTS document text NULL;
