-- Opcional. Apaga a tabela "nao_mensais", que o app não usa mais (guardava os processos marcados
-- "não é mensal" ao lançar). NÃO TEM VOLTA: os registros dela somem. Nada no app muda.
-- Para ver antes o que há nela: select * from public.nao_mensais;
drop table if exists public.nao_mensais;
drop function if exists public.nao_mensais_antes();
