function safeClone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
}

function peekBackupVersionFromHead(headText = '') {
    const text = String(headText || '');
    if (!text.includes('{')) return null;
    const match = text.match(/"version"\s*:\s*(\d{1,3})/);
    if (!match) return null;
    const version = Math.floor(Number(match[1]));
    return Number.isInteger(version) ? version : null;
}

function countStoredItems({
    favorites = [],
    history = [],
    ticketTotal = 0,
    campaigns = [],
    pension720Tickets = [],
    pension720Campaigns = [],
    localUpdates = [],
    presets = []
}) {
    return (
        favorites.length +
        history.length +
        ticketTotal +
        campaigns.length +
        pension720Tickets.length +
        pension720Campaigns.length +
        localUpdates.length +
        presets.length
    );
}

function detachDanglingCampaignRefs(tickets = [], validCampaignIds = []) {
    const valid = new Set(
        (Array.isArray(validCampaignIds) ? validCampaignIds : [])
            .map((item) => String(item || '').trim())
            .filter(Boolean)
    );
    let detached = 0;
    const next = (Array.isArray(tickets) ? tickets : []).map((ticket) => {
        const ref = String(ticket?.campaignId || '').trim();
        if (ref && !valid.has(ref)) {
            detached += 1;
            return { ...ticket, campaignId: '' };
        }
        return ticket;
    });
    return { tickets: next, detached };
}

export { countStoredItems, detachDanglingCampaignRefs, peekBackupVersionFromHead, safeClone };
