import webpush from "web-push";
import { supabaseAdmin } from "./supabase-admin";

export type PushPayload = { title: string; body: string; url: string; tag: string };
export type PushSub = { endpoint: string; p256dh: string; auth: string; slugs: string[] };

let configured = false;

/** 키가 없으면 false — 그때는 보내지 않고 조용히 넘어간다 */
export function ensureVapid(): boolean {
    if (configured) return true;
    const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return false;
    webpush.setVapidDetails("https://www.tradehub.kr", pub, priv);
    configured = true;
    return true;
}

/**
 * 한 명에게 보낸다. 브라우저가 구독을 버렸으면(404·410) 행을 지운다 —
 * 그대로 두면 죽은 구독이 쌓여 매번 실패 요청만 늘어난다.
 */
export async function sendPush(sub: PushSub, payload: PushPayload): Promise<"sent" | "gone" | "failed"> {
    try {
        await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            { TTL: 60 * 60 * 3, urgency: "high" },
        );
        return "sent";
    } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
            await supabaseAdmin.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
            return "gone";
        }
        console.warn("[push] 전송 실패", status, sub.endpoint.slice(0, 60));
        return "failed";
    }
}

/**
 * 이 알림을 이미 보냈는지 기록하면서 확인한다. 처음이면 true.
 * 먼저 기록하고 보내는 이유: 크론이 겹쳐 돌아도 두 번 가지 않게 하려는 것이다.
 * (보내다 실패하면 그 회차는 놓치지만, 중복 알림보다 낫다)
 */
export async function claimSend(slug: string, sessionCloseAt: number, kind: "instant" | "brief"): Promise<boolean> {
    const { error } = await supabaseAdmin
        .from("push_sent")
        .insert({ slug, session_close_at: sessionCloseAt, kind });
    if (!error) return true;
    if (error.code === "23505") return false; // 이미 보냄
    throw error;
}
