// Canonical registry of third-party website endpoints used by the app.
//
// 동행복권(dhlottery.co.kr) 공식 주소가 바뀌면 이 파일만 고치면 앱·프록시·CI
// 스크립트가 함께 따라갑니다. 런타임 코드는 아래 상수를 직접 하드코딩하지
// 말고 이 레지스트리에서 import 해서 쓰세요. (문서·스모크 픽스처의 예시
// 문자열은 검증 대상이라 그대로 둡니다.)
//
// Keep this module side-effect free and DOM-free so Node scripts and the
// Cloudflare Worker can import it.

export const DHLOTTERY_ORIGIN = 'https://www.dhlottery.co.kr';

/** Host check for the `?url=` passthrough (derived, not duplicated). */
export const DHLOTTERY_HOSTNAME = new URL(DHLOTTERY_ORIGIN).hostname;

/** Browser network-probe target + default Worker Referer base. */
export const DHLOTTERY_WEB_ROOT = `${DHLOTTERY_ORIGIN}/`;

/** Worker upstream Referer for Lotto 6/45 official JSON. */
export const DHLOTTERY_LOTTO_INTRO_URL = `${DHLOTTERY_ORIGIN}/lt645/intro`;

/** Per-draw Lotto 6/45 official JSON. Append a draw number. */
export const LOTTO_OFFICIAL_DRAW_API_URL = `${DHLOTTERY_ORIGIN}/lt645/selectPstLt645Info.do?srchLtEpsd=`;

/** Pension720+ official winning-list JSON. */
export const PENSION720_OFFICIAL_LIST_URL = `${DHLOTTERY_ORIGIN}/pt720/selectPstPt720WnList.do`;

/**
 * Paper-ticket QR hosts printed on official Donghaeng Lottery tickets.
 * Lookalike subdomains (e.g. `evil.dhlottery.co.kr`) must stay rejected.
 */
export const DHLOTTERY_QR_HOSTS = Object.freeze(['m.dhlottery.co.kr', 'www.dhlottery.co.kr', 'dhlottery.co.kr']);

/** `?url=` passthrough allowlist: same host, official data paths only. */
export const ALLOWED_DHLOTTERY_PATH_PREFIXES = Object.freeze(['/lt645/', '/pt720/']);
