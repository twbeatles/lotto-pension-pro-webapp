// Endpoint registry consistency gate (no network).
//
// 동행복권 공식 주소가 바뀌면 `assets/modules/core/data/endpoints.js` 한 곳만
// 고치면 되는데, 누군가 런타임·프록시·스크립트에 URL을 하드코딩하면 그 전제가
// 깨집니다. 이 검사는 모든 소비자가 레지스트리 값을 쓰는지 import 기준으로
// 확인합니다. `npm run build`와 `npm run ci:verify`에서 실행됩니다.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
    ALLOWED_DHLOTTERY_PATH_PREFIXES,
    DHLOTTERY_HOSTNAME,
    DHLOTTERY_LOTTO_INTRO_URL,
    DHLOTTERY_ORIGIN,
    DHLOTTERY_QR_HOSTS,
    DHLOTTERY_WEB_ROOT,
    LOTTO_OFFICIAL_DRAW_API_URL,
    PENSION720_OFFICIAL_LIST_URL
} from '../assets/modules/core/data/endpoints.js';
import { dataSyncProviderMethods } from '../assets/modules/core/data/sync/providers.js';
import {
    buildPension720RemoteFetchCandidates,
    PENSION720_OFFICIAL_LIST_URL as REMOTE_FETCH_PENSION_URL
} from '../assets/modules/core/data/pension720/remoteFetch.js';
import { appNetworkLifecycleProbeMethods } from '../assets/modules/core/app/networkLifecycle/networkProbe.js';
import { qrScannerParserMethods } from '../assets/modules/features/qrScanner/parser.js';
import proxyWorker, {
    ALLOWED_DHLOTTERY_PATH_PREFIXES as WORKER_PATH_PREFIXES,
    isAllowedDhlotteryProxyPath
} from '../proxy/worker.js';

const failures = [];
const check = (ok, message) => {
    if (!ok) failures.push(message);
    console.log(`${ok ? '  [OK] ' : '  [FAIL] '} ${message}`);
};

// 1. Registry self-consistency -------------------------------------------
check(
    LOTTO_OFFICIAL_DRAW_API_URL.startsWith(DHLOTTERY_ORIGIN) &&
        PENSION720_OFFICIAL_LIST_URL.startsWith(DHLOTTERY_ORIGIN) &&
        DHLOTTERY_WEB_ROOT.startsWith(DHLOTTERY_ORIGIN) &&
        DHLOTTERY_LOTTO_INTRO_URL.startsWith(DHLOTTERY_ORIGIN),
    'all official URLs derive from DHLOTTERY_ORIGIN'
);

const baseDomain = DHLOTTERY_HOSTNAME.replace(/^www\./, '');
check(
    DHLOTTERY_QR_HOSTS.every(
        (host) => host === DHLOTTERY_HOSTNAME || host === baseDomain || host.endsWith(`.${baseDomain}`)
    ),
    `QR hosts stay within the registry domain (${baseDomain})`
);

check(
    [LOTTO_OFFICIAL_DRAW_API_URL, PENSION720_OFFICIAL_LIST_URL].every((url) =>
        ALLOWED_DHLOTTERY_PATH_PREFIXES.some((prefix) => new URL(url).pathname.includes(prefix))
    ),
    'proxy ?url= allowlist covers both official API paths'
);

// 2. Runtime consumers resolve to the registry -----------------------------
const builtIn = dataSyncProviderMethods.buildBuiltInSingleFetchUrls(1215);
check(
    builtIn.some((item) => item.label === '공식 API' && item.url === `${LOTTO_OFFICIAL_DRAW_API_URL}1215`),
    'lotto sync providers build the official URL from the registry'
);

check(
    REMOTE_FETCH_PENSION_URL === PENSION720_OFFICIAL_LIST_URL,
    'pension720 remoteFetch re-exports the registry list URL'
);

check(
    buildPension720RemoteFetchCandidates(null).some((item) => item.url === PENSION720_OFFICIAL_LIST_URL),
    'pension720 remote candidates include the registry list URL'
);

const probeTargets = appNetworkLifecycleProbeMethods.getNetworkProbeTargets.call({
    data: { resolveProxyConfig: () => null }
});
check(
    probeTargets.some((target) => target.url === DHLOTTERY_WEB_ROOT),
    'network probe targets the registry web root'
);

check(
    (() => {
        try {
            const games = qrScannerParserMethods.parseLottoQr('https://m.dhlottery.co.kr/?v=0861q010203040506');
            if (!Array.isArray(games) || !games.length) return false;
        } catch (_e) {
            return false;
        }
        try {
            qrScannerParserMethods.parseLottoQr('https://evil.dhlottery.co.kr/?v=0861q010203040506');
            return false;
        } catch (_e) {
            return true;
        }
    })(),
    'QR parser accepts registry hosts and rejects lookalike subdomains'
);

// 3. Proxy worker stays on the registry -------------------------------------
check(typeof proxyWorker?.fetch === 'function', 'proxy worker keeps its fetch entrypoint');
check(WORKER_PATH_PREFIXES === ALLOWED_DHLOTTERY_PATH_PREFIXES, 'proxy worker re-exports the registry path allowlist');
check(
    isAllowedDhlotteryProxyPath(new URL(LOTTO_OFFICIAL_DRAW_API_URL).pathname) &&
        isAllowedDhlotteryProxyPath(new URL(PENSION720_OFFICIAL_LIST_URL).pathname),
    'proxy ?url= allowlist admits both official API paths'
);

// 4. No hardcoded official origin outside the registry -----------------------
// Docs, smoke fixtures, and comments may quote URLs as examples; only these
// executable sources must import the registry instead of hardcoding.
const REGISTRY_CLIENTS = [
    'assets/modules/core/data/sync/providers.js',
    'assets/modules/core/data/pension720/remoteFetch.js',
    'assets/modules/core/app/networkLifecycle/networkProbe.js',
    'assets/modules/features/qrScanner/parser.js',
    'proxy/worker.js',
    'proxy/lib/cors.js',
    'scripts/audit_external_sites.mjs',
    'scripts/check_cors_relay_contract.mjs',
    'scripts/fetch_pension720_stats.mjs'
];

for (const relativePath of REGISTRY_CLIENTS) {
    const source = await readFile(resolve(relativePath), 'utf8');
    const importsRegistry =
        /from\s+['"][^'"]*endpoints\.js['"]/.test(source) || relativePath.endsWith('data/endpoints.js');
    const hardcodesOrigin = /https:\/\/www\.dhlottery\.co\.kr/.test(source);
    check(
        importsRegistry && !hardcodesOrigin,
        `${relativePath} imports the endpoint registry (no hardcoded official origin)`
    );
}

if (failures.length) {
    console.error(`\nendpoint registry check failed (${failures.length}):`);
    failures.forEach((message) => console.error(` - ${message}`));
    process.exitCode = 1;
} else {
    console.log('\nendpoint registry is consistent. 다음에는 endpoints.js 한 곳만 고치세요.');
}
