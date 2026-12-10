-- =====================================================================
--  Lotes do corte: a parte de cada oficina, com a própria data de envio.
--  Rode no SQL Editor do Supabase. Pode ser rodado mais de uma vez.
-- =====================================================================
create table if not exists corte_lotes (
  corte_id      uuid not null references cortes(id) on delete cascade,
  oficina_id    uuid not null references oficinas(id) on delete cascade,
  data_enviado  date,
  primary key (corte_id, oficina_id)
);

alter table corte_lotes enable row level security;
drop policy if exists logado_tudo on corte_lotes;
create policy logado_tudo on corte_lotes for all to authenticated using (true) with check (true);

notify pgrst, 'reload schema';
