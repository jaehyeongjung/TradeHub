import type { Metadata } from "next";
import Link from "next/link";
import { stockTokens, stockTokensBySymbol } from "@/shared/lib/stock-tokens";
import { getAllTradfiRows, type TradfiRow } from "@/shared/lib/stock-tokens.server";
import { getUsdKrw } from "@/shared/lib/fx";
import { fmtUsd, formatKrw, fmtPrice, fmtCompactKrw as fmtCompactKrwShared } from "./format";
import { getMarketStatus } from "@/shared/lib/market-hours";
import { StocksFallbackGrid } from "./StocksFallbackGrid";
import { AdSenseUnit } from "@/shared/ui/AdSenseUnit";
import { CoupangBanner } from "@/shared/ui/CoupangBanner";

// 60초였을 때 종목 페이지들과 함께 Vercel Hobby 한도를 넘겼다. [slug]/page.tsx 참고.
export const revalidate = 300;
// 바이낸스는 미국 IP를 지역 차단한다. 서울 리전에서 실행해 시세 fetch가 막히지 않게 한다.
export const preferredRegion = "icn1";

const SITE = "https://www.tradehub.kr";

const TITLE = "삼전·하이닉스 24시간 실시간 가격 — 장 마감 후 야간 시세";

/** "7월 29일 11:24" (KST). 시세 페이지의 신선도 신호. */
function kstStamp(d: Date): string {
    const parts = new Intl.DateTimeFormat("ko-KR", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Seoul",
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("month")}월 ${get("day")}일 ${get("hour")}:${get("minute")}`;
}

const KEYWORDS = [
    "삼전 실시간주가",
    "삼전 실시간 가격",
    "삼성전자 토큰",
    "하이닉스 실시간가격",
    "SK하이닉스 야간",
    "주식 토큰",
    "토큰화 주식",
    "24시간 주식 거래",
    "야간 주가",
    "시간외 주가",
    "장 마감 후 주가",
    "새벽 주가 실시간",
];

export async function generateMetadata(): Promise<Metadata> {
    // 본문과 같은 fetch라 Next가 메모이즈한다 — 추가 호출이 아니다
    const [rows, usdKrw] = await Promise.all([getAllTradfiRows(), getUsdKrw()]);
    const bySymbol = new Map(rows.map((r) => [r.base, r]));

    // 검색 결과에 실제 숫자가 보이면 시세 질의에서 클릭률이 크게 오른다.
    // 설명 길이 제한이 있어 두 종목만 넣는다 — 늘리면 뒤가 잘린다.
    const highlights = ["SAMSUNG", "SKHYNIX"]
        .map((sym) => {
            const row = bySymbol.get(sym);
            if (!row) return null;
            const label = stockTokensBySymbol.get(sym)?.koreanName ?? sym;
            return `${label} ${fmtPrice(row.price, usdKrw)}`;
        })
        .filter((v): v is string => v !== null);

    const description = [
        highlights.length > 0
            ? `${kstStamp(new Date())} 기준 ${highlights.join(", ")}.`
            : null,
        "삼성전자·SK하이닉스의 24시간 실시간 가격을 원화로 확인하세요. KRX 정규장이 끝난 저녁과 새벽, 주말에도 가격이 계속 움직입니다. 미국 반도체 섹터가 움직이는 밤 시간대의 흐름을 다음 날 시초가 전에 미리 볼 수 있습니다.",
    ]
        .filter(Boolean)
        .join(" ");

    return {
        // 제목이 이미 길어 " | TradeHub" 접미사를 빼고 키워드를 살린다
        title: { absolute: TITLE },
        description,
        keywords: KEYWORDS,
        alternates: { canonical: `${SITE}/stocks` },
        openGraph: {
            title: `${TITLE} | TradeHub`,
            description,
            url: `${SITE}/stocks`,
            type: "website",
        },
        twitter: {
            card: "summary_large_image",
            title: `${TITLE} | TradeHub`,
            description,
        },
    };
}



/**
 * 모바일에서 4열 테이블은 가로 스크롤이 생겨 읽기 나쁘다.
 * 카드 한 장에 종목·가격·등락을 담고, 화면이 넓어지면 2~3열 그리드로 펼친다.
 */
function StockCard({ row, usdKrw }: { row: TradfiRow; usdKrw: number | null }) {
    const isUp = row.changePercent >= 0;
    const name = row.koreanName ?? row.base;
    const price = usdKrw === null ? fmtUsd(row.price) : formatKrw(row.price * usdKrw);

    const inner = (
        <>
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <div className="truncate text-body font-bold text-[var(--text-primary)]">{name}</div>
                    <div className="mt-0.5 text-caption text-[var(--text-muted)]">{row.base}</div>
                </div>
                <span
                    className={`shrink-0 rounded-chip px-1.5 py-0.5 text-caption font-bold tabular-nums ${
                        isUp
                            ? "text-[var(--color-up-text)] bg-[var(--color-up-muted)]"
                            : "text-[var(--color-down-text)] bg-[var(--color-down-muted)]"
                    }`}
                >
                    {isUp ? "+" : "−"}{Math.abs(row.changePercent).toFixed(2)}%
                </span>
            </div>

            <div className="mt-3 text-title3 font-extrabold tabular-nums tracking-[-0.02em] text-[var(--text-primary)]">
                {price}
            </div>
            <div className="mt-1 flex items-center justify-between text-caption text-[var(--text-muted)]">
                {usdKrw !== null && <span className="tabular-nums">{fmtUsd(row.price)}</span>}
                <span className="tabular-nums ml-auto">
                    거래 {fmtCompactKrwShared(row.quoteVolume, usdKrw)}
                </span>
            </div>
        </>
    );

    const cls = "block rounded-card bg-[var(--surface-card)] p-4 ring-1 ring-[var(--border-subtle)] transition-colors";

    return row.slug ? (
        <Link href={`/stocks/${row.slug}`} className={`${cls} hover:ring-[var(--border-strong)]`}>
            {inner}
        </Link>
    ) : (
        <div className={cls}>{inner}</div>
    );
}

function CardGrid({ rows, usdKrw }: { rows: TradfiRow[]; usdKrw: number | null }) {
    return (
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
            {rows.map((r) => (
                <StockCard key={r.symbol} row={r} usdKrw={usdKrw} />
            ))}
        </div>
    );
}

export default async function StocksHubPage() {
    const [rows, usdKrw] = await Promise.all([getAllTradfiRows(), getUsdKrw()]);
    const krStatus = getMarketStatus("KR");
    const usStatus = getMarketStatus("US");
    const now = new Date();
    const stamp = kstStamp(now);

    // 개별 페이지가 있는 종목만 카드로 보여준다. 예전에 이름만 바뀐 템플릿 페이지가
    // 24개 쌓여 애드센스 "가치가 별로 없는 콘텐츠" 지적을 받았으므로, 페이지 없는
    // 해외 종목(바이낸스 목록에만 있는 것)은 그대로 숨긴다.
    const korean = rows.filter((r) => r.isKorean);
    const overseas = rows.filter((r) => !r.isKorean && r.slug);

    // 시세 페이지는 "언제 기준 숫자인가"가 곧 품질이다
    const webPage = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: TITLE,
        url: `${SITE}/stocks`,
        inLanguage: "ko-KR",
        dateModified: now.toISOString(),
        isPartOf: { "@type": "WebSite", name: "TradeHub", url: SITE },
    };

    const itemList = {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "바이낸스 주식 토큰 실시간 가격",
        itemListElement: stockTokens.map((t, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: `${t.koreanName} 토큰`,
            url: `${SITE}/stocks/${t.slug}`,
        })),
    };

    const breadcrumb = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
            { "@type": "ListItem", position: 1, name: "홈", item: SITE },
            { "@type": "ListItem", position: 2, name: "주식 토큰", item: `${SITE}/stocks` },
        ],
    };

    return (
        <main className="mx-auto max-w-2xl px-4 sm:px-5 pt-4 pb-20 text-[var(--text-primary)]">
            {[webPage, itemList, breadcrumb].map((item, i) => (
                <script
                    key={i}
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
                />
            ))}

            <nav aria-label="breadcrumb" className="mb-5 text-footnote text-[var(--text-muted)]">
                <ol className="flex items-center gap-1.5">
                    <li><Link href="/" className="hover:text-[var(--text-secondary)] transition-colors">홈</Link></li>
                    <li aria-hidden>·</li>
                    <li className="text-[var(--text-tertiary)]">주식 토큰</li>
                </ol>
            </nav>

            <header>
                <h1 className="text-title1 font-extrabold tracking-[-0.02em] leading-tight">
                    주식 토큰 실시간 가격
                </h1>
                <p className="mt-3 text-body leading-[1.75] text-[var(--text-secondary)]">
                    바이낸스는 삼성전자·SK하이닉스 같은 개별 주식의 가격을 추종하는 무기한 선물을
                    상장해 두고 있습니다. 증시가 문을 닫아도 24시간 거래되기 때문에,{" "}
                    <strong className="text-[var(--text-primary)]">
                        장 마감 후와 주말에도 가격이 계속 움직입니다.
                    </strong>
                </p>
                <p className="mt-2 text-caption text-[var(--text-muted)]">
                    {stamp} 기준 시세로 페이지를 만들었고, 아래 목록은 5분마다 갱신됩니다.
                </p>

                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    {[krStatus, usStatus].map((s) => (
                        <div
                            key={s.marketName}
                            className="rounded-card bg-[var(--surface-card)] p-4 ring-1 ring-[var(--border-subtle)]"
                        >
                            <div className="flex items-center gap-2 text-label font-bold">
                                <span
                                    className={`w-2 h-2 rounded-full ${
                                        s.isOpen ? "bg-[var(--color-accent)]" : "bg-amber-400"
                                    }`}
                                />
                                {s.label}
                            </div>
                            <div className="mt-1 text-caption text-[var(--text-muted)]">
                                {s.marketName} · {s.hours}
                            </div>
                        </div>
                    ))}
                </div>
            </header>

            {/* 쿠팡 배너는 장 상태 카드 바로 아래 — 맨 아래 두면 거의 아무도 못 봤다.
                시세 표 위에 두되 헤더(제목·설명·장 상태)는 가리지 않는다. */}
            <CoupangBanner subId="stockshub" className="mt-10" />

            {/* 서버 fetch가 막혔을 때(배포 리전 지역 차단 등) 브라우저에서 직접 받아 채운다 */}
            {rows.length === 0 && <StocksFallbackGrid usdKrw={usdKrw} />}

            {korean.length > 0 && (
                <section className="mt-12">
                    <h2 className="text-lg font-bold tracking-tight">한국 주식 토큰</h2>
                    <p className="mt-1.5 text-label leading-relaxed text-[var(--text-tertiary)]">
                        한국거래소 정규장은 {krStatus.hours}입니다. 그 밖의 시간에도 아래 가격은
                        갱신됩니다.
                    </p>
                    <CardGrid rows={korean} usdKrw={usdKrw} />
                </section>
            )}

            {overseas.length > 0 && (
                <section className="mt-12">
                    <h2 className="text-lg font-bold tracking-tight">해외 주식·ETF 토큰</h2>
                    <p className="mt-1.5 text-label leading-relaxed text-[var(--text-tertiary)]">
                        미국 정규장은 {usStatus.hours}입니다. 한국 낮 시간과 주말에도 아래 가격은
                        갱신됩니다.
                    </p>
                    <CardGrid rows={overseas} usdKrw={usdKrw} />
                </section>
            )}

            <AdSenseUnit slot="7318540125" className="my-10" />


            <section className="mt-16">
                <h2 className="text-lg font-bold tracking-tight">
                    야간·시간외 주가는 어디서 보나요?
                </h2>
                <p className="mt-3 text-body leading-[1.75] text-[var(--text-secondary)]">
                    한국 주식은 정규장({krStatus.hours})이 끝나면 시간외 거래로 이어지지만 저녁
                    18시가 지나면 그날의 가격이 멈춥니다. 미국 주식은 프리마켓·애프터마켓이 있어도
                    한국 시간 낮에는 대부분 전일 종가만 남습니다. 정작 큰 뉴스는 그 공백 시간에
                    나옵니다.
                </p>
                <p className="mt-3 text-body leading-[1.75] text-[var(--text-secondary)]">
                    주식 토큰은 그 공백을 메우는 용도로 쓰입니다. 예를 들어{" "}
                    <Link href="/stocks/samsung" className="font-medium text-[var(--color-up-text)] hover:underline">
                        삼전 실시간 가격
                    </Link>
                    은 KRX가 닫힌 새벽에도 갱신되고, 엔비디아·마이크론 실적이 나오는 한국 새벽
                    시간대의 반응은{" "}
                    <Link href="/stocks/sk-hynix" className="font-medium text-[var(--color-up-text)] hover:underline">
                        하이닉스 실시간 가격
                    </Link>
                    에 가장 먼저 드러납니다.
                </p>
            </section>

            <section className="mt-16">
                <h2 className="text-lg font-bold tracking-tight">주식 토큰이란?</h2>
                <p className="mt-3 text-body leading-[1.75] text-[var(--text-secondary)]">
                    주식 토큰(토큰화 주식)은 실제 주식이 아니라, 주가를 기초자산으로 삼는 USDT 표시
                    무기한 선물입니다. 주식을 직접 보유하는 것이 아니므로 배당과 의결권이 없고,
                    포지션을 유지하는 동안 8시간마다 펀딩비를 주고받습니다. 대신 정규장 시간에
                    묶이지 않아 24시간 거래가 가능합니다.
                </p>
                <p className="mt-3 text-body leading-[1.75] text-[var(--text-secondary)]">
                    그래서 이 페이지의 가격은 해당 종목의 공식 시세나 정규장 종가가 아닙니다.
                    특히 장이 닫힌 시간에는 정규장 종가와 차이가 벌어질 수 있는데, 그 차이 자체가
                    &ldquo;마감 이후 나온 뉴스를 시장이 어떻게 받아들이고 있는가&rdquo;를 보여주는
                    참고 지표가 됩니다.
                </p>
            </section>

            <p className="mt-14 text-xs leading-relaxed text-[var(--text-muted)]">
                본 페이지의 시세는 바이낸스 선물 시장 데이터이며, 각 종목의 공식 주가가 아닙니다.
                무기한 선물은 레버리지와 청산 위험이 있는 고위험 파생상품이고 국가별로 거래가
                제한될 수 있습니다. 본 정보는 투자 권유가 아니며 투자 판단과 그 결과에 대한 책임은
                이용자 본인에게 있습니다.
            </p>
        </main>
    );
}
