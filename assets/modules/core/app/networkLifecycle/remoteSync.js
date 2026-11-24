import { CONFIG } from '../../../utils/config.js';
import { UIManager } from '../../UIManager.js';

const CROSS_TAB_CONFLICT_SNAPSHOT_KEY = 'lotto_pro_conflict_snapshot';
const CROSS_TAB_CONFLICT_VALUE_BUDGET = 1024 * 1024;

export const appNetworkLifecycleRemoteSyncMethods = {
    peekCrossTabConflictSnapshot() {
        try {
            if (typeof sessionStorage === 'undefined') return null;
            const raw = sessionStorage.getItem(CROSS_TAB_CONFLICT_SNAPSHOT_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || !parsed.at) return null;
            return parsed;
        } catch (_e) {
            return null;
        }
    },

    stashCrossTabConflictSnapshot(keys = []) {
        try {
            if (typeof sessionStorage === 'undefined' || typeof localStorage === 'undefined') return null;
            const normalizedKeys = [
                ...new Set((Array.isArray(keys) ? keys : []).map((key) => String(key || '').trim()).filter(Boolean))
            ];
            if (!normalizedKeys.length) return null;
            const values = {};
            let budget = CROSS_TAB_CONFLICT_VALUE_BUDGET;
            let truncated = false;
            normalizedKeys.forEach((key) => {
                let raw = null;
                try {
                    raw = localStorage.getItem(key);
                } catch (_e) {
                    // treat unreadable keys as absent
                }
                if (typeof raw !== 'string' || !raw) return;
                if (raw.length > budget) {
                    truncated = true;
                    return;
                }
                budget -= raw.length;
                values[key] = raw;
            });
            const snapshot = {
                at: new Date().toISOString(),
                keys: normalizedKeys,
                truncated,
                values
            };
            sessionStorage.setItem(CROSS_TAB_CONFLICT_SNAPSHOT_KEY, JSON.stringify(snapshot));
            return snapshot;
        } catch (_e) {
            return null;
        }
    },

    clearCrossTabConflictSnapshot() {
        try {
            if (typeof sessionStorage === 'undefined') return;
            sessionStorage.removeItem(CROSS_TAB_CONFLICT_SNAPSHOT_KEY);
        } catch (_e) {
            // ignore session storage failures
        }
        this.renderSettingsPanel?.();
    },

    async restoreCrossTabConflictSnapshot() {
        const snapshot = this.peekCrossTabConflictSnapshot?.();
        if (!snapshot || !Object.keys(snapshot?.values || {}).length) {
            UIManager.toast('되돌릴 임시 보관 데이터가 없어요.', 'info');
            return false;
        }
        const atText = snapshot.at ? ` (${snapshot.at})` : '';
        const confirmed =
            typeof UIManager.confirm === 'function'
                ? await UIManager.confirm({
                      title: '겹친 데이터 되돌리기',
                      message: [
                          '다른 탭에서 저장한 데이터를 덮어쓰기 전 상태로 되돌립니다.',
                          `보관 시각${atText} · ${snapshot.keys?.length || 0}개 항목`,
                          '',
                          '지금 화면의 데이터는 덮어써집니다. 계속할까요?'
                      ].join('\n'),
                      confirmText: '되돌리기',
                      cancelText: '취소'
                  })
                : true;
        if (!confirmed) return false;
        try {
            if (typeof localStorage === 'undefined') throw new Error('storage unavailable');
            Object.entries(snapshot.values).forEach(([key, raw]) => {
                localStorage.setItem(String(key), String(raw));
            });
        } catch (e) {
            console.warn('겹친 데이터 되돌리기 실패', e);
            UIManager.toast('되돌리기에 실패했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.', 'error');
            return false;
        }
        this.clearCrossTabConflictSnapshot();
        this.data.runWithBroadcastSuppressed?.(() => this.data.load());
        this.applyTheme();
        this.renderSettingsPanel?.();
        this.updateLatestWin?.();
        this.bindTargetDrawInputs?.();
        this._syncLoadedModulesFromState?.();
        await this.refreshCurrentRoute?.();
        if (this.currentRoute === 'data') {
            this.renderDataLists?.();
        }
        UIManager.toast('겹치기 전 다른 탭 데이터로 되돌렸습니다.', 'success');
        return true;
    },
    handleRemotePersistenceSync({ keys = [] } = {}) {
        const normalizedKeys = (Array.isArray(keys) ? keys : []).map((key) => String(key || '').trim()).filter(Boolean);
        if (!normalizedKeys.length) return;

        normalizedKeys.forEach((key) => this._remoteStateSyncKeys.add(key));
        if (this._remoteStateSyncTimer) return;

        this._remoteStateSyncTimer = setTimeout(() => {
            const pendingKeys = [...this._remoteStateSyncKeys];
            this._remoteStateSyncKeys.clear();
            this._remoteStateSyncTimer = null;
            void this._rehydrateAfterRemotePersistenceSync(pendingKeys);
        }, 80);
    },

    _syncLoadedModulesFromState() {
        this.generator?.applySavedStrategyPrefs?.();
        this.generator?.presetController?.render?.();
        this.ai?.applySavedStrategyPrefs?.();
        this.ai?.presetController?.render?.();
        this.ai?.renderModelGuide?.();
        this.backtest?.applySavedStrategyPrefs?.();
        this.backtest?.presetController?.render?.();
        this.pension720?.render?.();
    },

    async _rehydrateAfterRemotePersistenceSync(_keys = []) {
        const keySet = new Set(
            (Array.isArray(_keys) ? _keys : []).map((key) => String(key || '').trim()).filter(Boolean)
        );
        const hadPendingLocal = Boolean(this.data.hasPendingLocalPersistence?.());
        if (hadPendingLocal) {
            this.stashCrossTabConflictSnapshot?.(_keys);
            const flushed = this.data.flushPendingLocalPersistence?.();
            if (flushed === false) {
                console.warn('[persistence] 원격 저장소 동기화를 보류했습니다. 로컬 저장 실패 상태가 남아 있습니다.');
                UIManager.toast(
                    '다른 탭 변경을 반영하지 못했습니다. 로컬 저장 실패 상태를 확인한 뒤 백업을 권장합니다.',
                    'warning',
                    4000
                );
                return;
            }
        }
        this.data.runWithBroadcastSuppressed?.(() => this.data.load());
        if (keySet.has(CONFIG.KEYS.LOCAL_UPDATES)) {
            await this.data.fetchWinningStats?.({ notifyTicketSettle: false });
        }
        if (hadPendingLocal) {
            UIManager.toast(
                '다른 탭 변경과 로컬 미저장 변경이 겹쳤습니다. 덮어쓰기 전 다른 탭 데이터를 이번 세션에 임시 보관했어요. 설정의 「겹친 데이터 되돌리기」에서 확인할 수 있습니다.',
                'warning',
                6000
            );
            this.data.markSyncWarning?.(
                '다른 탭과 겹친 변경이 있어 덮어쓰기 전 데이터를 임시 보관했습니다. 설정의 「겹친 데이터 되돌리기」에서 되돌릴 수 있습니다.'
            );
        } else {
            UIManager.toast('다른 탭에서 저장한 데이터를 반영했습니다.', 'info', 2500);
        }
        this.applyTheme();
        this.renderSettingsPanel?.();
        this.updateLatestWin?.();
        this.bindTargetDrawInputs?.();
        this._syncLoadedModulesFromState?.();
        await this.refreshCurrentRoute?.();
        if (this.currentRoute === 'data') {
            this.renderDataLists?.();
        }
    }
};
