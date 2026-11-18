import { $ } from '../../../utils/utils.js';
import { formatStrategyOptionLabel } from '../../../utils/strings.js';
import { listStrategies, resolveStrategyId } from '../../../core/StrategyCatalog.js';

export const backtestStrategyFormSelectMethods = {
    populateStrategySelect() {
        const select = $('#btStrategy');
        const compareList = $('#btCompareList');
        if (!select) return;

        const current = select.value || 'random';
        const includeExperimental = Boolean($('#btShowExperimental')?.checked);
        const strategies = listStrategies({ includeExperimental, scope: 'backtest' });
        select.replaceChildren();

        strategies.forEach((item) => {
            const opt = document.createElement('option');
            opt.value = item.id;
            opt.textContent = formatStrategyOptionLabel(item);
            select.appendChild(opt);
        });

        const legacy = [
            ['random', '레거시 모델: 랜덤'],
            ['ensemble', '레거시 모델: 앙상블'],
            ['balance', '레거시 모델: 밸런스'],
            ['cold', '레거시 모델: 콜드'],
            ['hot', '레거시 모델: 핫'],
            ['statistical', '레거시 모델: 통계']
        ];
        legacy.forEach(([id, label]) => {
            const opt = document.createElement('option');
            opt.value = id;
            opt.textContent = label;
            select.appendChild(opt);
        });

        const resolved = resolveStrategyId(current);
        if ([...select.options].some((x) => x.value === current)) select.value = current;
        else if ([...select.options].some((x) => x.value === resolved)) select.value = resolved;

        if (compareList) {
            compareList.replaceChildren();
            strategies.forEach((item) => {
                const label = document.createElement('label');
                label.className = 'check-box';
                label.innerHTML = `
                    <input type="checkbox" name="btCompareStrategy" value="${item.id}">
                    <span class="checkmark"></span>
                    <span>${item.label}</span>
                `;
                compareList.appendChild(label);
            });
        }

        this.toggleCompareMode();
    }
};
