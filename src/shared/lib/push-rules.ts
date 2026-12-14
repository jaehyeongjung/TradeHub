/**
 * 종목 웹 푸시를 언제, 얼마나 움직였을 때 보내나.
 *
 * 원칙: 증권사 앱으로 볼 수 있는 시간에는 보내지 않는다.
 * 한국 종목은 KRX 정규장(09:00~15:30)에 더해 넥스트레이드(NXT)가 08:00~20:00에 열려 있어,
 * 그 사이엔 실제 주가가 앱에 다 뜬다. 토큰만 답할 수 있는 건 20:00~08:00과 주말뿐이다.
 *
 * 너무 자주 오면 구독을 끊으므로 "큰 변동일 때만" 보낸다.
 *  - 20:00~01:00(주말은 07:00~01:00): 직전 정규장 마감 대비 ±3% 넘으면 즉시
 *  - 01:00~07:00: 자는 시간이라 ±5% 넘을 때만 즉시. ±3~5%는 아침 브리핑이 받는다
 *  - 평일 07:30: 아침 브리핑. 밤사이 ±2% 이상 움직인 종목이 있을 때만.
 *    미국장이 06:00(서머타임 05:00)에 끝난 뒤이고 NXT 프리마켓(08:00) 전이다
 *  - 즉시 알림은 종목마다 장 마감 구간당 1번, 브리핑도 1번 (push_sent 테이블로 막는다)
 */

export const PUSH_RULES = {
    eveningPct: 3,
    nightPct: 5,
    briefPct: 2,
    /** 브리핑 창. 크론이 10분 간격이라 07:30~07:44 사이 한 번은 걸린다. 중복은 push_sent가 막는다 */
    briefStartMinute: 7 * 60 + 30,
    briefEndMinute: 7 * 60 + 45,
} as const;

export type PushMode =
    | { kind: "instant"; thresholdPct: number }
    | { kind: "brief" }
    | { kind: "off" };

/** 한국은 서머타임이 없어 +9시간 고정이다 */
function kstParts(now: Date) {
    const k = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    return { day: k.getUTCDay(), minute: k.getUTCHours() * 60 + k.getUTCMinutes() };
}

export function pushModeAt(now: Date = new Date()): PushMode {
    const { day, minute } = kstParts(now);
    const hour = Math.floor(minute / 60);
    const weekend = day === 0 || day === 6;

    // 01:00~07:00 — 요일 상관없이 정말 큰 것만
    if (hour >= 1 && hour < 7) return { kind: "instant", thresholdPct: PUSH_RULES.nightPct };

    if (weekend) return { kind: "instant", thresholdPct: PUSH_RULES.eveningPct };

    // 평일 07:00~08:00 — 브리핑 창만 연다. 즉시 알림까지 보내면 같은 변동이 두 번 간다
    if (hour === 7) {
        return minute >= PUSH_RULES.briefStartMinute && minute < PUSH_RULES.briefEndMinute
            ? { kind: "brief" }
            : { kind: "off" };
    }

    // 평일 08:00~20:00 — NXT·KRX가 열려 있다
    if (hour >= 8 && hour < 20) return { kind: "off" };

    // 평일 20:00~01:00
    return { kind: "instant", thresholdPct: PUSH_RULES.eveningPct };
}
