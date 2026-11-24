const SW_UPDATE_CHANNEL = 'lotto-sw-update';

function flushAppPersistenceBestEffort() {
    try {
        const data = typeof window !== 'undefined' ? window.app?.data : null;
        if (data?.flushPendingLocalPersistence) {
            data.flushPendingLocalPersistence();
            return;
        }
        if (data?.save) {
            data.save(true);
        }
    } catch (error) {
        console.warn('[pwa] pending persistence flush failed before update', error);
    }
}

function hasPendingAppPersistence() {
    try {
        return Boolean(window.app?.data?.hasPendingLocalPersistence?.());
    } catch (_e) {
        return false;
    }
}

const UPDATE_DEFER_POLL_MS = 5000;
const UPDATE_DEFER_MAX_ATTEMPTS = 36;

function hasPendingAppWork() {
    try {
        const app = typeof window !== 'undefined' ? window.app : null;
        if (!app) return false;
        if (app.data?.syncInFlightPromise) return true;
        const shared = app.strategyWorker || null;
        if (shared?.pending?.size) return true;
        const extraClients = [app.generator?.workerClient, app.ai?.workerClient, app.pension720?.workerClient];
        if (extraClients.some((client) => client && client !== shared && client.pending?.size)) return true;
        if (app.backtest?.isRunning) return true;
        return false;
    } catch (_e) {
        return false;
    }
}

export function registerPwaLifecycle() {
    const pwaState = {
        updateReady: false,
        checking: false
    };
    let registration = null;
    let waitingWorker = null;
    let reloadOnControllerChange = false;
    let updateToast = null;
    let deferredReloadTimer = 0;
    let deferredReloadAttempts = 0;
    let deferredReloadNotice = null;

    const clearDeferredReload = () => {
        if (deferredReloadTimer) {
            window.clearTimeout(deferredReloadTimer);
            deferredReloadTimer = 0;
        }
    };

    const hideDeferredReloadNotice = () => {
        deferredReloadNotice?.remove();
        deferredReloadNotice = null;
    };

    const showDeferredReloadNotice = (message) => {
        if (!deferredReloadNotice) {
            deferredReloadNotice = document.createElement('div');
            deferredReloadNotice.className = 'update-toast deferred-reload-notice';
            deferredReloadNotice.setAttribute('role', 'status');
            const text = document.createElement('span');
            text.className = 'deferred-reload-text';
            deferredReloadNotice.appendChild(text);
            document.body.appendChild(deferredReloadNotice);
        }
        const text = deferredReloadNotice.querySelector('.deferred-reload-text');
        if (text) text.textContent = message;
    };

    const reloadForUpdate = () => {
        clearDeferredReload();
        hideDeferredReloadNotice();
        if (hasPendingAppPersistence()) {
            flushAppPersistenceBestEffort();
        }
        window.location.reload();
    };

    const scheduleDeferredReload = () => {
        clearDeferredReload();
        deferredReloadAttempts = 0;
        showDeferredReloadNotice('다른 창에서 앱이 업데이트됐습니다. 진행 중인 작업이 끝나면 화면을 새로고침합니다.');
        const tick = () => {
            deferredReloadTimer = 0;
            deferredReloadAttempts += 1;
            if (!hasPendingAppWork() || deferredReloadAttempts >= UPDATE_DEFER_MAX_ATTEMPTS) {
                reloadForUpdate();
                return;
            }
            deferredReloadTimer = window.setTimeout(tick, UPDATE_DEFER_POLL_MS);
        };
        deferredReloadTimer = window.setTimeout(tick, UPDATE_DEFER_POLL_MS);
    };

    const getState = () => ({ ...pwaState });
    const dispatchState = () => {
        window.dispatchEvent(
            new CustomEvent('lotto:pwa-update-state', {
                detail: getState()
            })
        );
    };
    const setState = (next = {}) => {
        const changed = Object.entries(next).some(([key, value]) => pwaState[key] !== value);
        Object.assign(pwaState, next);
        if (changed) dispatchState();
    };
    const setUpdateReady = (worker) => {
        if (!worker) return;
        waitingWorker = worker;
        setState({ updateReady: true });
        showUpdateToast(worker);
    };

    window.lottoPwaUpdate = {
        async check() {
            if (!registration) return { updateReady: pwaState.updateReady };
            setState({ checking: true });
            try {
                await registration.update();
                if (registration.waiting) {
                    setUpdateReady(registration.waiting);
                }
            } catch (err) {
                console.warn('앱 업데이트 확인 실패:', err);
            } finally {
                setState({ checking: false });
            }
            return { updateReady: pwaState.updateReady };
        },
        apply() {
            const worker = waitingWorker || registration?.waiting;
            if (!worker) return false;
            if (hasPendingAppPersistence()) {
                flushAppPersistenceBestEffort();
            }
            reloadOnControllerChange = true;
            worker.postMessage({ action: 'skipWaiting' });
            return true;
        },
        getState
    };

    dispatchState();

    if (!('serviceWorker' in navigator)) return;

    let updateChannel = null;
    const channelClientId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
        if (typeof BroadcastChannel !== 'undefined') {
            updateChannel = new BroadcastChannel(SW_UPDATE_CHANNEL);
            updateChannel.addEventListener('message', (e) => {
                if (e.data?.type === 'SW_ACTIVATED' && e.data?.senderId !== channelClientId) {
                    if (hasPendingAppWork()) {
                        scheduleDeferredReload();
                        return;
                    }
                    reloadForUpdate();
                }
            });
        }
    } catch (_e) {
        updateChannel = null;
    }

    const showUpdateToast = (worker) => {
        if (!worker || updateToast) return;

        const toast = document.createElement('div');
        toast.className = 'update-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        toast.innerHTML = `
            <span>새 앱 버전이 준비되었습니다. 지금 적용하면 화면이 한 번 새로고침됩니다.</span>
            <button id="reloadBtn" type="button">업데이트</button>
            <button id="dismissBtn" type="button">닫기</button>
        `;
        document.body.appendChild(toast);
        updateToast = toast;

        const reloadBtn = toast.querySelector('#reloadBtn');
        const dismissBtn = toast.querySelector('#dismissBtn');
        if (reloadBtn) {
            reloadBtn.onclick = () => {
                window.lottoPwaUpdate.apply();
            };
        }
        if (dismissBtn) {
            dismissBtn.onclick = () => {
                updateToast?.remove();
                updateToast = null;
            };
        }
        worker.addEventListener('statechange', () => {
            if (worker.state === 'activating' || worker.state === 'activated' || worker.state === 'redundant') {
                updateToast?.remove();
                updateToast = null;
                if (worker.state === 'activated' || worker.state === 'redundant') {
                    setState({ updateReady: false });
                }
            }
        });
    };

    const registerSW = () => {
        navigator.serviceWorker
            .register('sw.js', { updateViaCache: 'none' })
            .then((reg) => {
                registration = reg;
                console.log('서비스워커 등록 완료:', reg.scope);
                if (reg.waiting && navigator.serviceWorker.controller) {
                    setUpdateReady(reg.waiting);
                }
                window.lottoPwaUpdate.check().catch(() => {});

                reg.addEventListener('updatefound', () => {
                    const newWorker = reg.installing;
                    if (!newWorker) return;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            setUpdateReady(newWorker);
                        }
                    });
                });
            })
            .catch((err) => console.log('서비스워커 등록 실패:', err));
    };

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing || !reloadOnControllerChange) return;
        refreshing = true;
        flushAppPersistenceBestEffort();
        try {
            updateChannel?.postMessage({ type: 'SW_ACTIVATED', senderId: channelClientId });
        } catch (_e) {
            // BroadcastChannel delivery is best-effort.
        }
        window.location.reload();
    });

    window.addEventListener('load', () => {
        if ('requestIdleCallback' in window) {
            window.requestIdleCallback(registerSW, { timeout: 1200 });
        } else {
            setTimeout(registerSW, 250);
        }
    });
}
