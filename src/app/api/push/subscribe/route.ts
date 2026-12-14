import { NextRequest, NextResponse } from "next/server";
import { stockTokensBySlug } from "@/shared/lib/stock-tokens";
import { supabaseAdmin } from "@/shared/lib/supabase-admin";

/**
 * 종목 알림 켜기·끄기. 로그인 없이 브라우저 구독(endpoint) 자체를 신원으로 쓴다.
 * 한 브라우저 = 한 행, 받는 종목은 slugs 배열에 모은다.
 */
export const dynamic = "force-dynamic";

type Body = {
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    slug?: string;
    enabled?: boolean;
};

export async function POST(req: NextRequest) {
    let body: Body;
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "bad json" }, { status: 400 });
    }

    const endpoint = body.subscription?.endpoint;
    const p256dh = body.subscription?.keys?.p256dh;
    const auth = body.subscription?.keys?.auth;
    const slug = body.slug;
    const token = slug ? stockTokensBySlug.get(slug) : undefined;

    if (
        !endpoint || !endpoint.startsWith("https://") || endpoint.length > 1000 ||
        !p256dh || !auth || p256dh.length > 200 || auth.length > 100 ||
        !token || token.market !== "KR" || typeof body.enabled !== "boolean"
    ) {
        return NextResponse.json({ error: "invalid" }, { status: 400 });
    }

    const { data: row, error: readErr } = await supabaseAdmin
        .from("push_subscriptions")
        .select("slugs")
        .eq("endpoint", endpoint)
        .maybeSingle();
    if (readErr) return NextResponse.json({ error: "db" }, { status: 500 });

    const current = new Set<string>((row?.slugs as string[] | undefined) ?? []);
    if (body.enabled) current.add(token.slug);
    else current.delete(token.slug);

    if (current.size === 0) {
        await supabaseAdmin.from("push_subscriptions").delete().eq("endpoint", endpoint);
        return NextResponse.json({ slugs: [] });
    }

    const slugs = [...current];
    const { error } = await supabaseAdmin
        .from("push_subscriptions")
        .upsert({ endpoint, p256dh, auth, slugs, updated_at: new Date().toISOString() });
    if (error) return NextResponse.json({ error: "db" }, { status: 500 });
    return NextResponse.json({ slugs });
}
