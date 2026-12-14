"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 쿠팡 파트너스 다이나믹 배너.
 *
 * 쿠팡이 주는 코드는 <script src=".../g.js"> + new PartnersCoupang.G({...}) 형태인데,
 * g.js는 스크립트가 놓인 자리에 iframe을 꽂는 방식이라 React(클라이언트 이동·재렌더)에서는
 * 자리를 못 찾거나 두 번 꽂힌다. 그래서 g.js가 만드는 iframe을 직접 그린다.
 *
 * referrerPolicy="unsafe-url"은 빼면 안 된다. 사이트 전역 Referrer-Policy가
 * origin-when-cross-origin이라 쿠팡이 유입 페이지를 못 받아 실적 추적이 어긋난다.
 *
 * 값은 쿠팡 파트너스 → 다이나믹 배너 → 생성한 배너의 코드에서 id / trackingCode.
 * 둘 중 하나라도 없으면 아무것도 렌더하지 않는다.
 */
const WIDGET_ID = process.env.NEXT_PUBLIC_COUPANG_WIDGET_ID;
const TRACKING_CODE = process.env.NEXT_PUBLIC_COUPANG_TRACKING_CODE;

const HEIGHT = 140;
const MAX_WIDTH = 680;

interface CoupangBannerProps {
    /** 쿠팡 리포트에서 지면별 실적을 나눠 보기 위한 값 (영문·숫자) */
    subId?: string;
    className?: string;
}

export function CoupangBanner({ subId = "", className = "" }: CoupangBannerProps) {
    const boxRef = useRef<HTMLDivElement>(null);
    // 쿠팡 위젯은 픽셀 고정폭이라 컨테이너 폭을 재서 넘긴다. 모바일에서 680으로 고정하면 가로 스크롤이 생긴다.
    const [width, setWidth] = useState(0);

    useEffect(() => {
        const el = boxRef.current;
        if (!el) return;
        const measure = () => setWidth(Math.min(MAX_WIDTH, Math.floor(el.clientWidth)));
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    if (!WIDGET_ID || !TRACKING_CODE) return null;

    const src =
        `https://ads-partners.coupang.com/widgets.html?id=${encodeURIComponent(WIDGET_ID)}` +
        `&template=carousel&trackingCode=${encodeURIComponent(TRACKING_CODE)}` +
        `&subId=${encodeURIComponent(subId)}&width=${width}&height=${HEIGHT}&tsource=`;

    return (
        <aside className={className} aria-label="광고">
            <div ref={boxRef} className="mx-auto w-full" style={{ maxWidth: MAX_WIDTH, minHeight: HEIGHT }}>
                {width > 0 && (
                    <iframe
                        // 폭이 바뀌면 위젯을 새 폭으로 다시 받는다
                        key={width}
                        src={src}
                        width={width}
                        height={HEIGHT}
                        frameBorder={0}
                        scrolling="no"
                        referrerPolicy="unsafe-url"
                        loading="lazy"
                        title="쿠팡 추천 상품"
                    />
                )}
            </div>
            {/* 공정위 추천·보증 심사지침상 필수 문구. 쿠팡 파트너스 약관도 이 문구를 요구한다. */}
            <p className="mx-auto mt-2 text-center text-caption text-[var(--text-muted)]" style={{ maxWidth: MAX_WIDTH }}>
                이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
            </p>
        </aside>
    );
}
