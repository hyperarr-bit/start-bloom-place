-- 30/12: e-mail "você já pagou, mas ainda não entrou" sozinho, a cada 10 min (supabase/functions/email-falta-entrar, modo "cron").
-- Mesmo padrão dos outros crons. Desligar: SELECT cron.unschedule('email-falta-entrar'); ou o secret FALTA_ENTRAR_AUTO=off.
SELECT cron.unschedule('email-falta-entrar')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'email-falta-entrar');

SELECT cron.schedule(
  'email-falta-entrar',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://itoylenzvahbscgjgtqf.supabase.co/functions/v1/email-falta-entrar',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml0b3lsZW56dmFoYnNjZ2pndHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzMTc4NzUsImV4cCI6MjA4OTg5Mzg3NX0.G3bJEdD5B5lmc1cic6UYGeu2xv4XrbmZ9MA_afoYnLg"}'::jsonb,
    body := '{"modo":"cron"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
