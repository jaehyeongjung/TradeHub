-- 종목 웹 푸시 (Supabase SQL Editor에서 한 번 실행)
--
-- 규칙은 src/shared/lib/push-rules.ts, 보내는 쪽은 /api/push/check.
-- 로그인 없이 브라우저 구독(endpoint)을 신원으로 쓴다. 읽기·쓰기 모두 서버(service role)만.

create table if not exists public.push_subscriptions (
    endpoint   text primary key,
    p256dh     text not null,
    auth       text not null,
    slugs      text[] not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_slugs_idx on public.push_subscriptions using gin (slugs);
alter table public.push_subscriptions enable row level security;
-- 정책을 두지 않는다 = anon·authenticated 접근 불가, service role만 통과

-- 같은 알림을 두 번 보내지 않기 위한 기록. 종목·장 마감 구간·종류마다 한 행.
-- 브리핑은 slug = '*'.
create table if not exists public.push_sent (
    slug             text not null,
    session_close_at bigint not null,
    kind             text not null check (kind in ('instant', 'brief')),
    sent_at          timestamptz not null default now(),
    primary key (slug, session_close_at, kind)
);
alter table public.push_sent enable row level security;

-- ── 10분마다 /api/push/check 호출 ──
-- Vercel Hobby 크론은 하루 한 번만 돌아서 Supabase pg_cron으로 부른다.
-- 먼저 Database → Extensions에서 pg_cron, pg_net을 켠다.
-- <CRON_SECRET> 자리에 Vercel 환경변수 CRON_SECRET과 같은 값을 넣는다 (이 파일에는 커밋하지 않는다).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('tradehub-push-check')
where exists (select 1 from cron.job where jobname = 'tradehub-push-check');

select cron.schedule(
    'tradehub-push-check',
    '*/10 * * * *',
    $$
    select net.http_get(
        url := 'https://www.tradehub.kr/api/push/check',
        headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
        timeout_milliseconds := 20000
    );
    $$
);
