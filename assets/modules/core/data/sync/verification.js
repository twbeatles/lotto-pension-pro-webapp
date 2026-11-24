import { REMOTE_DATA_SOURCE } from '../dataSource.js';

/** Draw numbers fetched only via public CORS relays stay unverified until re-confirmed. */
const MAX_UNVERIFIED_DRAWNOS = 200;

export const dataSyncVerificationMethods = {
    getUnverifiedDrawNos() {
        const raw = this.state?.syncMeta?.unverifiedDrawNos;
        if (!Array.isArray(raw)) return [];
        return [
            ...new Set(
                raw
                    .map((value) => Math.floor(Number(value || 0)))
                    .filter((value) => Number.isInteger(value) && value > 0)
            )
        ].sort((a, b) => a - b);
    },

    isDrawUnverified(drawNo) {
        const target = Math.floor(Number(drawNo || 0));
        if (!Number.isInteger(target) || target <= 0) return false;
        return this.getUnverifiedDrawNos().includes(target);
    },

    markDrawsUnverified(drawNos = []) {
        const next = new Set(this.getUnverifiedDrawNos());
        (Array.isArray(drawNos) ? drawNos : [])
            .map((value) => Math.floor(Number(value || 0)))
            .filter((value) => Number.isInteger(value) && value > 0)
            .forEach((value) => next.add(value));
        const trimmed = [...next].sort((a, b) => a - b).slice(-MAX_UNVERIFIED_DRAWNOS);
        return this.setSyncMeta({ unverifiedDrawNos: trimmed });
    },

    markDrawsVerified(drawNos = []) {
        const drop = new Set(
            (Array.isArray(drawNos) ? drawNos : [])
                .map((value) => Math.floor(Number(value || 0)))
                .filter((value) => Number.isInteger(value) && value > 0)
        );
        if (!drop.size) return this.state?.syncMeta || this.getDefaultSyncMeta();
        const next = this.getUnverifiedDrawNos().filter((value) => !drop.has(value));
        return this.setSyncMeta({ unverifiedDrawNos: next });
    },

    clearUnverifiedDraws() {
        return this.setSyncMeta({ unverifiedDrawNos: [] });
    },

    isTrustedFetchSource(source = '') {
        return (
            source === REMOTE_DATA_SOURCE.OFFICIAL ||
            source === REMOTE_DATA_SOURCE.OFFICIAL_CACHE ||
            source === REMOTE_DATA_SOURCE.CUSTOM_PROXY ||
            source === REMOTE_DATA_SOURCE.STATIC
        );
    },

    sameDrawNumbers(left, right) {
        const leftNums = Array.isArray(left?.numbers) ? left.numbers.map(Number) : [];
        const rightNums = Array.isArray(right?.numbers) ? right.numbers.map(Number) : [];
        return (
            Number(left?.draw_no) === Number(right?.draw_no) &&
            leftNums.length === rightNums.length &&
            leftNums.every((value, index) => value === rightNums[index]) &&
            Number(left?.bonus) === Number(right?.bonus)
        );
    },

    detectDrawConflicts(existingItems = [], incomingItems = []) {
        const existing = new Map(
            (Array.isArray(existingItems) ? existingItems : [])
                .filter((item) => Number.isInteger(Number(item?.draw_no)))
                .map((item) => [Number(item.draw_no), item])
        );
        const conflicts = [];
        (Array.isArray(incomingItems) ? incomingItems : []).forEach((item) => {
            const drawNo = Number(item?.draw_no);
            if (!Number.isInteger(drawNo) || drawNo <= 0) return;
            const prev = existing.get(drawNo);
            if (prev && !this.sameDrawNumbers(prev, item)) conflicts.push(drawNo);
        });
        return [...new Set(conflicts)].sort((a, b) => a - b);
    },

    verifyDrawsAgainstItems(trustedItems = []) {
        const trusted = new Map(
            (Array.isArray(trustedItems) ? trustedItems : [])
                .filter((item) => Number.isInteger(Number(item?.draw_no)))
                .map((item) => [Number(item.draw_no), item])
        );
        if (!trusted.size) return [];
        const merged = new Map(
            (Array.isArray(this.state?.winningStats) ? this.state.winningStats : [])
                .filter((item) => Number.isInteger(Number(item?.draw_no)))
                .map((item) => [Number(item.draw_no), item])
        );
        const verified = [];
        this.getUnverifiedDrawNos().forEach((drawNo) => {
            const reference = trusted.get(drawNo);
            const current = merged.get(drawNo);
            if (reference && current && this.sameDrawNumbers(reference, current)) verified.push(drawNo);
        });
        if (verified.length) this.markDrawsVerified(verified);
        return verified;
    }
};
