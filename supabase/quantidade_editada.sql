-- Quantidade de material editada à mão no pedido de um corte.
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
alter table corte_itens add column if not exists quantidade numeric(12,3);
notify pgrst, 'reload schema';
