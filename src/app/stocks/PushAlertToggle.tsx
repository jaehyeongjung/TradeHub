"use client";

import { useEffect, useState } from "react";
import { isIos, isStandalone } from "./InstallPrompt";
import { PUSH_RULES } from "@/shared/lib/push-rules";

/**
 * 한국 종목 페이지의 "밤사이 큰 변동 알림" 켜기·끄기.
 *
 * 보내는 규칙은 shared/lib/push-rules.ts — 증권사 앱이 닫힌 20:00~08:00에, 큰 변동일 때만.
 * 아이폰은 홈 화면에 추가한 앱에서만 웹 푸시를 받을 수 있어서(iOS 16.4+), 사파리 탭에서는
 * 버튼 대신 홈 화면 추가 안내를 보여준다.
 *
 * 어떤 종목을 켰는지는 서버가 진짜 기록이고, localStorage는 버튼 상태를 그리는 용도다.
 */

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const LOCAL_KEY = "th_push_slugs";

type State = "hidden" | "ios-install" | "denied" | "off" | "on" | "busy";

function readLocal(): string[] {
    try {
        return JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
    } catch {
        return [];
    }
}

function writeLocal(slugs: string[]) {
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(slugs));
    } catch {
        // 저장이 막혀도 구독 자체는 서버에 남는다
    }
}

function urlBase64ToUint8Array(base64: string) {
    const padding = "=".repeat((4 - (base64.length % 4)) % 4);
    const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function getRegistration() {
    // InstallPrompt와 같은 워커·같은 scope — 두 번 등록해도 같은 등록을 돌려받는다
    await navigator.serviceWorker.register("/sw.js", { scope: "/stocks/" });
    return navigator.serviceWorker.ready;
}

export function PushAlertToggle({ slug }: { slug: string }) {
    const [state, setState] = useState<State>("hidden");
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!VAPID) return;
        const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
        if (!supported) {
            if (isIos() && !isStandalone()) setState("ios-install");
            return;
        }
        if (Notification.permission === "denied") {
            setState("denied");
            return;
        }
        (async () => {
            try {
                const reg = await getRegistration();
                const sub = await reg.pushManager.getSubscription();
                setState(sub && readLocal().includes(slug) ? "on" : "off");
            } catch {
                setState("off");
            }
        })();
    }, [slug]);

    const toggle = async () => {
        if (!VAPID || state === "busy") return;
        const turningOn = state !== "on";
        setState("busy");
        setError(null);
        try {
            if (turningOn) {
                const perm = await Notification.requestPermission();
                if (perm !== "granted") {
                    setState(perm === "denied" ? "denied" : "off");
                    return;
                }
            }
            const reg = await getRegistration();
            let sub = await reg.pushManager.getSubscription();
            if (!sub && turningOn) {
                sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(VAPID),
                });
            }
            if (!sub) {
                setState("off");
                return;
            }

            const res = await fetch("/api/push/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ subscription: sub.toJSON(), slug, enabled: turningOn }),
            });
            if (!res.ok) throw new Error(String(res.status));
            const { slugs } = (await res.json()) as { slugs: string[] };
            writeLocal(slugs);
            // 받는 종목이 하나도 없으면 브라우저 구독도 정리한다
            if (slugs.length === 0) await sub.unsubscribe().catch(() => {});
            setState(slugs.includes(slug) ? "on" : "off");
        } catch {
            setError("잠시 후 다시 시도해 주세요");
            setState(turningOn ? "off" : "on");
        }
    };

    if (state === "hidden") return null;

    const on = state === "on";

    return (
        <div className="mt-4 rounded-card border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5">
            <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-label font-bold text-[var(--text-primary)]">밤사이 큰 변동 알림</p>
                    <p className="mt-0.5 text-caption leading-relaxed text-[var(--text-tertiary)]">
                        {`증권사 앱이 닫힌 20시~다음 날 8시에, 마감 대비 ±${PUSH_RULES.eveningPct}% 넘게 움직일 때만 보내요.`}
                    </p>
                </div>
                {(state === "off" || state === "on" || state === "busy") && (
                    <button
                        type="button"
                        onClick={toggle}
                        disabled={state === "busy"}
                        aria-pressed={on}
                        className={`shrink-0 rounded-control px-3.5 py-2 text-footnote font-bold transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50 ${
                            on
                                ? "border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                                : "bg-[var(--color-accent)] text-black"
                        }`}
                    >
                        {state === "busy" ? "…" : on ? "받는 중 · 끄기" : "알림 받기"}
                    </button>
                )}
            </div>
            {state === "ios-install" && (
                <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2.5 text-caption text-[var(--text-secondary)]">
                    아이폰은 <strong className="text-[var(--text-primary)]">공유 → 홈 화면에 추가</strong>한 뒤, 홈 화면 아이콘으로 열면 알림을 켤 수 있어요.
                </p>
            )}
            {state === "denied" && (
                <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2.5 text-caption text-[var(--text-secondary)]">
                    이 브라우저에서 알림이 차단돼 있어요. 주소창 왼쪽 설정에서 알림을 허용하면 켤 수 있어요.
                </p>
            )}
            {error && <p className="mt-2 text-caption text-[var(--color-down,#e5484d)]">{error}</p>}
        </div>
    );
}
