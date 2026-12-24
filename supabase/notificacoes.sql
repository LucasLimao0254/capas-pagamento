-- ProCont: agenda o envio das notificações no celular.
-- Execute no SQL Editor DEPOIS do schema.sql e de publicar a função notify (CONFIGURAR.md,
-- "Notificações no celular"). Pode ser executado de novo: cron.schedule com o mesmo nome substitui.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- A cada minuto, se houver aviso na fila, chama a função que envia.
select cron.schedule('capas-notificacoes-envio', '* * * * *', $$
  select net.http_post(
    url := 'https://dpxxkpapvvzisknvxldx.supabase.co/functions/v1/notify',
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  )
  where exists (select 1 from public.notificacoes
                where enviado_em is null and criado_em > now() - interval '1 day')
$$);

-- De segunda a sexta, às 8h de Brasília (11h UTC): mensalidades atrasadas e certidões vencendo.
select cron.schedule('capas-notificacoes-diarias', '0 11 * * 1-5', $$
  select public.fila_resumo_diario()
$$);

-- Para conferir: select jobname, schedule, active from cron.job;
-- Para desligar: select cron.unschedule('capas-notificacoes-envio');
--                select cron.unschedule('capas-notificacoes-diarias');
