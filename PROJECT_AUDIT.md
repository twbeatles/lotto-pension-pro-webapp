# Project Audit

감사 일자: 2026-11-24
대상: `lotto-pension-pro-webapp` (로또·연금복권 프로)
방법: `README.md` / `claude.md`(CLAUDE.md) / `gemini.md` / `package.json` 검토 → CodeGraph(`codegraph explore`, 인덱스 375 files / 2,942 nodes / 6,867 edges, 감사 직전 `codegraph sync` 완료) 구조·호출 관계 분석 → grep·직접 열람·게이트 실행으로 보완·반증
코드 수정 없음. 감사 리포트만 작성.

> 선행 문서: `PROJECT_AUDIT.md`(2026-07-29, 기능 중심)와 `PROJECT_AUDIT_SCOPES.md`(비기능 스코프)의 후속 감사다.
> 전회 High-Risk 중 코드 수정으로 해결된 항목(H1 레거시 슬러그 게이트 실패, H2 정적 데이터 지연, H4 쿼리 프록시 fail-closed)은 본 감사에서 재검증했으며, 해결 확인된 것은 High-Risk에서 제외하고 하단에서만 언급한다.
>
> **후속 반영 (2026-11-24):** 본 문서의 개선 제안이 코드에 반영되었다. ISSUE-001(미확인 회차 정산 보류·재확인 + drift 회귀), ISSUE-002(충돌 스냅샷·되돌리기 + 동시성 회귀), ISSUE-003(SW reload 연기 + 회귀), 보완 갭(고아 campaignId 해제·대용량 import 조기 거부 + 회귀). `npm run build` 전체 게이트 통과를 확인했다.

---

## 1. Executive Summary

전체 위험도: **Medium**

| 영역                      | 평가                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------- |
| 아키텍처·영속화           | 양호. dirty 키 분리 flush, 크로스탭 재동기화, import 한도·정규화가 체계적               |
| 동기화 신뢰성             | 조건부 주의. 공식 직통 1순위이나 공식 장애 시 공개 중계로 내려감                        |
| 보안(XSS/CSV/페이로드/QR) | 양호. escape 계열·formula 보호·draw 정규화·QR allowlist·innerHTML allowlist 게ート 통과 |
| 현재 CI/로컬 게이트       | **통과 확인**. smoke·lint·신선도·베이스라인·엔드포인트 게이트 모두 exit 0               |
| Critical 데이터 파괴 경로 | 코드 근거상 **없음**. 덮어쓰기 전 백업, 삭제 전 확인, import 원자적 적용                |

### 가장 중요한 문제 3가지

1. **서드파티 CORS 중계 경유의 유효 형태 오데이터 수용 가능** (ISSUE-001, High/Likely) — 공식 직통 실패 상황에서 변조된 유효 회차가 `third_party` 출처로 저장·당첨판정에 사용될 수 있다.
2. **크로스탭 동시 편집 시 동일 키 덮어쓰기** (ISSUE-002, Medium/Likely) — 자체 dirty flush와 경고는 있으나 머지가 없어 마지막 로드가 이긴다.
3. **SW 업데이트 시 멀티탭 강제 reload로 진행 중 작업 유실** (ISSUE-003, Medium/Likely) — 저장 데이터는 flush되나 메모리의 워커 실행·미저장 입력은 사라진다.

### 데이터 손상/유실 가능성

영속 데이터 파괴 경로는 확인되지 않았다. 파괴적 흐름(가져오기 덮어쓰기·데이터 정리)은 확인 대화상자 + 사전 백업 다운로드 + 실패 시 중단으로 막혀 있고, smoke 회귀로 고정되어 있다. 잔류 리스크는 동시성(ISSUE-002)과 외부 데이터 신뢰(ISSUE-001)에 집중되어 있다.

### 가장 먼저 수정해야 할 영역

외부 동기화 데이터의 출처 검증(ISSUE-001) → 크로스탭 충돌 처리(ISSUE-002) → SW 업데이트 reload 정책(ISSUE-003) 순이다.

---

## 2. Project Understanding

### 2.1 목적

동행복권 **로또 6/45**·**연금복권720+** 통계 기반 번호 생성·추천·저장·당첨 확인·백업/복원 PWA. no-build 정적 SPA로 GitHub Pages에 배포된다. 모든 추천은 과거 통계 기반 참고용이다.

### 2.2 주요 entrypoint

`index.html` → `assets/modules/index.js` → `assets/modules/core/LottoApp.js`. 부트 워치도그 20초(`BOOT_WATCHDOG_MS`)가 첫 라우트 미시작 시 재시도 안내를 띄운다. `LottoApp.init()` 순서는 `UIManager.init` → `data.initCrossTabSync` → `data.load` → `ensureQueryProxyAcknowledged` → 라우트(`route('gen')`) → 정적/원격 데이터 로드 → 자동 동기화 예약이다.

### 2.3 핵심 모듈

| 계층          | 경로                                                                                        | 역할                                                              |
| ------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 상태/영속화   | `assets/modules/core/DataManager.js` + `data/persistence/*`, `data/records/*`               | load/save, dirty 키 flush, cross-tab, proxy 설정                  |
| 동기화        | `data/sync/orchestrator/*`, `range/*`, `builtinProviders.js`, `data/endpoints.js`           | 정적 JSON + 공식/프록시/CORS 중계, 단일 비행·runId·Abort          |
| 연금복권      | `data/pension720/*`, `Pension720Engine` + `pension720Engine/`, `features/pension720/*`      | 통계·원격·티켓·캠페인·당첨 확인·CSV                               |
| 연산 오프로드 | `strategyWorkerClient/client.js` → `assets/strategy.worker.js`, `assets/backtest.worker.js` | GENERATE/RECOMMEND 직렬 디스패치·타임아웃·재시도, 메인스레드 폴백 |
| 당첨 확인     | `features/check/*`, `features/qrScanner/*`, `data/analytics/ticketSettlement.js`            | 저장 번호 정산, QR 파싱·주입, 전체 회차 비교                      |
| 데이터 I/O    | `features/dataio/*`, `utils/backup/*`                                                       | 백업 v1–v5, merge/overwrite 미리보기·확정, 파괴 전 백업           |
| 프록시(선택)  | `proxy/worker.js` + `proxy/lib/`                                                            | Cloudflare Worker CORS 우회, Origin allowlist, 미래 회차 캡       |
| 검증          | `scripts/smoke/*`, freshness/official/endpoint 체크                                         | 회귀·신선도·베이스라인·엔드포인트 게이트                          |

### 2.4 데이터 저장 방식

사용자 데이터는 **localStorage** 다키 분할(`CONFIG.KEYS`의 `lotto_pro_*` — 하위 호환을 위해 기존 키명 유지) + dirty 키별 flush(`save(true)` 즉시 기록은 pagehide·visibility hidden·워커 실행 전에도 사용). 임시 결과는 sessionStorage(`lotto_pro_temp_results_state`). 당첨 통계는 번들 JSON(`data/winning_stats.json` 최신 1251회·1250행·누락 `[146]`, `data/pension720_stats.json` 최신 342회 `2026-11-19` `4조 051131`/보너스 `857332` — 감사 당일 실측 일치) + 런타임 localUpdates 병합 + 연금 공식 캐시(`lotto_pro_pension720_stats_cache_v1`).

외부 의존성은 동행복권 공식 2종(`lt645/selectPstLt645Info.do`, `pt720/selectPstPt720WnList.do`), 공개 CORS 중계(`corsproxy.io`·`CodeTabs`, 폴백 전용), 선택 배포 Cloudflare Worker다. 런타임 벤더는 `assets/vendor/`에 로컬화되어 CDN 의존이 없다.

### 2.5 핵심 실행 흐름

```text
번호 생성: Generator 입력 → 조건 검증 → 빈 데이터 가드 → StrategyWorkerClient.post(GENERATE, 직렬 _dispatchChain)
  → 타임아웃/재시도/메인스레드 폴백 → addTicket(정규화·키 중복 병합·정산·markDirty+save) → 토스트
당첨 확인(QR): 스캔 → parseLottoQr(호스트 allowlist·v 파라미터·12자리 게임) → route('check')
  → setScannedNumbers(6개 unique 재검증) → rankTicket 비교 → 축하 효과(1~5등·동작 줄이기 존중)
동기화: data.load → fetchWinningStats(정적+localUpdates 병합·보존·health 게이트) → reconcileTicketChecks(정산·알림)
  → fetchLatestFromAPI(단일 비행·runId·지점별 Abort) → 단건/구간 수집 → normalizeDrawItem → setLocalUpdates(미래 회차 폐기)
백업/복원: export(용량 경고) → import(32MB·in-flight 가드 → v1–v5 정규화 → 미리보기 → confirm → 덮어쓰기 전 백업 → 원자 적용 → markAllDirty+save)
연금복권: 정적 → 공식 캐시 → 원격 후보(공식→중계) → health(source 표기) → 티켓/캠페인/목표회차 인식 확인 → CSV(formula 보호)
```

---

## 3. Audit Coverage & Limitations

### 실제 확인한 주요 모듈

CodeGraph explore 7회 + 직접 열람: 부트(`index.js`, `lottoApp/init.js`), 영속화(`persistence/storage/crossTab.js`, `proxy.js`, `localUpdates/sanitize.js`), 동기화(`orchestrator/fetchLatestApi.js`, `fetchWinningStats.js`, `sync/health.js`, `range/fetchSingle.js`, `range/chunked.js`, `http.js`, `providers.js`, `builtinProviders.js`, `dataSource.js`, `data/endpoints.js`), 워커(`strategyWorkerClient/client.js`, `features/ai/rendering/run/workerExecution.js`), 생성(`generator/actions/generate.js`·`campaign.js`), 확인(`check/events.js`, `check/results/allDraws.js`, `qrScanner/*`), 정산(`records/tickets/settle.js`·`crud.js`·`normalize/*`, `analytics/ticketSettlement.js`·`freshness.js`·`notifications.js`), 백업(`dataio/importFlow.js`·`importPayload.js`·`normalizers.js`, `utils/backup/*`, `utils/csv.js`), 연금(`pension720/stats.js`·`remoteFetch.js`·`check/methods.js`, `features/pension720/checks.js`·`tickets.js`), 설정(`settings/panel/syncSection.js`·`themeSection.js`, `app/settings/notifications.js`, `networkLifecycle/*`), 프록시(`proxy/worker.js`, `proxy/lib/*`), SW(`sw.js`, `bootstrap/pwa.js`).

### CodeGraph로 분석한 호출 관계

`route`/`runAutoSync`·`fetchLatestFromAPI` 단일 비행·`StrategyWorkerClient.post` 직렬 체인(7 호출자)·`normalizeBackupPayload`(18 호출자)·`parseLottoQr`→`setScannedNumbers`→`CheckModule`·`fetchPension720Stats` 캐시/원격 분기·`mergeRemoteDataHealth` 등 caller/callee와 영향 모듈을 확인했다.

### 실행한 테스트

`node scripts/smoke/smoke.mjs` 통과(DONE, exit 0), `check_static_data_freshness`(behind 0), `fetch_pension720_stats --check`(342회 일치), `update_docs_data_baseline --check`(changed []), `check:endpoints`(일관성 OK), `lint`·`check:utf8-korean`·`check:innerhtml-escape`·`check:asset-versions`(v33/v23) 모두 exit 0. 온라인 공식 API 실측도 병행(로또 1251·연금 342, ACAO 오리진 반영 확인). Playwright 브라우저 스위트는 실행하지 않았다(환경·시간 제약).

### 확인하지 못한 환경/외부 서비스

실제 모바일 브라우저, 다중 탭 실사용 타이밍, 동행복권 공식 장애·응답 변조 상황, 공개 중계 장시간 장애, File System Access 미지원 브라우저의 백업 폴백, 32MB급 대용량 import의 저사양 기기 거동.

### 분석상 한계

CodeGraph는 정적 호출 그래프 기준이라 동적 디스패치(`ensureModule` lazy load, `postMessage` 워커 내부분기)와 런타임 타이밍 race는 grep·코드 열람으로만 보완했다. 본 리포트의 Confirmed는 코드 흐름 또는 실행한 게이트로 확인된 것에 한정한다.

---

## 4. High-Risk Issues

### [ISSUE-001] 서드파티 CORS 중계 경유의 유효 형태 오데이터 수용 가능

- **위치:** `assets/modules/core/data/sync/range/fetchSingle.js`(`fetchOneDraw`), `assets/modules/core/data/sync/lottoPayloadCore.js`(`normalizeDrawItem`), `assets/modules/core/data/pension720/stats.js`(`fetchPension720OfficialRemote`)
- **우선순위:** High
- **신뢰도:** Likely
- **문제:** 동기화 후보(공식 직통 → `corsproxy.io` → `CodeTabs`)를 순서대로 시도해 첫 성공을 채택한다. `normalizeDrawItem`은 번호 6개·범위·보너스 중복·날짜 형식만 검증하고 출처 진위(서명·다중 출처 대조)는 검증하지 않는다. 따라서 공식 직통이 실패하는 상황에서 중계가 유효 형태의 잘못된 회차를 반환하면 `third_party` 출처로 저장·당첨 정산·알림까지 이어진다.
- **발생 조건:** (a) 공식 직통 실패(공식 장애·사내망 차단·일시적 CORS 변경) + (b) 중계 응답 변조 또는 중계 캐시 오염이 겹칠 때. 두 조건이 동시에 필요하다.
- **영향:** 잘못된 당첨 번호 저장, 구매 번호 오판정(당첨 누락 또는 오당첨 축하), 정산 알림 오발송. UI에 `공개 CORS 중계 경유` 토스트·출처 표기가 있어 인지는 가능하나 데이터 자체는 오염된다.
- **근거:** `fetchOneDraw`의 `for (const candidate of candidates)` 첫 성공 반환 구조, `extractSingleDrawFromPayload`의 형태 검증 한계, pension720 원격도 동일 패턴(`fetchPension720OfficialRemote` 첫 성공 채택). 감사 당일 실측에서 공식 직통은 ACAO를 반영해 정상이므로 현재 평상시 경로는 안전하다.
- **반증 확인:** 상위 보호로 (1) 공식 직통 1순위 + `includeDirectOfficial:false` relay-only probe 분리, (2) 커스텀 프록시 우선, (3) `SYNC_THIRD_PARTY_PROVIDER`/`SYNC_FETCH_ONE_INVALID_PAYLOAD` 로그와 설정 경고, (4) 미래 회차 폐기(`sanitizeLocalUpdates`, Worker `maxDrawNo`)가 있다. 그러나 이들은 형태(Form) 검증·출처 표시이지 진위 검증이 아니라서, 유효 형태의 오데이터는 막지 못한다.
- **호출/영향 범위:** caller `fetchMissingDraws`·`fetchRangeChunkedFromProxy`·`fetchLatestFromAPI` → callee 정규화·health·`reconcileTicketChecks`·`notifyTicketSettlement`·연금 확인 렌더. 영향 모듈은 저장 번호 정산·체크 탭·연금 확인·알림 전체.
- **권장 수정 방향:** (1) 중계 출처 데이터에 `unverified` 표식을 달고 당첨 정산·축하 효과를 보류하거나 재확인 동선을 두기, (2) 복수 출처 일치(공식 직통 vs 중계) 또는 공식 재시도 후 확정, (3) 급격한 점프(최신 대비 불연속 회차·당첨 번호 전면 교체) 경고.
- **필요한 회귀 테스트:** 공식 500 + 중계가 최신 회차와 다른 유효 번호 반환 시나리오에서 저장·정산이 보류/경고되는지 검증하는 smoke 케이스(현재 `payload.mjs`의 invalid-shape 회귀를 유효-shape-drift 케이스로 확장).

### [ISSUE-002] 크로스탭 동시 편집 시 동일 키 덮어쓰기

- **위치:** `assets/modules/core/app/networkLifecycle/remoteSync.js`(`_rehydrateAfterRemotePersistenceSync`), `assets/modules/core/data/persistence/storage/crossTab.js`
- **우선순위:** Medium
- **신뢰도:** Likely
- **문제:** 원격 탭 변경 수신 시 자가 dirty flush 후 `data.load()`로 저장소 전체를 다시 읽는다. 머지가 없어 두 탭이 같은 키(예: `ticketBook`)를 각자 변경·저장하면 마지막에 로드한 탭 기준으로 한쪽 변경이 사라진다. 경고 토스트는 있으나 충돌 내역·복구 동선은 없다.
- **발생 조건:** 두 탭에서 같은 저장 키를 80ms 디바운스 창을 벗어나 엇갈리게 변경·저장할 때. 멀티탭 사용이 드물어 현실 빈도는 낮다.
- **영향:** 구매 번호·즐겨찾기 등 한쪽 탭의 추가분이 조용히 소실. 파괴적 가져오기/정리와 달리 사전 백업이 없어 복구가 어렵다.
- **근거:** `_rehydrateAfterRemotePersistenceSync`의 `runWithBroadcastSuppressed(() => this.data.load())` 전체 교체 구조, 키 단위 머지 로직 부재. 동일 키 동시 편집이 아닌 경우(서로 다른 키)는 dirty 키 분리 저장으로 보호된다.
- **반증 확인:** (1) 자가 dirty 우선 flush + 실패 시 동기화 보류(`flushed === false` 분기), (2) 겹침 시 명시적 경고 토스트, (3) BroadcastChannel + storage 이중 수신, (4) 파괴적 흐름의 사전 백업. 그러나 동일 키 충돌 자체를 방지·병합하지는 못한다.
- **호출/영향 범위:** caller `crossTab.js` message/storage 핸들러 → callee `load`·`fetchWinningStats`·`renderDataLists`·`refreshCurrentRoute`. 영향 모듈은 전 탭 렌더와 저장 상태 전체.
- **권장 수정 방향:** (1) 동일 키 충돌 시 자동 load 대신 충돌 안내 + 수동 새로고침 선택, (2) 티켓 단위 append 머지(키 중복은 `buildTicketKey`로 이미 병합 가능), (3) 충돌분 로컬 스냅샷을 sessionStorage에 임시 보관.
- **필요한 회귀 테스트:** 두 DataManager 인스턴스로 같은 키를 엇갈리게 저장한 뒤 양쪽 항목이 모두 보존되는지(또는 충돌 경고가 뜨는지) 검증하는 Node 수준 동시성 smoke.

### [ISSUE-003] SW 업데이트 시 멀티탭 강제 reload로 진행 중 작업 유실

- **위치:** `assets/modules/bootstrap/pwa.js`(94–101행 `SW_ACTIVATED` 수신, 171–181행 `controllerchange`), `sw.js`
- **우선순위:** Medium
- **신뢰도:** Likely
- **문제:** 한 탭에서 업데이트를 적용하면 다른 탭들은 `SW_ACTIVATED` 수신 즉시 `window.location.reload()` 한다. 저장 데이터는 `flushAppPersistenceBestEffort`로 보호되지만, 메모리의 워커 실행(생성·추천·백테스트)·미저장 입력·모달 상태는 사라진다.
- **발생 조건:** 새 버전 배포 후 여러 탭을 열어 둔 상태에서 한 탭이 업데이트를 적용할 때. 배포 주기(주간 데이터 갱신)와 겹치면 노출된다.
- **영향:** 진행 중이던 번호 생성·추천 결과가 유실되어 재실행 필요. 저장된 번호·설정은 안전하므로 데이터 손실은 아니다.
- **근거:** pwa.js 99행·180행의 무조건 reload, 업데이트 적용 탭도 `controllerchange`에서 사용자 승인 후 reload. SCOPES W2와 동일 지적의 잔류분으로, dirty flush 보강(claude.md 97행) 이후에도 메모리 내 작업 보호는 없다.
- **반증 확인:** (1) reload 전 영속화 flush, (2) 업데이트 토스트의 명시적 적용/닫기 선택(적용 탭), (3) 임시 결과의 sessionStorage 보관(동일 탭 reload 시 일부 복원 가능). 그러나 타 탭 강제 reload는 회피 수단이 없다.
- **호출/영향 범위:** caller SW `skipWaiting`/activate → callee 전 탭 reload → `bindPersistenceEvents` pagehide flush. 영향 모듈은 실행 중 워커 클라이언트와 모든 입력 폼.
- **권장 수정 방향:** (1) 워커 실행 중·dirty 입력이 있는 탭은 reload 연기 + 확인 토스트, (2) 진행 중 작업이 끝나면 자동 reload, (3) reload 전 `save(true)`를 명시 호출하도록 `flushAppPersistenceBestEffort` 경로 감사.
- **필요한 회귀 테스트:** 워커 실행 중 `SW_ACTIVATED` 수신 시 reload가 연기되고 작업 완료 후 reload되는지 검증하는 브라우저(Playwright) 테스트. 현재 smoke는 정적 소스 매칭 수준이다.

---

## 5. Potential Functional Gaps

- **가져오기 시 고아 `campaignId` 참조 검증 부재** (Likely Gap): `normalizeTicketEntry`가 `campaignId`를 문자열 trim만 하고(`records/normalize/tickets.js` 20–21행) 해당 캠페인의 존재를 확인하지 않는다. 무효한 캠페인과 함께 들어온 티켓은 묶음 그룹핑에서 고아가 될 수 있다. 영향은 표시 범위로 보이며 데이터 파괴는 아니다. 렌더 경로의 고아 처리까지는 이번 감사에서 전수 추적하지 않았다.
- **32MB import의 저사양 기기 메모리 피크** (추정): `file.text()` + `JSON.parse`가 수백 MB 피크를 만들 수 있다. `applyPreparedImport` 이전 크래시는 상태 무결성에 영향이 없으므로 복구 가능 문제로 본다. 저사양 실측 없이는 확정하지 않는다.
- **공식 직통이 막힌 네트워크에서의 신뢰도 안내** (추정): 사내망 등에서 공식이 막히면 중계 전용으로 동작하고 출처 표기는 되나, ISSUE-001의 잔류 리스크가 상시화된다. 별도 차단 감지·안내는 없다.
- **전회 잔류(구조):** precache 330 항목 규모, 추천/백테스트 모바일 비용, 프록시 rate-limit·Origin 기본값은 `PROJECT_AUDIT_SCOPES.md` 3단계 미착수 항목으로 남아 있다. 기능 감사가 아니므로 본 문서에서는 재평가하지 않는다.

## 6. Documentation Mismatches

없음(확인된 불일치 없음). 대조 결과:

- `README.md` 백업/복원·QR·PWA·데이터 연결 주소 설명이 구현과 일치한다.
- `claude.md` 베이스라인(로또 1251·1250행·`[146]`, 연금 342·`2026-11-19`·`4조 051131`/`857332`, SW `v33`, 워커 `v23`)이 실측 파일·코드와 일치한다(`update_docs_data_baseline --check` 통과, exit 0).
- `gemini.md` 캐시 `v33`·최신 회차·워커 `v23` 표기가 코드와 일치한다.
- `proxy/README.md`의 기본 동기화 설명(공식 직통 1순위)이 현재 구현·실측과 일치한다.
- `PROJECT_AUDIT_SCOPES.md`의 `CACHE_VERSION = 'v31'` 언급은 감사 당시 스냅샷 값으로, 현재(`v33`)와 다르나 문서 자체가 당시 스냅샷임을 명시하고 있어 불일치로 보지 않는다.

## 7. Recommended Fix Plan

### Phase 1 — Immediate

- ISSUE-001: 중계 출처 데이터 정산 보류/재확인 동선 + 유효-shape-drift smoke 회귀. 데이터 무결성 직결이므로 최우선.
- ISSUE-002: 동일 키 충돌 시 자동 load 대신 경고 + 수동 새로고침(또는 append 머지). 저장 데이터 소실 방지.
- 전회 H1/H2/H4는 해결 확인됨. 추가 즉시 조치는 없다.

### Phase 2 — Stability

- ISSUE-003: SW reload 연기(워커 실행 중·dirty 입력) + 완료 후 자동 reload.
- 가져오기 고아 `campaignId` 참조 정리(무효 캠페인 참조 티켓의 표시·정리 정책).
- 32MB import의 스트리밍/청크 파싱 검토(저사양 추정 리스크 완화).

### Phase 3 — Structural

- 동기화 출처 신뢰 모델 정리(공식/프록시/중계의 검증 수준을 타입으로 명시, `REMOTE_DATA_SOURCE` 확장).
- 크로스탭 충돌 스냅샷 보관 + Playwright 멀티탭 동시성 테스트 도입(현재 smoke는 Node 단일 인스턴스 중심).
- SCOPES 3단계(precache 분리·IndexedDB·자체 프록시 기본값)와 연계 검토.

실제 코드는 수정하지 않는다.

---

## 8. Test Recommendations

- **ISSUE-001 (Integration/Regression):** `DataManager`에 공식 500 + 중계 유효-상이 번호 스텁을 주입하고 `fetchOneDraw`→저장→`reconcileTicketChecks`까지 실행. 기대 결과: 중계 데이터 저장 보류 또는 `unverified` 표식 + 정산 미반영. 현재 `sync/payload.mjs`의 invalid-shape 회귀 옆에 유효-shape-drift 케이스로 추가.
- **ISSUE-002 (Concurrency):** 동일 키(`ticketBook`)를 가진 두 DataManager가 메모리 스토리지에서 엇갈리게 저장·수신할 때 양쪽 항목 보존 또는 충돌 경고 발생을 검증. 기대 결과: 조용한 소실 없음.
- **ISSUE-003 (E2E/Platform):** Playwright 2 컨텍스트에서 워커 실행 중 SW 업데이트 적용 시, 실행 탭 reload 연기 → 완료 후 reload를 검증. 기대 결과: 진행 중 작업 미유실(또는 명시적 확인 후 reload).
- **핵심 흐름 E2E (Playwright):** (1) 생성→저장→최신 회차 정산: 조건 입력 후 티켓 저장, 모의 당첨 데이터로 1~5등·낙첨 판정 확인. (2) QR→확인: `m.`·apex·`/qr.do`·`q/m/n/s`·lookalike 거부 케이스(스모크에 일부 존재, 브라우저 카메라 경로 미검증). (3) 백업→복원: v4/v5 파일의 merge/overwrite, 덮어쓰기 전 백업 생성, 32MB 초과 거부, import 중 중복 실행 가드.
- **Unit:** `normalizeDrawItem`(중복·보너스 겹침·날짜) — 이미 smoke에 있으나 유효-shape 변조(번호 전면 교체) 케이스 추가. `normalizeNumbers`(중복 제거·6개 강제) — 저장 티켓의 `rankTicket` 과다 적중 방지와 연결. `estimateLatestDrawKST` 경계(토 20:35+30분) — 이미 회귀 존재, 유지.
- **Regression:** `check:endpoints`·`check:docs-data-baseline`·`check:asset-versions`는 통과 유지. 베이스라인 변경 시 smoke의 `latestWin`·`docs-data-baseline` 회귀가 함께 갱신되어야 함을 릴리스 체크리스트에 명시.
- **Platform-specific:** iOS Safari(PWA·File System Access 폴백·알림 미지원 표시), 저사양 Android(워커 타임아웃→메인스레드 폴백 체감), 오프라인 최초 진입(precache 실패 허용 시 핵심 탭 동작 여부).

## 9. Final Assessment

| 항목                      | 평가       | 근거                                                                                        |
| ------------------------- | ---------- | ------------------------------------------------------------------------------------------- |
| Functional Correctness    | Acceptable | 핵심 흐름(생성·확인·정산·백업·연금) 검증됨. 잔류는 외부 신뢰(001)·동시성(002) 조건부 문제   |
| Runtime Stability         | Acceptable | 단일 비행·직렬 디스패치·타임아웃·폴백·부트 워치도그 완비. 멀티탭 reload(003)가 감점         |
| Data Integrity            | Acceptable | 정규화·한도·사전 백업·health 게이트 견고. 중계 오데이터(001)가 감점                         |
| Error Resilience          | Good       | preserve-기존·local-only 하강 방지·fail-closed 프록시·빈 데이터 가드가 코드·게이트로 확인됨 |
| Cross-platform Robustness | Needs Work | Playwright 스위트 미실행, 저사양·iOS 폴백·멀티탭 실측 부재                                  |
| Test Confidence           | Good       | smoke 전수 통과 + 6종 게이트 exit 0. 다만 브라우저·동시성 커버리지는 Node 중심              |

**실제로 먼저 수정할 문제 3개:**

1. **ISSUE-001 중계 오데이터 수용** — 데이터 무결성 직결, 유일한 High.
2. **ISSUE-002 크로스탭 동일 키 덮어쓰기** — 저장 데이터 소실 가능, 복구 동선 없음.
3. **ISSUE-003 SW 멀티탭 강제 reload** — 배포 때마다 재현 가능한 진행 중 작업 유실.

> 전회(2026-07-29) High-Risk 중 해결 확인: H1(레거시 슬러그 게이트 실패 — smoke 통과로 해소), H2(정적 데이터 2회 지연 — 현재 behind 0으로 해소), H4(쿼리 프록시 자동 승인 — `proxy.js` 124–135행 fail-closed + smoke `runQueryProxyConfirmFailClosedRegression` 통과로 해소). H3(중계 의존)·H5(크로스탭)는 본 감사에서 ISSUE-001·002로 좁혀 재정의했다.
