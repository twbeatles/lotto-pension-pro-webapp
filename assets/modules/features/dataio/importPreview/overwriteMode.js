import { countStoredItems, detachDanglingCampaignRefs, safeClone } from '../importHelpers.js';
import { capImportHistory } from './historyCap.js';

export function buildOverwriteImportPreview(ctx, incoming, importOptions) {
    const current = ctx.data.state;
    const incomingTicketTotal = ctx.data.getTotalTicketCount(incoming.tickets);
    const appliedSettings = ctx.describeAppliedSettings(importOptions);

    const incomingCampaignIds = new Set(
        incoming.campaigns.map((item) => String(item?.id || '').trim()).filter(Boolean)
    );
    const incomingPension720CampaignIds = new Set(
        incoming.pension720Campaigns.map((item) => String(item?.id || '').trim()).filter(Boolean)
    );
    const detachedTickets = detachDanglingCampaignRefs(safeClone(incoming.tickets), [...incomingCampaignIds]);
    const detachedPension720Tickets = detachDanglingCampaignRefs(safeClone(incoming.pension720Tickets), [
        ...incomingPension720CampaignIds
    ]);
    const orphanRefs = detachedTickets.detached + detachedPension720Tickets.detached;
    const campaignCleanup = ctx.pruneCampaignsWithoutTickets(safeClone(incoming.campaigns), detachedTickets.tickets);
    const pension720CampaignCleanup = ctx.prunePension720CampaignsWithoutTickets(
        safeClone(incoming.pension720Campaigns),
        detachedPension720Tickets.tickets
    );
    const added = countStoredItems({
        favorites: incoming.favorites,
        history: incoming.history,
        ticketTotal: incomingTicketTotal,
        campaigns: campaignCleanup.campaigns,
        pension720Tickets: incoming.pension720Tickets,
        pension720Campaigns: pension720CampaignCleanup.campaigns,
        localUpdates: incoming.localUpdates,
        presets: incoming.strategyPresets
    });
    const cleaned = campaignCleanup.removed.length + pension720CampaignCleanup.removed.length;
    const historyCap = capImportHistory(incoming.history);

    return {
        mode: 'overwrite',
        incoming,
        importOptions,
        preview: {
            added,
            duplicate: 0,
            skipped: cleaned,
            cleaned,
            orphanRefs,
            futureDropped: incoming.futureDropped,
            appliedSettings,
            projectedTicketTotal: incomingTicketTotal,
            projectedHistoryCount: historyCap.items.length,
            historyTrimmed: historyCap.trimmed,
            droppedInvalidProxy: Boolean(importOptions.applyProxy && incoming.droppedInvalidProxy)
        },
        next: {
            favorites: incoming.favorites,
            history: historyCap.items,
            tickets: detachedTickets.tickets,
            campaigns: campaignCleanup.campaigns,
            pension720Tickets: detachedPension720Tickets.tickets,
            pension720Campaigns: pension720CampaignCleanup.campaigns,
            localUpdates: incoming.localUpdates,
            strategyPresets: incoming.strategyPresets,
            alertPrefs: importOptions.applyAlerts ? incoming.alertPrefs : current.alertPrefs,
            theme: importOptions.applyTheme ? incoming.theme : current.theme,
            proxy: importOptions.applyProxy ? incoming.proxy : current.customProxy,
            strategyPrefs:
                importOptions.applyStrategyPrefs && incoming.strategyPrefs
                    ? ctx.data.mergeStrategyPrefs(incoming.strategyPrefs)
                    : current.strategyPrefs
        }
    };
}
