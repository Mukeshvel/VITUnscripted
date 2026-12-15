create table public.dosebridge_records (
  patient_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.dosebridge_records enable row level security;
revoke all on public.dosebridge_records from public, anon, authenticated;
grant select, insert, update, delete on public.dosebridge_records to service_role;

comment on table public.dosebridge_records is
  'Private per-patient aggregate. All approved-plan mutations are mediated by the DoseBridge service.';
