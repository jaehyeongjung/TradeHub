import { NextRequest, NextResponse } from "next/server";
import { stockTokens } from "@/shared/lib/stock-tokens";
import { getMoveSinceClose, type MoveSinceClose } from "@/shared/lib/stock-tokens.server";
import { getUsdKrw } from "@/shared/lib/fx";
import { pushModeAt, PUSH_RULES, type PushMode } from "@/shared/lib/push-rules";
import { ensureVapid, sendPush, claimSend, type PushSub } from "@/shared/lib/web-push.server";
import { supabaseAdmin } from "@/shared/lib/supabase-admin";

/**
 * 10분마다 Supabase pg_cron이 부른다 (supabase/push.sql).
 * Vercel Hobby 크론은 하루 한 번만 돌아서 여기 쓸 수 없다.
 *
 * 대부분의 호출(평일 08:00~20:00)은 시간만 보고 바로 끝난다 — 바이낸스도 DB도 안 부른다.
 *
 * ?dry=1 — 보내지 않고 지금 판정만 돌려준다. &mode=brief|instant 로 시간대를 덮어쓸 수 있다 (dry일 때만).
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const KR_TOKENS = stockTokens.filter((t) => t.market === "KR");

type Moved = { slug: string; name: string; move: MoveSinceClose };

function fmtPct(p: number) {
    return `${p >= 0 ? "+" : ""}${p.toFixed(1)}%`;
}

function fmtPrice(usdt: number, usdKrw: number | null) {
    return usdKrw ? `${Math.round(usdt * usdKrw).toLocaleString("ko-KR")}원` : `$${usdt.toFixed(2)}`;
}

async function subscribersFor(slugs: string[]): Promise<PushSub[]> {
    const { data, error } = await supabaseAdmin
        .from("push_subscriptions")
        .select("endpoint, p256dh, auth, slugs")
        .overlaps("slugs", slugs);
    if (error) throw error;
    return (data ?? []) as PushSub[];
}

export async function GET(req: NextRequest) {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const dry = req.nextUrl.searchParams.get("dry") === "1";
    const override = req.nextUrl.searchParams.get("mode");
    let mode: PushMode = pushModeAt();
    if (dry && override === "brief") mode = { kind: "brief" };
    if (dry && override === "instant") mode = { kind: "instant", thresholdPct: PUSH_RULES.eveningPct };

    if (mode.kind === "off") return NextResponse.json({ mode });
    if (!dry && !ensureVapid()) return NextResponse.json({ error: "VAPID 키 없음" }, { status: 503 });

    const moves: Moved[] = (
        await Promise.all(
            KR_TOKENS.map(async (t) => {
                const move = await getMoveSinceClose(t.symbol, t.market);
                return move ? { slug: t.slug, name: t.koreanName, move } : null;
            }),
        )
    ).filter((m): m is Moved => m !== null);
    const usdKrw = await getUsdKrw();

    const summary = moves.map((m) => ({ slug: m.slug, pct: Number(m.move.pct.toFixed(2)) }));
    const result: Record<string, unknown> = { mode, moves: summary, sent: 0, gone: 0, failed: 0 };
    const tally = (r: "sent" | "gone" | "failed") => {
        result[r] = (result[r] as number) + 1;
    };

    if (mode.kind === "instant") {
        const hits = moves.filter((m) => Math.abs(m.move.pct) >= mode.thresholdPct);
        result.hits = hits.map((m) => m.slug);
        if (dry) return NextResponse.json(result);

        for (const m of hits) {
            if (!(await claimSend(m.slug, m.move.closeAt, "instant"))) continue;
            const subs = await subscribersFor([m.slug]);
            const payload = {
                title: `${m.name} 토큰 ${fmtPct(m.move.pct)}`,
                body: `정규장 마감 후 ${fmtPct(m.move.pct)} 움직였어요. 지금 ${fmtPrice(m.move.price, usdKrw)}`,
                url: `/stocks/${m.slug}`,
                tag: `move-${m.slug}`,
            };
            (await Promise.all(subs.map((s) => sendPush(s, payload)))).forEach(tally);
        }
        return NextResponse.json(result);
    }

    // 아침 브리핑 — 밤사이 크게 움직인 종목이 하나라도 있을 때만
    const movers = moves.filter((m) => Math.abs(m.move.pct) >= PUSH_RULES.briefPct);
    result.movers = movers.map((m) => m.slug);
    if (dry || movers.length === 0) return NextResponse.json(result);
    if (!(await claimSend("*", movers[0].move.closeAt, "brief"))) return NextResponse.json({ ...result, skipped: "이미 보냄" });

    const bySlug = new Map(moves.map((m) => [m.slug, m]));
    const subs = await subscribersFor(movers.map((m) => m.slug));
    const outcomes = await Promise.all(
        subs.map((s) => {
            // 구독한 종목만, 크게 움직인 순서로
            const mine = s.slugs
                .map((slug) => bySlug.get(slug))
                .filter((m): m is Moved => m !== undefined)
                .sort((a, b) => Math.abs(b.move.pct) - Math.abs(a.move.pct));
            const first = mine[0];
            return sendPush(s, {
                title: "밤사이 주식 토큰",
                body: mine.map((m) => `${m.name} ${fmtPct(m.move.pct)}`).join(" · ") + " · 장 열리기 전에 확인하세요",
                url: `/stocks/${first.slug}`,
                tag: "morning-brief",
            });
        }),
    );
    outcomes.forEach(tally);
    return NextResponse.json(result);
}
