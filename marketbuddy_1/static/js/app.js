// Market Buddy Frontend JavaScript Engine - Screener.in Chart & Timeframe Engine
const $ = id => document.getElementById(id);
const RUPEE_SYMBOL = '\u20B9';
const applyMarketBuddyTheme = theme => {
    const activeTheme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = activeTheme;
    localStorage.setItem('marketbuddy-theme', activeTheme);
    const toggleText = document.getElementById('appThemeText');
    if (toggleText) toggleText.textContent = activeTheme === 'dark' ? 'Light mode' : 'Dark mode';
};
const setupMarketBuddyTheme = () => {
    applyMarketBuddyTheme(localStorage.getItem('marketbuddy-theme') || 'dark');
    document.getElementById('appThemeToggle')?.addEventListener('click', () => {
        applyMarketBuddyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
};

// Normalize API values before they reach the UI so a missing value never renders
// as an implementation detail such as null, undefined, NaN, or a template token.
const EMPTY_DISPLAY = '?';
const displayValue = value => value === null || value === undefined || value === '' || value === 'null' || value === 'undefined' || value === 'NaN' ? EMPTY_DISPLAY : String(value);
const numberValue = value => Number.isFinite(Number(value)) ? Number(value) : null;
const formatNumber = (value, options = {}) => {
    const number = numberValue(value);
    return number === null ? EMPTY_DISPLAY : number.toLocaleString('en-IN', options);
};
const formatCurrency = (value, symbol = '?') => {
    const number = numberValue(value);
    return number === null ? EMPTY_DISPLAY : `${symbol}${number.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const formatPercent = value => {
    const number = numberValue(value);
    return number === null ? EMPTY_DISPLAY : `${number}%`;
};

let currentSymbol = 'KOTAKBANK.NS';
let currentHistoryData = [];
let currentStockData = null;
let currentPeriod = '6M';
let historyRequestId = 0;

// Tab Navigation Manager
window.switchTab = function(tabId) {
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.toggle('active', item.getAttribute('data-tab') === tabId);
    });

    document.querySelectorAll('.tab-view').forEach(view => {
        view.classList.remove('active');
    });

    const targetView = $(`view-${tabId}`);
    if (targetView) {
        targetView.classList.add('active');
    }

    localStorage.setItem('marketbuddy-return-tab', tabId);
    if (tabId === 'dashboard') loadDashboardData();
    if (tabId === 'watchlist') loadWatchlistData();
    if (tabId === 'portfolio') loadPortfolioData();
    if (tabId === 'filter-engine') loadFilterEngine();
        if (tabId === 'alerts') loadAlerts();
};

/* Filter Engine: client-side AND screening over the existing stock universe. */
const filterEngineMetrics = [
    ['pe','P/E Ratio','number'], ['eps','EPS','number'], ['market_cap','Market Capitalization (₹ Cr)','number'], ['dividend_yield','Dividend Yield (%)','number'], ['roce','ROCE (%)','number'], ['profit_growth','Profit Growth (%)','number'], ['sales_growth','Revenue / Sales Growth (%)','number'], ['price','Current Price','number'], ['sector','Sector','text'], ['exchange','Exchange','text'], ['market_cap_category','Market Cap Category','text']
];
let filterEngineStocks = [], filterEngineFilters = [], filterEngineLoaded = false, filterEngineApplied = false;
const filterEngineEsc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const filterEngineMetric = key => filterEngineMetrics.find(metric => metric[0] === key);
function filterEngineOperators(type) { return type === 'text' ? [['eq','='],['neq','!=']] : [['gt','>'],['lt','<'],['gte','≥'],['lte','≤'],['eq','='],['between','Between'],['neq','!=']]; }
function renderFilterEngineRows() { const target = $('filterEngineRows'); if (!target) return; target.innerHTML = filterEngineFilters.map((item,index) => { const metric = filterEngineMetric(item.metric) || filterEngineMetrics[0], ops = filterEngineOperators(metric[2]); return `<div class="filter-engine-row" data-filter-index="${index}"><select class="filter-engine-metric" aria-label="Filter metric">${filterEngineMetrics.map(m => `<option value="${m[0]}" ${m[0] === item.metric ? 'selected' : ''}>${m[1]}</option>`).join('')}</select><select class="filter-engine-operator" aria-label="Filter operator">${ops.map(op => `<option value="${op[0]}" ${op[0] === item.operator ? 'selected' : ''}>${op[1]}</option>`).join('')}</select><input class="filter-engine-value" type="${metric[2] === 'number' ? 'number' : 'text'}" step="any" placeholder="Value" value="${filterEngineEsc(item.value)}"><input class="filter-engine-value filter-engine-value-to" type="${metric[2] === 'number' ? 'number' : 'text'}" step="any" placeholder="To" value="${filterEngineEsc(item.to || '')}" ${item.operator === 'between' ? '' : 'hidden'}><button type="button" class="filter-engine-remove" aria-label="Remove filter">×</button></div>`; }).join(''); target.querySelectorAll('.filter-engine-row').forEach(row => { const index = Number(row.dataset.filterIndex); row.querySelector('.filter-engine-metric').addEventListener('change', event => { filterEngineFilters[index] = {metric:event.target.value,operator:filterEngineOperators(filterEngineMetric(event.target.value)[2])[0][0],value:'',to:''}; renderFilterEngineRows(); markFilterEngineDraft(); }); row.querySelector('.filter-engine-operator').addEventListener('change', event => { filterEngineFilters[index].operator = event.target.value; renderFilterEngineRows(); markFilterEngineDraft(); }); row.querySelectorAll('.filter-engine-value').forEach(input => input.addEventListener('input', event => { if (input.classList.contains('filter-engine-value-to')) filterEngineFilters[index].to = event.target.value; else filterEngineFilters[index].value = event.target.value; markFilterEngineDraft(); })); row.querySelector('.filter-engine-remove').addEventListener('click', () => { filterEngineFilters.splice(index,1); renderFilterEngineRows(); markFilterEngineDraft(); }); }); }
function filterEnginePass(stock, item) { const metric = stock[item.metric], value = item.value, op = item.operator; if (value === '' || value == null) return true; if (metric == null) return false; if (op === 'eq' || op === 'neq') { const left = typeof metric === 'string' ? metric.toLowerCase() : Number(metric), right = typeof metric === 'string' ? String(value).toLowerCase() : Number(value); return op === 'eq' ? left === right : left !== right; } const left = Number(metric), right = Number(value); if (!Number.isFinite(left) || !Number.isFinite(right)) return false; if (op === 'gt') return left > right; if (op === 'lt') return left < right; if (op === 'gte') return left >= right; if (op === 'lte') return left <= right; if (op === 'between') { const upper = Number(item.to); return Number.isFinite(upper) && left >= Math.min(right,upper) && left <= Math.max(right,upper); } return true; }
function filterEngineFormat(value, kind='number') { if (value == null || value === '') return '—'; if (kind === 'percent') return `${Number(value).toFixed(1)}%`; if (kind === 'currency') return `${RUPEE_SYMBOL}${Number(value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`; return Number(value).toLocaleString('en-IN',{maximumFractionDigits:2}); }
function renderFilterEngineResults() {
    const target = $('filterEngineResults');
    if (!filterEngineApplied) {
        if ($('filterEngineResultCount')) $('filterEngineResultCount').textContent = '—';
        if (target) target.innerHTML = '<tr><td colspan="13" class="portfolio-empty">Configure filters and click Apply Filter to view companies.</td></tr>';
        return;
    }
    const rows = filterEngineStocks.filter(stock => filterEngineFilters.every(item => filterEnginePass(stock, item)));
    if ($('filterEngineResultCount')) $('filterEngineResultCount').textContent = rows.length;
    if (!target) return;
    target.innerHTML = rows.length ? rows.map(stock => `<tr><td><strong>${filterEngineEsc(stock.name)}</strong></td><td><span class="portfolio-symbol">${filterEngineEsc(stock.symbol)}</span></td><td>${filterEngineFormat(stock.price,'currency')}</td><td>${filterEngineFormat(stock.market_cap)}</td><td>${filterEngineEsc(stock.sector || '—')}</td><td>${filterEngineFormat(stock.pe)}</td><td>${filterEngineFormat(stock.eps)}</td><td>${filterEngineFormat(stock.roce,'percent')}</td><td>${filterEngineFormat(stock.dividend_yield,'percent')}</td><td>${filterEngineFormat(stock.profit_growth,'percent')}</td><td>${filterEngineFormat(stock.sales_growth,'percent')}</td><td>${filterEngineEsc(stock.exchange)}</td><td><div class="filter-engine-actions"><button type="button" class="wl-trade-btn wl-trade-buy" onclick="openTradePage('${filterEngineEsc(stock.symbol)}','BUY',${Number(stock.price) || 0})">Buy</button><button type="button" class="wl-trade-btn wl-trade-sell" onclick="openTradePage('${filterEngineEsc(stock.symbol)}','SELL',${Number(stock.price) || 0})">Sell</button></div></td></tr>`).join('') : '<tr><td colspan="13" class="portfolio-empty">No companies match the current filters.</td></tr>';
}
function markFilterEngineDraft() { filterEngineApplied = false; renderFilterEngineResults(); }
function applyFilterEngine() { filterEngineApplied = true; renderFilterEngineResults(); }function addFilterEngineFilter(metric='pe',operator='gt',value='',to='') { filterEngineFilters.push({metric,operator,value,to}); renderFilterEngineRows(); markFilterEngineDraft(); }
async function loadFilterEngine(force=false) { if (filterEngineLoaded && !force) { renderFilterEngineResults(); return; } const target = $('filterEngineResults'); if (target) target.innerHTML = '<tr><td colspan="13" class="portfolio-loading">Loading companies...</td></tr>'; try { const response = await fetch('/api/filter-engine',{cache:'no-store'}), data = await response.json(); if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Filter Engine data unavailable.'); filterEngineStocks = data.stocks || []; filterEngineLoaded = true; if (!filterEngineFilters.length) addFilterEngineFilter('pe','gt',''); else { renderFilterEngineRows(); markFilterEngineDraft(); } if ($('filterEngineMessage')) $('filterEngineMessage').textContent = 'Supported metrics are sourced from the current Market Buddy stock universe.'; } catch (error) { if (target) target.innerHTML = `<tr><td colspan="13" class="portfolio-empty">${filterEngineEsc(error.message)}</td></tr>`; } }
function initFilterEngine() { $('filterEngineAdd')?.addEventListener('click', () => addFilterEngineFilter()); $('filterEngineApply')?.addEventListener('click', () => applyFilterEngine()); $('filterEngineClear')?.addEventListener('click', () => { filterEngineFilters = []; renderFilterEngineRows(); markFilterEngineDraft(); }); $('filterEngineRefresh')?.addEventListener('click', () => loadFilterEngine(true)); $('filterEngineSuggestion')?.addEventListener('change', event => { if (!event.target.value) return; const [metric,operator,value] = event.target.value.split('|'); if (!filterEngineMetric(metric)) { $('filterEngineMessage').textContent = 'That suggestion needs data not available in the current source.'; event.target.value = ''; return; } filterEngineFilters = []; addFilterEngineFilter(metric,operator,value); event.target.value = ''; }); }
// Full Company Details Page Navigator (Matching Reference Image)
window.openCompanyDetailsPage = async function(symbol, period = '6M', startDate = null, endDate = null, preserveMode = false) {
    const keepPeMode = preserveMode && $('btnModePe')?.classList.contains('active');
    currentSymbol = symbol;
    currentPeriod = period;
    const requestId = ++historyRequestId;
    // Every company-details open starts in the independent Price view.
    $('btnModePrice')?.classList.toggle('active', !keepPeMode);
    $('btnModePe')?.classList.toggle('active', keepPeMode);
    $('peSeriesControls')?.classList.toggle('visible', keepPeMode);
    $('priceSeriesControls')?.classList.toggle('hidden', keepPeMode);
    switchTab('company-details');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Set loading placeholders
    if ($('cdName')) $('cdName').textContent = 'Loading...';
    if ($('cdPrice')) $('cdPrice').textContent = 'Loading...';

    // Highlight active timeframe button
    document.querySelectorAll('#timeframePills .cd-pill').forEach(btn => {
        const p = btn.getAttribute('data-period');
        btn.classList.toggle('active', p === period);
    });

    try {
        let url = `/api/stocks/${symbol}?period=${period}`;
        if (startDate && endDate) {
            url = `/api/stocks/${symbol}?start_date=${startDate}&end_date=${endDate}`;
        }

        const resp = await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), {cache: 'no-store'});
        const data = await resp.json();
        if (requestId !== historyRequestId) return;
        
        if (data.status === 'success' && data.stock) {
            currentStockData = data.stock;
            currentHistoryData = data.history || [];

            const s = data.stock;

            // SECTION 1: HERO & 6-METRIC BOX
            if ($('cdName')) $('cdName').textContent = s.name;
            if ($('cdPrice')) $('cdPrice').textContent = `${RUPEE_SYMBOL} ${s.price.toLocaleString()}`;
            
            const isGain = s.change >= 0;
            const changeSign = isGain ? '+' : '';
            if ($('cdChange')) {
                $('cdChange').textContent = `${changeSign}${s.change_pct}%`;
                $('cdChange').style.color = isGain ? '#34D399' : '#F87171';
            }

            if ($('cdBse')) $('cdBse').textContent = `BSE: ${s.bse_symbol || symbol.toUpperCase()}`;
            if ($('cdNse')) $('cdNse').textContent = `NSE: ${s.nse_symbol || symbol.toUpperCase() + '.NS'}`;

            if ($('cdMarketCap')) $('cdMarketCap').textContent = displayValue(s.market_cap);
            if ($('cdCurrentPrice')) $('cdCurrentPrice').textContent = `${RUPEE_SYMBOL} ${s.price}`;
            if ($('cdHighLow')) $('cdHighLow').textContent = displayValue(s.high_low);
            if ($('cdPe')) $('cdPe').textContent = displayValue(s.pe);
            if ($('cdDivYield')) $('cdDivYield').textContent = displayValue(s.dividend_yield);
            if ($('cdRsi')) $('cdRsi').textContent = displayValue(s.rsi);
            if ($('cdAboutText')) $('cdAboutText').textContent = displayValue(s.about);

            // SECTION 2: METRIC PILLS & SCREENER.IN CHART
            if ($('cdPillPrice')) $('cdPillPrice').textContent = `${RUPEE_SYMBOL} ${s.price.toLocaleString()}`;
            if ($('cdPill50Dma')) $('cdPill50Dma').textContent = displayValue(s.dma_50);
            if ($('cdPill200Dma')) $('cdPill200Dma').textContent = displayValue(s.dma_200);
            if ($('cdPillVolume')) $('cdPillVolume').textContent = displayValue(s.volume);

            renderScreenerChart(currentHistoryData);

            // SECTION 3: OHLC V CARDS & GROWTH SNAPSHOT
            if ($('cdOpen')) $('cdOpen').textContent = `${RUPEE_SYMBOL} ${s.open}`;
            if ($('cdHigh')) $('cdHigh').textContent = `${RUPEE_SYMBOL} ${s.high}`;
            if ($('cdLow')) $('cdLow').textContent = `${RUPEE_SYMBOL} ${s.low}`;
            if ($('cdClose')) $('cdClose').textContent = `${RUPEE_SYMBOL} ${s.close}`;
            if ($('cdVolume')) $('cdVolume').textContent = s.volume;

            if ($('cdCompanyDesc')) $('cdCompanyDesc').textContent = displayValue(s.description);
            if ($('cdProfitGrowth')) $('cdProfitGrowth').textContent = displayValue(s.profit_growth);
            if ($('cdRevenueGrowth')) $('cdRevenueGrowth').textContent = displayValue(s.revenue_growth);
            if ($('cdGrowthVolume')) $('cdGrowthVolume').textContent = displayValue(s.volume);
        } else {
            if ($('cdName')) $('cdName').textContent = 'Company details unavailable';
            if ($('cdPrice')) $('cdPrice').textContent = '?';
            if ($('cdCompanyDesc')) $('cdCompanyDesc').textContent = 'We could not find details for this company.';
        }
    } catch (err) {
        console.error("Error loading company details page:", err);
        if ($('cdName')) $('cdName').textContent = 'Company details unavailable';
        if ($('cdPrice')) $('cdPrice').textContent = '?';
        if ($('cdCompanyDesc')) $('cdCompanyDesc').textContent = 'We could not load this company right now. Please try again.';
    }
};

// Screener.in Dual Y-Axis Chart Engine (SVG rendering matching reference screenshot)
let peSeriesState = { pe: true, median: true, eps: true };
function renderScreenerChart(history) {
    const svg = $('screenerChartSvg');
    if (!svg) return;
    history = history && history.length ? history : generateMockHistory();
    const peMode = $('btnModePe')?.classList.contains('active');
    const W = 1200, H = 380, L = 66, R = 82, T = 26, B = 52;
    const chartW = W - L - R, chartH = H - T - B;
    const x = i => L + i * chartW / Math.max(history.length - 1, 1);
    const smooth = points => points.map((p, i) => i ? `C ${(points[i - 1].x + p.x) / 2} ${points[i - 1].y} ${(points[i - 1].x + p.x) / 2} ${p.y} ${p.x} ${p.y}` : `M ${p.x} ${p.y}`).join(' ');
    const format = n => Number(n || 0).toLocaleString('en-IN', {maximumFractionDigits: 2});
    const peValues = history.map(h => Number(h.pe ?? currentStockData?.pe ?? 24.76));
    const epsValues = history.map(h => Number(h.eps ?? (h.price / Math.max(Number(currentStockData?.pe || 24.76), 1))));
    const priceValues = history.map(h => Number(h.price || h.close || 0));
    const volumeValues = history.map(h => Number(h.volume || 0));
    const median = peValues.slice().sort((a,b) => a-b)[Math.floor(peValues.length / 2)] || Number(currentStockData?.pe || 24.76);
    const minOf = values => Math.min(...values) * .96;
    const maxOf = values => Math.max(...values) * 1.04;
    const peMin = minOf(peValues), peMax = maxOf(peValues), epsMin = minOf(epsValues), epsMax = maxOf(epsValues);
    const priceMin = minOf(priceValues), priceMax = maxOf(priceValues);
    const y = (value, min, max) => H - B - ((value - min) / (max - min || 1)) * chartH;
    const yPrice = value => y(value, priceMin, priceMax);
    const yPe = value => y(value, peMin, peMax);
    const yEps = value => y(value, epsMin, epsMax);
    let grid = '', axes = '', lines = '', areas = '', volumeBars = '';

    for (let i = 0; i <= 5; i++) {
        const gy = T + i * chartH / 5;
        const right = peMode ? peMax - i * (peMax - peMin) / 5 : priceMax - i * (priceMax - priceMin) / 5;
        const left = peMode ? epsMax - i * (epsMax - epsMin) / 5 : Math.round((Math.max(...volumeValues, 0) * (5-i) / 5) / 1000) + 'k';
        grid += `<line x1="${L}" y1="${gy}" x2="${W-R}" y2="${gy}" class="chart-grid"/>`;
        grid += `<text x="${L-12}" y="${gy+4}" text-anchor="end" class="chart-label">${peMode ? format(left) : left}</text>`;
        grid += `<text x="${W-R+12}" y="${gy+4}" class="chart-label">${format(right)}</text>`;
    }
    const step = Math.max(1, Math.ceil(history.length / 8));
    history.forEach((h, i) => { if (i % step === 0 || i === history.length - 1) axes += `<text x="${x(i)}" y="${H-16}" text-anchor="middle" class="chart-label">${h.date || ''}</text>`; });

    if (peMode) {
        const pePath = smooth(peValues.map((v,i) => ({x:x(i), y:yPe(v)})));
        const epsPath = smooth(epsValues.map((v,i) => ({x:x(i), y:yEps(v)})));
        if (peSeriesState.pe) {
            lines += `<path d="${pePath}" class="chart-line line-price"/>`;
            areas += `<path d="${pePath} L ${x(history.length-1)} ${H-B} L ${L} ${H-B} Z" class="price-area pe-area-fill"/>`;
        }
        if (peSeriesState.median) { const my = yPe(median); lines += `<path d="M ${L} ${my} L ${W-R} ${my}" class="chart-line line-median"/>`; }
        if (peSeriesState.eps) {
            lines += `<path d="${epsPath}" class="chart-line line-eps"/>`;
            areas += `<path d="${epsPath} L ${x(history.length-1)} ${H-B} L ${L} ${H-B} Z" class="eps-area"/>`;
        }
    } else {
        const pricePath = smooth(priceValues.map((v,i) => ({x:x(i), y:yPrice(v)})));
        const d50Path = smooth(history.map((h,i) => ({x:x(i), y:yPrice(Number(h.dma_50 || h.price || 0))})));
        const d200Path = smooth(history.map((h,i) => ({x:x(i), y:yPrice(Number(h.dma_200 || h.price || 0))})));
        if ($('chkVolume')?.checked) {
            const maxVolume = Math.max(...volumeValues, 1);
            history.forEach((h,i) => { const bw=Math.max(2, chartW/history.length*.68), bh=Number(h.volume||0)/maxVolume*chartH*.42; volumeBars += `<rect x="${x(i)-bw/2}" y="${H-B-bh}" width="${bw}" height="${bh}" rx="2" class="volume-bar"/>`; });
        }
        if ($('chkPrice')?.checked !== false) {
            areas += `<path d="${pricePath} L ${x(history.length-1)} ${H-B} L ${L} ${H-B} Z" class="price-area"/>`;
            lines += `<path d="${pricePath}" class="chart-line line-price"/>`;
        }
        if ($('chk50Dma')?.checked !== false) lines += `<path d="${d50Path}" class="chart-line line-50"/>`;
        if ($('chk200Dma')?.checked !== false) lines += `<path d="${d200Path}" class="chart-line line-200"/>`;
    }
    svg.innerHTML = `<defs><linearGradient id="priceAreaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#635bff" stop-opacity=".24"/><stop offset="1" stop-color="#635bff" stop-opacity="0"/></linearGradient><linearGradient id="epsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#77c9ec" stop-opacity=".3"/><stop offset="1" stop-color="#77c9ec" stop-opacity="0"/></linearGradient></defs>${grid}${axes}${volumeBars}${areas}${lines}<line id="chartCrosshair" x1="0" y1="${T}" x2="0" y2="${H-B}" class="chart-crosshair"/><circle id="chartHoverDot" cx="${x(0)}" cy="${peMode ? yPe(peValues[0]) : yPrice(priceValues[0])}" r="5" class="chart-hover-dot"/><text x="20" y="${H/2}" transform="rotate(-90 20 ${H/2})" class="axis-title">${peMode ? 'TTM EPS' : 'Volume'}</text><text x="${W-14}" y="${H/2}" transform="rotate(90 ${W-14} ${H/2})" class="axis-title">${peMode ? 'PE' : 'Price on NSE'}</text>`;
    svg.classList.remove('chart-rendering');
    requestAnimationFrame(() => svg.classList.add('chart-rendering'));
    if (peMode && $('medianPeValue')) $('medianPeValue').textContent = median.toFixed(1);
    const container = document.querySelector('.cd-chart-container');
    if (!container) return;
    let zoom = 1, pan = 0, dragging = false, dragX = 0;
    const applyTransform = () => { svg.style.transform = `translateX(${pan}px) scale(${zoom})`; };
    container.onmousemove = e => {
        const rect = svg.getBoundingClientRect(), containerRect = container.getBoundingClientRect();
        const mouseX = (e.clientX - rect.left) / Math.max(rect.width, 1) * W;
        if (mouseX < L || mouseX > W-R) return;
        const i = Math.max(0, Math.min(history.length-1, Math.round((mouseX-L)/(chartW/Math.max(history.length-1,1))))), item = history[i];
        $('chartCrosshair')?.setAttribute('x1', x(i)); $('chartCrosshair')?.setAttribute('x2', x(i));
        const dot = $('chartHoverDot'); if (dot) { dot.setAttribute('cx', x(i)); dot.setAttribute('cy', peMode ? yPe(Number(item.pe ?? median)) : yPrice(Number(item.price || 0))); }
        const tip = $('screenerTooltip'); if (!tip) return;
        const pointX = (x(i)/W)*rect.width + (rect.left-containerRect.left);
        const pointDate = item.timestamp ? new Date(item.timestamp).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}) : (item.date || '');
        const price = Number(item.price || item.close || 0);
        tip.innerHTML = peMode ? `<strong>${pointDate}</strong><div class="tooltip-grid"><span>PE</span><b>${format(item.pe)}</b><span>Median PE</span><b>${format(median)}</b><span>TTM EPS</span><b>${format(item.eps)}</b></div>` : `<strong>${pointDate}</strong><div class="tooltip-grid"><span>Price</span><b>${RUPEE_SYMBOL}${format(price)}</b><span>Open</span><b>${RUPEE_SYMBOL}${format(item.open ?? price)}</b><span>High</span><b>${RUPEE_SYMBOL}${format(item.high ?? price)}</b><span>Low</span><b>${RUPEE_SYMBOL}${format(item.low ?? price)}</b><span>Close</span><b>${RUPEE_SYMBOL}${format(item.close ?? price)}</b><span>Volume</span><b>${format(item.volume)}</b><span>50 DMA</span><b>${RUPEE_SYMBOL}${format(item.dma_50 ?? price)}</b><span>200 DMA</span><b>${RUPEE_SYMBOL}${format(item.dma_200 ?? price)}</b></div>`;
        tip.style.display = 'block';
        const tipWidth = tip.offsetWidth || 240, tipHeight = tip.offsetHeight || 180;
        let left = pointX + 16; if (left + tipWidth > containerRect.width - 8) left = pointX - tipWidth - 16;
        let top = e.clientY - containerRect.top - tipHeight/2;
        tip.style.left = `${Math.max(8, Math.min(left, containerRect.width-tipWidth-8))}px`; tip.style.top = `${Math.max(8, Math.min(top, containerRect.height-tipHeight-8))}px`;
    };
    container.onmouseenter = () => { if ($('chartHoverDot')) $('chartHoverDot').style.opacity = '1'; };
    container.onmouseleave = () => { if ($('screenerTooltip')) $('screenerTooltip').style.display='none'; if ($('chartHoverDot')) $('chartHoverDot').style.opacity='0'; dragging=false; };
    container.onwheel = e => { e.preventDefault(); zoom = Math.max(1, Math.min(2, zoom + (e.deltaY < 0 ? .12 : -.12))); if (zoom === 1) pan = 0; applyTransform(); };
    container.onpointerdown = e => { if (zoom <= 1) return; dragging=true; dragX=e.clientX; container.setPointerCapture?.(e.pointerId); };
    container.onpointermove = e => { if (!dragging) return; pan += e.clientX - dragX; dragX=e.clientX; const limit=(zoom-1)*rectWidth(container)/2; pan=Math.max(-limit,Math.min(limit,pan)); applyTransform(); };
    container.onpointerup = e => { dragging=false; container.releasePointerCapture?.(e.pointerId); };
}
function rectWidth(element) { return element.getBoundingClientRect().width || 0; }

function generateMockHistory() {
    return [
        { date: "29 Jan", price: 1650, volume: 3200000, dma_50: 1670, dma_200: 1710 },
        { date: "17 Feb", price: 1540, volume: 4500000, dma_50: 1650, dma_200: 1700 },
        { date: "08 Mar", price: 1490, volume: 5100000, dma_50: 1620, dma_200: 1690 },
        { date: "27 Mar", price: 1580, volume: 3800000, dma_50: 1590, dma_200: 1680 },
        { date: "15 Apr", price: 1620, volume: 6200000, dma_50: 1580, dma_200: 1660 },
        { date: "04 May", price: 1560, volume: 4100000, dma_50: 1570, dma_200: 1650 },
        { date: "23 May", price: 1640, volume: 8900000, dma_50: 1560, dma_200: 1630 },
        { date: "11 Jun", price: 1520, volume: 6800000, dma_50: 1550, dma_200: 1620 },
        { date: "30 Jun", price: 1480, volume: 7200000, dma_50: 1530, dma_200: 1600 },
        { date: "19 Jul", price: 1672, volume: 2396402, dma_50: 1540, dma_200: 1590 }
    ];
}

// Fallback Modal
window.openCompanyDetails = function(symbol) {
    openCompanyDetailsPage(symbol);
};

window.closeCompanyDetails = function() {
    const modal = $('companyModalOverlay');
    if (modal) modal.style.display = 'none';
};

// 1. Load Live Dashboard Data
async function loadDashboardData() {
    try {
        const resp = await fetch('/dashboard/api/summary?_=' + Date.now(), {cache: 'no-store'});
        const data = await resp.json();

        if (data.status === 'success') {
            if ($('marketTimestamp') && data.market_status) {
                const now = new Date();
                const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
                const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
                $('marketTimestamp').textContent = `${dateStr}, ${timeStr} IST`;
            }

            if (data.stats) {
                if ($('statMyWatchlists')) $('statMyWatchlists').textContent = data.stats.my_watchlists || 1;
                if ($('statStocksTracked')) $('statStocksTracked').textContent = data.stats.stocks_tracked || 5;
                if ($('statActiveAlerts')) $('statActiveAlerts').textContent = data.stats.active_alerts || 0;
                if ($('statAlertsToday')) $('statAlertsToday').textContent = data.stats.alerts_today || 0;
            }

            // Populate Default Watchlist Table
            const body = $('dashboard-watchlist-body');
            if (body && data.default_watchlist) {
                body.innerHTML = '';
                data.default_watchlist.forEach(stock => {
                    const tr = document.createElement('tr');
                    tr.className = stock.is_gain ? 'row-gain' : 'row-loss';
                    const changeSign = stock.is_gain ? '▲' : '▼';
                    const pillClass = stock.is_gain ? 'up' : 'down';
                    const changeClass = stock.is_gain ? 'up' : 'down';

                    tr.innerHTML = `
                        <td><a href="#" class="company-link" onclick="openCompanyDetailsPage('${stock.symbol}'); return false;">${stock.name}</a></td>
                        <td>${RUPEE_SYMBOL}${stock.price.toLocaleString()}</td>
                        <td class="change-val ${changeClass}">${changeSign} ${Math.abs(stock.change)}</td>
                        <td><span class="pill-badge ${pillClass}">${stock.change_pct}%</span></td>
                        <td>${stock.volume}</td>
                    `;
                    body.appendChild(tr);
                });
            }

            // Render Top Gainers List
            const gainersContainer = $('top-gainers-list');
            if (gainersContainer && data.top_gainers) {
                gainersContainer.innerHTML = '';
                data.top_gainers.forEach(g => {
                    const row = document.createElement('div');
                    row.className = 'gl-row';
                    const formattedPct = g.change_pct > 0 ? `+${g.change_pct}%` : `${g.change_pct}%`;

                    row.innerHTML = `
                        <div class="gl-company-info">
                            <a href="#" class="company-link" onclick="openCompanyDetailsPage('${g.symbol}'); return false;">${g.symbol}</a>
                            <div class="gl-company-sub">${g.name}</div>
                        </div>
                        <div class="gl-sparkline">
                            <svg width="60" height="24" viewBox="0 0 60 24" fill="none">
                                <path d="M2 18 L15 14 L28 17 L42 8 L58 4" stroke="#10B981" stroke-width="2" stroke-linecap="round"/>
                            </svg>
                        </div>
                        <div class="gl-price-info">
                            <span class="gl-price">${RUPEE_SYMBOL} ${g.price.toFixed(2)}</span>
                            <span class="pill-badge up">${formattedPct}</span>
                        </div>
                    `;
                    gainersContainer.appendChild(row);
                });
            }

            // Render Top Losers List
            const losersContainer = $('top-losers-list');
            if (losersContainer && data.top_losers) {
                losersContainer.innerHTML = '';
                data.top_losers.forEach(l => {
                    const row = document.createElement('div');
                    row.className = 'gl-row';

                    row.innerHTML = `
                        <div class="gl-company-info">
                            <a href="#" class="company-link" onclick="openCompanyDetailsPage('${l.symbol}'); return false;">${l.symbol}</a>
                            <div class="gl-company-sub">${l.name}</div>
                        </div>
                        <div class="gl-sparkline">
                            <svg width="60" height="24" viewBox="0 0 60 24" fill="none">
                                <path d="M2 4 L15 8 L28 10 L42 18 L58 20" stroke="#EF4444" stroke-width="2" stroke-linecap="round"/>
                            </svg>
                        </div>
                        <div class="gl-price-info">
                            <span class="gl-price">${RUPEE_SYMBOL} ${l.price.toFixed(2)}</span>
                            <span class="pill-badge down">${l.change_pct}%</span>
                        </div>
                    `;
                    losersContainer.appendChild(row);
                });
            }
        }
    } catch (err) {
        console.error("Dashboard fetch error:", err);
    }
}


// ============================================================
// WATCHLIST MODULE — Complete, Fully-Functional Implementation
// ============================================================

let activeWatchlistId = 'default';
let allWatchlistItems = [];
let activeColumnsSet = new Set(['symbol','price','change','pe','market_cap','div_yield','np_qtr','qtr_profit_var','sales_qtr','qtr_sales_var','roce']);
let selectedStockSymbol = null;
let autocompleteDebounce = null;

/* ── Modal Helpers ─────────────────────────────────────────── */
window.closeModal = function(overlayId) {
    const el = document.getElementById(overlayId);
    if (el) { el.style.display = 'none'; }
};

function openModal(overlayId) {
    const el = document.getElementById(overlayId);
    if (el) { el.style.display = 'flex'; }
}

let companyWatchlistSelection = null;
window.closeCompanyWatchlistPicker = function() { closeModal('companyWatchlistPickerOverlay'); companyWatchlistSelection = null; };
window.openCompanyWatchlistPicker = async function() {
    const options = $('companyWatchlistOptions'), empty = $('companyWatchlistEmpty'), message = $('companyWatchlistPickerMessage'), confirm = $('confirmCompanyWatchlistBtn');
    if (!options) return; companyWatchlistSelection = null; options.innerHTML = ''; message.textContent = ''; message.className = 'company-watchlist-message'; empty.style.display = 'none'; confirm.disabled = true; openModal('companyWatchlistPickerOverlay');
    if ($('companyWatchlistPickerSubtitle')) $('companyWatchlistPickerSubtitle').textContent = `Choose a watchlist for ${currentStockData?.name || currentSymbol || 'this company'}`;
    try { const response = await fetch('/watchlists/'); const data = await response.json(); const lists = data.watchlists || [];
        if (!lists.length) { empty.style.display = 'block'; return; }
        lists.forEach(list => { const option = document.createElement('button'); option.type = 'button'; option.className = 'company-watchlist-option'; option.innerHTML = `<span class="company-watchlist-radio" aria-hidden="true"></span><span class="company-watchlist-option-copy"><strong>${list.name}</strong><small>${list.stock_count} ${list.stock_count === 1 ? 'company' : 'companies'}</small></span>`; option.addEventListener('click', () => { companyWatchlistSelection = list.id; options.querySelectorAll('.company-watchlist-option').forEach(el => el.classList.remove('selected')); option.classList.add('selected'); confirm.disabled = false; }); options.appendChild(option); });
    } catch (error) { message.textContent = 'Unable to load watchlists. Please try again.'; message.classList.add('error'); console.error('Watchlist picker error:', error); }
};

/* ── Load Watchlist Data ────────────────────────────────────── */
async function loadWatchlistData(listId) {
    listId = listId || activeWatchlistId || 'default';
    activeWatchlistId = listId;
    try {
        // Refresh sidebar
        const listsResp = await fetch('/watchlists/');
        const listsData = await listsResp.json();
        if (listsData.status === 'success') {
            renderWatchlistSidebar(listsData.watchlists);
        }
        // Load table for active list
        const itemsResp = await fetch(`/watchlists/${listId}/items`);
        const itemsData = await itemsResp.json();
        if (itemsData.status === 'success') {
            allWatchlistItems = itemsData.items || [];
            activeWatchlistId = itemsData.watchlist_id;
            const nameEl = $('activeWatchlistName');
            const countEl = $('activeWatchlistCount');
            if (nameEl) nameEl.textContent = itemsData.watchlist_name || 'Default Watchlist';
            if (countEl) countEl.textContent = `${allWatchlistItems.length} stocks`;
            renderWatchlistTable(allWatchlistItems);
        }
    } catch (err) {
        console.error('Watchlist fetch error:', err);
    }
}

/* ── Render Sidebar ─────────────────────────────────────────── */
function renderWatchlistSidebar(watchlists) {
    const menu = $('watchlistSidebarMenu');
    if (!menu) return;
    menu.innerHTML = '';
    watchlists.forEach(w => {
        const div = document.createElement('div');
        div.className = `wl-menu-item${w.id === activeWatchlistId ? ' active' : ''}`;
        div.setAttribute('data-id', w.id);
        div.innerHTML = `<span>${w.name}</span>${w.is_default ? '<span class="wl-star">⭐</span>' : ''}`;
        div.addEventListener('click', () => {
            document.querySelectorAll('.wl-menu-item').forEach(el => el.classList.remove('active'));
            div.classList.add('active');
            loadWatchlistData(w.id);
        });
        menu.appendChild(div);
    });
}

/* ── Render Table ───────────────────────────────────────────── */
function renderWatchlistTable(items) {
    const body = $('watchlist-table-body');
    if (!body) return;

    // Apply industry filter
    const allChkInd = document.querySelectorAll('.chk-ind');
    const checkedIndustries = Array.from(document.querySelectorAll('.chk-ind:checked')).map(el => el.value);
    const allChecked = checkedIndustries.length === allChkInd.length;
    const filtered = allChecked ? items : items.filter(s =>
        checkedIndustries.some(ind => (s.sector || '').toLowerCase().includes(ind.toLowerCase()))
    );

    body.innerHTML = '';
    if (filtered.length === 0) {
        body.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:48px;color:var(--text-muted);">No stocks found. Add stocks using the "+ Add Stock" button.</td></tr>`;
        return;
    }

    filtered.forEach(s => {
        const tr = document.createElement('tr');
        const pvVal = Number(s.qtr_profit_var) || 0;
        const svVal = Number(s.qtr_sales_var) || 0;
        const pvClass = pvVal >= 0 ? 'wl-badge-pos' : 'wl-badge-neg';
        const svClass = svVal >= 0 ? 'wl-badge-pos' : 'wl-badge-neg';

        const cols = {
            symbol:        `<td>${s.symbol || ''}</td>`,
            price:         `<td>${RUPEE_SYMBOL} ${Number(s.price).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</td>`,
            change:        `<td class="${Number(s.change) >= 0 ? 'wl-change-positive' : 'wl-change-negative'}">${Number(s.change) >= 0 ? '+' : ''}${Number(s.change || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})} (${Number(s.change_pct || 0).toFixed(2)}%)</td>`,
            pe:            `<td>${s.pe || '—'}</td>`,
            market_cap:    `<td>${s.market_cap || '—'}</td>`,
            div_yield:     `<td>${s.div_yield || '—'}</td>`,
            np_qtr:        `<td>${s.np_qtr || '—'}</td>`,
            qtr_profit_var:`<td><span class="${pvClass}">${pvVal >= 0 ? '+' : ''}${pvVal}%</span></td>`,
            sales_qtr:     `<td>${s.sales_qtr || '—'}</td>`,
            qtr_sales_var: `<td><span class="${svClass}">${svVal >= 0 ? '+' : ''}${svVal}%</span></td>`,
            roce:          `<td>${s.roce || '—'}</td>`,
        };

        let colsHtml = '';
        activeColumnsSet.forEach(col => { if (cols[col]) colsHtml += cols[col]; });

        tr.innerHTML = `
            <td>
                <a href="#" class="company-link" onclick="openCompanyDetailsPage('${s.full_symbol || s.symbol}'); return false;">${s.name}</a>
                <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">${s.sector || ''}</div>
            </td>
            ${colsHtml}
            <td>
                <button type="button" class="wl-trade-btn wl-trade-buy" onclick="openTradePage('${s.symbol}', 'BUY', ${Number(s.price) || 0})">Buy</button>
                <button type="button" class="wl-trade-btn wl-trade-sell" onclick="openTradePage('${s.symbol}', 'SELL', ${Number(s.price) || 0})">Sell</button>
                <button class="wl-btn wl-btn-outline" style="font-size:0.78rem;padding:5px 10px;color:#F87171;border-color:rgba(248,113,113,0.3);"
                    onclick="removeStockFromWatchlist('${s.symbol}')">✕ Remove</button>
            </td>`;
        body.appendChild(tr);
    });
}

/* ── Update Column Header Visibility ───────────────────────── */
function updateTableHeaderVisibility() {
    ['symbol','price','change','pe','market_cap','div_yield','np_qtr','qtr_profit_var','sales_qtr','qtr_sales_var','roce'].forEach(col => {
        const th = document.querySelector(`th[data-col="${col}"]`);
        if (th) th.style.display = activeColumnsSet.has(col) ? '' : 'none';
    });
}

/* ── Remove Stock ───────────────────────────────────────────── */
window.removeStockFromWatchlist = async function(symbol) {
    try {
        const resp = await fetch('/watchlists/remove_stock', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ watchlist_id: activeWatchlistId, symbol })
        });
        const data = await resp.json();
        if (data.status === 'success') {
            allWatchlistItems = allWatchlistItems.filter(s => s.symbol !== symbol && s.symbol.split('.')[0] !== symbol);
            renderWatchlistTable(allWatchlistItems);
            const countEl = $('activeWatchlistCount');
            if (countEl) countEl.textContent = `${allWatchlistItems.length} stocks`;
        }
    } catch(err) { console.error('Remove stock error:', err); }
};

/* ── Load Portfolio Data ────────────────────────────────────── */
/* ?? Buy / Sell workflow ????????????????????????????????????? */
let activeTrade = { symbol: '', side: 'BUY', price: 0, balance: 0, holdings: 0 };
function updateTradeForm() {
    const side = document.querySelector('input[name="tradeSide"]:checked')?.value || 'BUY';
    activeTrade.side = side;
    const quantity = Number($('tradeQuantity')?.value || 0);
    const estimate = quantity * Number(activeTrade.price || 0);
    if ($('tradeEstimate')) $('tradeEstimate').textContent = `Estimated order value: ${RUPEE_SYMBOL}${estimate.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
    const submit = document.querySelector('#tradeForm .trade-submit');
    if (submit) submit.textContent = side === 'BUY' ? 'Review Buy Order' : 'Review Sell Order';
    if ($('tradeMessage') && !(side === 'SELL' && activeTrade.holdings <= 0)) $('tradeMessage').textContent = '';
}
window.openTradePage = async function(symbol, side = 'BUY', price = 0) {
    activeTrade = { symbol: String(symbol || '').toUpperCase().split('.')[0], side, price: Number(price) || 0, balance: 0, holdings: 0 };
    try {
        const response = await fetch(`/api/trading/context?symbol=${encodeURIComponent(activeTrade.symbol)}`, {cache: 'no-store'});
        const data = await response.json();
        if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Trading account unavailable.');
        activeTrade.price = Number(data.price) || activeTrade.price;
        activeTrade.balance = Number(data.balance) || 0;
        activeTrade.holdings = Number(data.holding_quantity) || 0;
        if (side === 'SELL' && activeTrade.holdings <= 0) {
            window.alert(`You do not hold ${activeTrade.symbol}.`);
            return;
        }
        switchTab('trade');
        if ($('tradeSymbol')) $('tradeSymbol').value = activeTrade.symbol;
        if ($('tradePrice')) $('tradePrice').textContent = `${RUPEE_SYMBOL}${activeTrade.price.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
        document.querySelectorAll('input[name="tradeSide"]').forEach(input => { input.checked = input.value === side; });
        if ($('tradeBalance')) $('tradeBalance').textContent = `${RUPEE_SYMBOL}${activeTrade.balance.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
        if ($('tradeHoldings')) $('tradeHoldings').textContent = activeTrade.holdings;
        if ($('tradeQuantity')) $('tradeQuantity').value = side === 'SELL' ? activeTrade.holdings : '1';
        updateTradeForm();
    } catch (error) {
        switchTab('trade');
        if ($('tradeSymbol')) $('tradeSymbol').value = activeTrade.symbol;
        if ($('tradeMessage')) $('tradeMessage').textContent = error.message;
    }
};
document.addEventListener('DOMContentLoaded', () => {
    initFilterEngine();
    wirePortfolioOrderHistory();
    $('portfolioAllocationMode')?.addEventListener('change', event => { portfolioAllocationMode = event.target.value; renderPortfolioAllocation(latestPortfolioData); });
    document.querySelectorAll('input[name="tradeSide"]').forEach(input => input.addEventListener('change', updateTradeForm));
    $('tradeQuantity')?.addEventListener('input', updateTradeForm);
    $('tradeForm')?.addEventListener('submit', async event => {
        event.preventDefault();
        const side = document.querySelector('input[name="tradeSide"]:checked')?.value || 'BUY';
        const quantity = Number($('tradeQuantity').value);
        const price = Number(activeTrade.price);
        const total = quantity * price;
        if (!Number.isFinite(quantity) || quantity <= 0) { $('tradeMessage').textContent = 'Enter a quantity greater than zero.'; return; }
        if (side === 'BUY' && total > activeTrade.balance) { $('tradeMessage').textContent = 'Insufficient balance for this order.'; return; }
        if (side === 'SELL' && quantity > activeTrade.holdings) { $('tradeMessage').textContent = `You can sell at most ${activeTrade.holdings} shares.`; return; }
        if (!window.confirm(`Confirm ${side} ${quantity} ${activeTrade.symbol} at ${RUPEE_SYMBOL}${price.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}?`)) return;
        const submit = document.querySelector('#tradeForm .trade-submit'); submit.disabled = true;
        try {
            const response = await fetch('/api/trading/execute', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({symbol: activeTrade.symbol, trade_type: side, quantity, price})});
            const data = await response.json();
            if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Order could not be placed.');
            $('tradeMessage').textContent = data.message;
            await loadWatchlistData(activeWatchlistId);
            switchTab('portfolio');
            await loadPortfolioData();
        } catch (error) { $('tradeMessage').textContent = error.message; }
        finally { submit.disabled = false; }
    });
});

const portfolioMoney = value => `${RUPEE_SYMBOL}${Number(value || 0).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
const portfolioSignedMoney = value => `${Number(value || 0) >= 0 ? '+' : '-'}${portfolioMoney(Math.abs(Number(value || 0)))}`;let portfolioOrders = [], portfolioOrderPage = 1;
const portfolioOrdersPerPage = 10;
const orderText = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function focusPortfolioOrderHistory() { $('portfolioOrderHistory')?.scrollIntoView({behavior:'smooth', block:'start'}); }
function portfolioOrderDate(value) { return value ? new Date(value).toLocaleString(undefined, {day:'2-digit', month:'short', year:'numeric', hour:'numeric', minute:'2-digit'}) : '—'; }
function filteredPortfolioOrders() { const search = ($('portfolioOrderSearch')?.value || '').trim().toLowerCase(), status = $('portfolioOrderStatus')?.value || '', side = $('portfolioOrderSide')?.value || '', from = $('portfolioOrderFrom')?.value || '', to = $('portfolioOrderTo')?.value || ''; return portfolioOrders.filter(order => { const haystack = [order.symbol, order.company_name, order.id, order.client_order_id].join(' ').toLowerCase(), day = order.timestamp ? order.timestamp.slice(0,10) : ''; return (!search || haystack.includes(search)) && (!status || order.status === status) && (!side || order.trade_type === side) && (!from || day >= from) && (!to || day <= to); }); }
function renderPortfolioOrders() { const body = $('portfolio-orders-body'), all = filteredPortfolioOrders(), pages = Math.max(1, Math.ceil(all.length / portfolioOrdersPerPage)); portfolioOrderPage = Math.min(portfolioOrderPage, pages); const rows = all.slice((portfolioOrderPage - 1) * portfolioOrdersPerPage, portfolioOrderPage * portfolioOrdersPerPage); if ($('portfolioOrderCount')) $('portfolioOrderCount').textContent = `${all.length} order${all.length === 1 ? '' : 's'}`; if ($('portfolioOrderPageInfo')) $('portfolioOrderPageInfo').textContent = all.length ? `Page ${portfolioOrderPage} of ${pages}` : 'No orders match the selected filters'; if ($('portfolioOrderPrev')) $('portfolioOrderPrev').disabled = portfolioOrderPage <= 1; if ($('portfolioOrderNext')) $('portfolioOrderNext').disabled = portfolioOrderPage >= pages; if (!body) return; body.innerHTML = rows.length ? rows.map(order => `<tr class="portfolio-clickable-row" onclick="openPortfolioOrderDetails(${Number(order.id)})"><td>${portfolioOrderDate(order.timestamp)}</td><td><strong>#${orderText(order.id)}</strong></td><td>${orderText(order.client_order_id || '—')}</td><td><strong>${orderText(order.company_name || order.symbol)}</strong><span class="portfolio-symbol">${orderText(order.symbol)}</span></td><td><span class="portfolio-order-badge ${order.trade_type === 'BUY' ? 'buy' : 'sell'}">${orderText(order.trade_type)}</span></td><td>${Number(order.quantity).toLocaleString('en-IN')}</td><td>${Number(order.executed_quantity).toLocaleString('en-IN')}</td><td>${Number(order.remaining_quantity).toLocaleString('en-IN')}</td><td>${portfolioMoney(order.price)}</td><td>${portfolioMoney(order.executed_price)}</td><td>${orderText(order.order_type)}</td><td><span class="portfolio-order-status ${order.status.toLowerCase()}">${orderText(order.status)}</span></td></tr>`).join('') : `<tr><td colspan="12" class="portfolio-empty">${portfolioOrders.length ? 'No orders match the selected filters.' : 'No orders have been placed yet.'}</td></tr>`; }
window.openPortfolioOrderDetails = function(id) { const order = portfolioOrders.find(item => Number(item.id) === Number(id)); if (!order) return; $('portfolioOrderModalTitle').textContent = `Order #${order.id}`; $('portfolioOrderModalSubtitle').textContent = `${order.company_name || order.symbol} · ${portfolioOrderDate(order.timestamp)}`; $('portfolioOrderModalBody').innerHTML = `<div class="detail-grid"><div class="detail-metric"><span class="detail-label">Stock symbol</span><span class="detail-val">${orderText(order.symbol)}</span></div><div class="detail-metric"><span class="detail-label">Company</span><span class="detail-val">${orderText(order.company_name || '—')}</span></div><div class="detail-metric"><span class="detail-label">Buy / Sell</span><span class="detail-val">${orderText(order.trade_type)}</span></div><div class="detail-metric"><span class="detail-label">Status</span><span class="detail-val">${orderText(order.status)}</span></div><div class="detail-metric"><span class="detail-label">Quantity</span><span class="detail-val">${Number(order.quantity).toLocaleString('en-IN')}</span></div><div class="detail-metric"><span class="detail-label">Executed quantity</span><span class="detail-val">${Number(order.executed_quantity).toLocaleString('en-IN')}</span></div><div class="detail-metric"><span class="detail-label">Order price</span><span class="detail-val">${portfolioMoney(order.price)}</span></div><div class="detail-metric"><span class="detail-label">Executed price</span><span class="detail-val">${portfolioMoney(order.executed_price)}</span></div><div class="detail-metric"><span class="detail-label">Order type</span><span class="detail-val">${orderText(order.order_type)}</span></div><div class="detail-metric"><span class="detail-label">Client order ID</span><span class="detail-val">${orderText(order.client_order_id || '—')}</span></div></div><h3 class="portfolio-order-detail-heading">Status timeline</h3><div class="portfolio-order-timeline"><div><strong>${orderText(order.status)}</strong><span>${portfolioOrderDate(order.timestamp)}</span></div></div><p class="portfolio-order-unavailable">Fees, commission, and settlement information are not available for this order.</p>`; $('portfolioOrderModal').style.display = 'flex'; };
window.closePortfolioOrderDetails = function() { if ($('portfolioOrderModal')) $('portfolioOrderModal').style.display = 'none'; };
function wirePortfolioOrderHistory() { ['portfolioOrderSearch','portfolioOrderStatus','portfolioOrderSide','portfolioOrderFrom','portfolioOrderTo'].forEach(id => $(id)?.addEventListener('input', () => { portfolioOrderPage = 1; renderPortfolioOrders(); })); $('portfolioOrderPrev')?.addEventListener('click', () => { portfolioOrderPage--; renderPortfolioOrders(); }); $('portfolioOrderNext')?.addEventListener('click', () => { portfolioOrderPage++; renderPortfolioOrders(); }); }
window.openPortfolioAnalytics = function(force) {
    const panel = $('portfolioAnalyticsPanel');
    if (!panel) return;
    const shouldOpen = typeof force === 'boolean' ? force : panel.hidden;
    panel.hidden = !shouldOpen;
    if (shouldOpen) panel.scrollIntoView({behavior: 'smooth', block: 'start'});
};
window.openPortfolioPosition = function(symbol) {
    if (symbol) openCompanyDetailsPage(symbol);
};
window.openPortfolioOrder = function(symbol, price) {
    if (symbol) openTradePage(symbol, 'BUY', Number(price) || 0);
};
function renderPortfolioBreakdown(targetId, rows) {
    const target = $(targetId);
    if (!target) return;
    target.innerHTML = rows?.length ? rows.map(row => `<div class="portfolio-breakdown-row" style="--allocation:${Math.max(0, Math.min(100, row.percentage))}%"><span><i></i>${row.name}</span><strong>${row.percentage.toFixed(2)}%</strong></div>`).join('') : '<div class="portfolio-empty">No allocation data yet.</div>';
}
let latestPortfolioData = null;
let portfolioAllocationMode = 'sector';
const allocationColors = ['#5145e5', '#3b82f6', '#8b5cf6', '#14b8a6', '#f59e0b', '#ec4899', '#64748b'];
function renderPortfolioAllocation(data) {
    const target = $('portfolioAllocationChart');
    if (!target) return;
    const positions = data?.positions || [];
    const rows = portfolioAllocationMode === 'company'
        ? positions.map(pos => ({name: pos.name || pos.symbol, value: Number(pos.market_value || 0)})).sort((a,b) => b.value - a.value)
        : (data?.analytics?.sectors || []).map(row => ({name: row.name, value: Number(row.value || 0)}));
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    if (!rows.length || total <= 0) {
        target.innerHTML = '<div class="portfolio-empty">No holdings yet.</div>';
        return;
    }
    let cursor = 0;
    const slices = rows.map((row, index) => {
        const percentage = row.value / total * 100;
        const start = cursor;
        cursor += percentage;
        return {...row, percentage, color: allocationColors[index % allocationColors.length], start, end: cursor};
    });
    const gradient = slices.map(row => `${row.color} ${row.start}% ${row.end}%`).join(', ');
    target.innerHTML = `<div class="portfolio-allocation-visual"><div class="portfolio-donut portfolio-donut-rich" style="--donut-background:conic-gradient(${gradient})"><div class="portfolio-donut-center"><strong>${portfolioMoney(total)}</strong><span>Total Value</span></div></div><div class="portfolio-allocation-legend">${slices.map(row => `<div class="portfolio-allocation-row"><span class="portfolio-allocation-name"><i style="background:${row.color}"></i>${row.name}</span><strong>${row.percentage.toFixed(1)}%</strong><b>${portfolioMoney(row.value)}</b></div>`).join('')}</div></div>`;
}
async function loadPortfolioData() {
    try {
        const resp = await fetch('/portfolio/', {cache: 'no-store'});
        const data = await resp.json();
        if (!resp.ok || data.status !== 'success') throw new Error(data.message || 'Portfolio data unavailable.');
        const cash = data.cash_summary || {};
        if ($('portfolioTotalValue')) $('portfolioTotalValue').textContent = portfolioMoney(data.total_value);
        if ($('portfolioTodayPnl')) $('portfolioTodayPnl').textContent = portfolioSignedMoney(data.today_pnl);
        if ($('portfolioOverallPnl')) $('portfolioOverallPnl').textContent = portfolioSignedMoney(data.total_pnl);
        if ($('portfolioOverallCost')) $('portfolioOverallCost').textContent = `Cost basis ${portfolioMoney(data.total_cost)}`;
        if ($('portfolioNetBalance')) $('portfolioNetBalance').textContent = portfolioMoney(cash.net_balance);
        if ($('portfolioAvailableCash')) $('portfolioAvailableCash').textContent = portfolioMoney(cash.available_cash);
        if ($('portfolioOutstandingBuy')) $('portfolioOutstandingBuy').textContent = portfolioMoney(cash.outstanding_buy_amount);
        if ($('portfolioBlockedAmount')) $('portfolioBlockedAmount').textContent = portfolioMoney(cash.other_blocked_amount);
        if ($('portfolioHoldingsCount')) $('portfolioHoldingsCount').textContent = `${data.holdings_count || 0} holdings`;
        const positions = data.positions || [];
        const body = $('portfolio-table-body');
        if (body) body.innerHTML = positions.length ? positions.map(pos => `<tr class="portfolio-clickable-row" onclick="openPortfolioPosition('${pos.symbol}')"><td><strong>${pos.name || pos.symbol}</strong><span class="portfolio-symbol">${pos.symbol}</span></td><td>${pos.quantity.toLocaleString('en-IN')}</td><td>${portfolioMoney(pos.average_price)}</td><td>${portfolioMoney(pos.current_price)}</td><td><strong>${portfolioMoney(pos.market_value)}</strong></td><td class="${pos.change >= 0 ? 'portfolio-positive' : 'portfolio-negative'}">${portfolioSignedMoney(pos.change)} <small>(${Number(pos.change_pct || 0).toFixed(2)}%)</small></td><td class="${pos.is_gain ? 'portfolio-positive' : 'portfolio-negative'}">${portfolioSignedMoney(pos.pnl)} <small>(${Number(pos.pnl_pct || 0).toFixed(2)}%)</small></td><td>${Number(pos.market_value / (data.total_value || 1) * 100).toFixed(2)}%</td><td><button type="button" class="portfolio-row-action" onclick="event.stopPropagation(); openPortfolioOrder('${pos.symbol}', ${pos.current_price})">Trade</button></td></tr>`).join('') : '<tr><td colspan="9" class="portfolio-empty">No holdings yet. Buy a stock from your Watchlist to see it here.</td></tr>';
        portfolioOrders = (data.orders || []).slice().sort((a,b) => String(b.timestamp || '').localeCompare(String(a.timestamp || ''))); portfolioOrderPage = 1; renderPortfolioOrders();
        latestPortfolioData = data;
        renderPortfolioAllocation(data);
        renderPortfolioBreakdown('portfolioSectorAllocation', data.analytics?.sectors || []);
        renderPortfolioBreakdown('portfolioIndustryAllocation', data.analytics?.industries || []);
    } catch (err) {
        console.error('Portfolio fetch error:', err);
        const body = $('portfolio-table-body');
        if (body) body.innerHTML = `<tr><td colspan="9" class="portfolio-empty">${err.message || 'Portfolio data unavailable.'}</td></tr>`;
        if ($('portfolio-orders-body')) $('portfolio-orders-body').innerHTML = `<tr><td colspan="12" class="portfolio-empty">${err.message || 'Order history unavailable.'}</td></tr>`;
        if ($('portfolioOrderCount')) $('portfolioOrderCount').textContent = 'Unable to load orders';
    }
}

/* ── DOMContentLoaded — Wire All Event Listeners ───────────── */
let editingAlertId = null;
function openAlertModal(symbol = currentSymbol, name = currentStockData?.name) {
    const modal = $('alertModalOverlay'); if (!modal) return;
    editingAlertId = null; if ($('alertId')) $('alertId').value = '';
    $('alertCompany').value = name || symbol || '';
    $('alertSymbol').value = (symbol || '').toUpperCase().replace('.NS','').replace('.BO','');
    if ($('alertModalTitle')) $('alertModalTitle').textContent = `Alerts for ${name || symbol || 'Company'}`;
    modal.style.display='flex';
}
function closeAlertModal(){if($('alertModalOverlay'))$('alertModalOverlay').style.display='none';}
function setAlertPreset(type, condition, target=''){
    if($('alertType'))$('alertType').value=type; if($('alertCondition'))$('alertCondition').value=condition; if(target!== '')$('alertTarget').value=target; document.querySelectorAll('.alert-preset').forEach(x=>x.classList.remove('selected')); event?.currentTarget?.classList.add('selected');
}
function alertText(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function alertDate(value) { return value ? new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}) : '-'; }
async function loadAlerts() {
    try {
        const response = await fetch('/api/alerts');
        const data = await response.json();
        const alerts = data.alerts || [];
        const active = alerts.filter(alert => alert.is_active);
        const activeList = $('alerts-active-list');
        const historyList = $('alerts-history-list');
        if ($('alertsActiveCount')) $('alertsActiveCount').textContent = active.length;
        if (activeList) {
            activeList.innerHTML = alerts.map(alert => {
                const paused = alert.is_active ? '' : ' is-paused';
                const condition = alert.condition === 'ABOVE' ? 'Price goes above' : 'Price falls below';
                return '<article class="alert-management-card'+paused+'"><div class="alert-management-main"><div class="alert-stock-mark">'+alertText((alert.symbol || 'A').charAt(0))+'</div><div><strong>'+alertText(alert.company_name || alert.symbol)+'</strong><span>'+alertText(alert.symbol)+' · '+alertText(alert.alert_type || 'PRICE')+'</span></div></div><div class="alert-management-rule"><span>Condition</span><strong>'+alertText(condition)+' '+Number(alert.target_value).toLocaleString('en-IN')+'</strong></div><span class="alert-management-status '+(alert.is_active?'active':'paused')+'">'+alertText(alert.status)+'</span><div class="alert-management-actions"><button class="btn-sm btn-outline" onclick="editAlert('+alert.id+')">Edit</button><button class="btn-sm btn-outline" onclick="toggleAlert('+alert.id+','+(!alert.is_active)+')">'+(alert.is_active?'Pause':'Resume')+'</button><button class="btn-sm btn-danger-outline" onclick="deleteAlert('+alert.id+')">Delete</button></div></article>';
            }).join('');
        }
        if ($('alerts-empty')) $('alerts-empty').style.display = alerts.length ? 'none' : 'flex';
        if (historyList) {
            historyList.innerHTML = (data.history || []).map(item => '<div class="alert-history-row"><div><strong>'+alertText(item.company_name || item.symbol)+'</strong><span>'+alertText(item.condition)+' '+alertText(item.target_value)+'</span></div><span>'+alertText(item.actual_value)+'</span><time>'+alertDate(item.triggered_at)+'</time><span class="alert-management-status '+(item.status === 'TRIGGERED' ? 'triggered' : 'paused')+'">'+alertText(item.status)+'</span></div>').join('');
        }
        if ($('alerts-history-empty')) $('alerts-history-empty').style.display = (data.history || []).length ? 'none' : 'flex';
    } catch (error) {
        console.error('Alert load failed', error);
        if ($('alertsInlineMessage')) { $('alertsInlineMessage').textContent = 'Unable to load alerts. Please try again.'; $('alertsInlineMessage').className = 'alerts-inline-message error'; }
    }
}
async function toggleAlert(id,active){await fetch('/api/alerts/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({is_active:active})});loadAlerts();}
async function deleteAlert(id){if(!confirm('Delete this alert?'))return;await fetch('/api/alerts/'+id,{method:'DELETE'});loadAlerts();}
async function editAlert(id){const r=await fetch('/api/alerts');const a=(await r.json()).alerts.find(x=>x.id===id);if(!a)return;openAlertModal(a.symbol,a.company_name);editingAlertId=id;$('alertId').value=id;$('alertType').value=a.alert_type;$('alertCondition').value=a.condition;$('alertTarget').value=a.target_value;$('alertFrequency').value=a.frequency;$('alertStatus').value=a.is_active?'ACTIVE':'INACTIVE';}

let activeUser = { email: 'demo@marketbuddy.com', username: 'demo' };

function renderProfile(data) {
    if (!data) return;
    activeUser = { ...activeUser, ...data };
    const fullName = [data.first_name, data.last_name].filter(Boolean).join(' ');
    const displayName = fullName || data.username || data.email || 'User';
    if ($('userEmail')) $('userEmail').textContent = data.email || displayName;
    if ($('userAvatar')) $('userAvatar').textContent = displayName.charAt(0).toUpperCase();
    if ($('profileViewAvatar')) $('profileViewAvatar').textContent = displayName.charAt(0).toUpperCase();
    [['profileUsername', data.username], ['profileEmail', data.email], ['profileFirstName', data.first_name], ['profileLastName', data.last_name], ['profileBio', data.bio], ['profileRole', data.role]].forEach(([id, value]) => { if ($(id)) $(id).textContent = value || '—'; });
}

async function loadProfile() {
    try {
        const response = await fetch('/profile/me');
        if (!response.ok) throw new Error('Profile unavailable');
        renderProfile(await response.json());
    } catch (error) {
        renderProfile(activeUser);
        if ($('profileMessage')) { $('profileMessage').textContent = 'Profile details are ready.'; $('profileMessage').className = 'msg-banner success'; }
    }
}
document.addEventListener('DOMContentLoaded', () => {
    wirePortfolioOrderHistory();
    setupMarketBuddyTheme();

    const restoreSession = async () => {
        if (!$('auth-wrapper') || !$('app-shell')) return;
        try {
            const response = await fetch('/profile/me', { headers: { Accept: 'application/json' } });
            if (!response.ok) return;
            activeUser = await response.json();
            renderProfile(activeUser);
            $('auth-wrapper').style.display = 'none';
            $('app-shell').style.display = 'flex';
            const returnTab = localStorage.getItem('marketbuddy-return-tab') || 'dashboard';
            const pendingCompanySymbol = localStorage.getItem('marketbuddy-open-symbol');
            localStorage.removeItem('marketbuddy-return-tab');
            localStorage.removeItem('marketbuddy-open-symbol');
            switchTab(returnTab);
            if (pendingCompanySymbol) openCompanyDetailsPage(pendingCompanySymbol);
        } catch (error) {
            console.warn('Session restore unavailable:', error);
        }
    };
    restoreSession();

    // ── Navigation ───────────────────────────────────────────
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', e => {
            e.preventDefault();
            const tabId = item.getAttribute('data-tab');
            if (tabId) switchTab(tabId);
        });
    });

    const alertDeliveryButtons = document.querySelectorAll('.alerts-channel');
    alertDeliveryButtons.forEach(button => button.addEventListener('click', () => {
        alertDeliveryButtons.forEach(item => item.classList.remove('active'));
        button.classList.add('active');
    }));
    $('alertsInlineForm')?.addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!form.reportValidity()) return;
        const message = $('alertsInlineMessage');
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        submit.textContent = 'Creating...';
        message.textContent = '';
        try {
            const response = await fetch('/api/alerts', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({
                symbol: $('alertsSymbol').value.trim(), company_name: $('alertsSymbol').value.trim().toUpperCase(),
                alert_type: 'PRICE', condition: $('alertsCondition').value, target_value: $('alertsTarget').value,
                is_active: true, delivery_channel: document.querySelector('.alerts-channel.active')?.dataset.alertChannel || 'IN_APP'
            })});
            const data = await response.json();
            if (!response.ok || data.status === 'error') throw new Error(data.message || 'Unable to create alert.');
            form.reset();
            document.querySelectorAll('.alerts-channel').forEach(item => item.classList.toggle('active', item.dataset.alertChannel === 'IN_APP'));
            message.textContent = 'Alert created successfully.';
            message.className = 'alerts-inline-message success';
            loadAlerts();
        } catch (error) {
            message.textContent = error.message;
            message.className = 'alerts-inline-message error';
        } finally {
            submit.disabled = false;
            submit.textContent = 'Create alert';
        }
    });
    $('alertForm')?.addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!form.reportValidity()) return;
        const id = $('alertId').value;
        const body = {symbol: $('alertSymbol').value, company_name: $('alertCompany').value.trim(), alert_type: $('alertType').value, condition: $('alertCondition').value, target_value: $('alertTarget').value, frequency: $('alertFrequency').value, is_active: $('alertStatus').value === 'ACTIVE'};
        try {
            const response = await fetch(id ? '/api/alerts/' + id : '/api/alerts', {method: id ? 'PATCH' : 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)});
            const data = await response.json();
            if (!response.ok || data.status === 'error') throw new Error(data.message || 'Unable to save alert.');
            closeAlertModal();
            loadAlerts();
        } catch (error) {
            alert(error.message);
        }
    });    // Profile dropdown
    const profileTrigger = $('profileTrigger');
    const profileDropdown = $('profileDropdown');
    const closeProfileDropdown = () => { profileDropdown?.classList.remove('open'); profileTrigger?.setAttribute('aria-expanded', 'false'); };
    profileTrigger?.addEventListener('click', event => { event.stopPropagation(); const open = profileDropdown?.classList.toggle('open'); profileTrigger.setAttribute('aria-expanded', String(Boolean(open))); });
    $('profileLink')?.addEventListener('click', () => { localStorage.setItem('marketbuddy-return-tab', document.querySelector('.nav-item.active')?.getAttribute('data-tab') || 'dashboard'); closeProfileDropdown(); });
    $('settingsLink')?.addEventListener('click', event => { event.preventDefault(); closeProfileDropdown(); switchTab('profile'); loadProfile(); });
    document.addEventListener('click', event => { if (!event.target.closest('#profileMenu')) closeProfileDropdown(); });
    // ── Timeframe Pill Buttons ────────────────────────────────
    document.querySelectorAll('#timeframePills .cd-pill').forEach(btn => {
        btn.addEventListener('click', e => {
            e.preventDefault();
            if (btn.id === 'toggleCustomDateBtn') {
                const bar = $('customDateBar');
                document.querySelectorAll('#timeframePills .cd-pill').forEach(pill => pill.classList.remove('active'));
                btn.classList.add('active');
                if (bar) bar.style.display = 'flex';
                return;
            }
            const period = btn.getAttribute('data-period');
            if (period && currentSymbol) {
                if ($('customDateBar')) $('customDateBar').style.display = 'none';
                openCompanyDetailsPage(currentSymbol, period, null, null, true);
            }
        });
    });

    // ── Custom Date Range ─────────────────────────────────────
    const applyCustomDateBtn = $('applyCustomDateBtn');
    if (applyCustomDateBtn) {
        applyCustomDateBtn.addEventListener('click', () => {
            const s = $('startDatePicker')?.value;
            const e = $('endDatePicker')?.value;
            if (s && e && s <= e && currentSymbol) openCompanyDetailsPage(currentSymbol, 'CUSTOM', s, e, true);
        });
    }

    // ── Series Toggle Checkboxes ──────────────────────────────
    ['chkPrice','chk50Dma','chk200Dma','chkVolume'].forEach(id => {
        const el = $(id);
        if (el) el.addEventListener('change', () => renderScreenerChart(currentHistoryData));
    });

    // ── Mode Buttons (Price / PE / Alerts) ───────────────────
    ['btnModePrice','btnModePe'].forEach(bId=>{const btn=$(bId);btn?.addEventListener('click',()=>{['btnModePrice','btnModePe'].forEach(x=>$(x)?.classList.remove('active'));btn.classList.add('active');const peActive=bId==='btnModePe';$('peSeriesControls')?.classList.toggle('visible',peActive);$('priceSeriesControls')?.classList.toggle('hidden',peActive);renderScreenerChart(currentHistoryData);});});
    document.querySelectorAll('.pe-series-toggle').forEach(btn=>btn.addEventListener('click',()=>{const key=btn.dataset.series;peSeriesState[key]=!peSeriesState[key];btn.classList.toggle('selected',peSeriesState[key]);renderScreenerChart(currentHistoryData);}));
    $('btnModeAlerts')?.addEventListener('click',()=>openAlertModal(currentSymbol,currentStockData?.name));

    // ── Company Details Switcher ──────────────────────────────
    // Shared company autocomplete for Find Stock and Company Details.
    function setupCompanyAutocomplete(inputId, dropdownId, onSelect) {
        const input = $(inputId), dropdown = $(dropdownId); if (!input || !dropdown) return;
        let timer = null, requestId = 0, results = [], activeIndex = -1;
        const close = () => { dropdown.innerHTML = ''; dropdown.classList.remove('open'); activeIndex = -1; };
        const recordCompanySearch = item => { if (!item || !item.symbol) return; fetch('/profile/searches', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: item.company_name, symbol: item.symbol}) }).catch(() => {}); };
        const choose = item => { if (!item) return; input.value = item.company_name; close(); recordCompanySearch(item); onSelect(item); };
        const render = items => { results = items || []; activeIndex = -1; dropdown.innerHTML = ''; if (!results.length) { const empty = document.createElement('div'); empty.className = 'company-autocomplete-empty'; empty.textContent = 'No matching companies'; dropdown.appendChild(empty); dropdown.classList.add('open'); return; } results.forEach((item, index) => { const option = document.createElement('button'); option.type = 'button'; option.className = 'company-autocomplete-option'; option.setAttribute('role', 'option'); option.textContent = item.company_name; option.addEventListener('mousedown', event => { event.preventDefault(); choose(item); }); dropdown.appendChild(option); }); dropdown.classList.add('open'); };
        const search = async () => { const query = input.value.trim(), id = ++requestId; if (!query) { close(); return; } try { const response = await fetch(`/watchlists/search_autocomplete?q=${encodeURIComponent(query)}`); const data = await response.json(); if (id === requestId) render(data.results || []); } catch (error) { if (id === requestId) close(); console.error('Company autocomplete failed:', error); } };
        input.addEventListener('input', () => { results = []; clearTimeout(timer); timer = setTimeout(search, 120); }); input.addEventListener('focus', () => { if (input.value.trim()) search(); });
        input.addEventListener('keydown', event => { if (!dropdown.classList.contains('open')) return; if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); activeIndex = event.key === 'ArrowDown' ? Math.min(activeIndex + 1, results.length - 1) : Math.max(activeIndex - 1, 0); dropdown.querySelectorAll('.company-autocomplete-option').forEach((option, index) => option.classList.toggle('active', index === activeIndex)); } else if (event.key === 'Enter' && activeIndex >= 0) { event.preventDefault(); choose(results[activeIndex]); } else if (event.key === 'Escape') close(); });
        input.addEventListener('blur', () => setTimeout(close, 160)); return { getResults: () => results };
    }
    const cdSwitchInput = $('cdSwitchInput'); const cdAutocomplete = setupCompanyAutocomplete('cdSwitchInput', 'cdSwitchDropdown', item => openCompanyDetailsPage(item.symbol));
    cdSwitchInput?.addEventListener('keydown', event => { if (event.key === 'Enter' && !cdAutocomplete?.getResults().length && cdSwitchInput.value.trim()) openCompanyDetailsPage(cdSwitchInput.value.trim()); });

    const showRegister = $('showRegister');
    const showLogin = $('showLogin');
    const loginBox = $('login-box');
    const registerBox = $('register-box');
    showRegister?.addEventListener('click', e => { e.preventDefault(); loginBox.style.display='none'; registerBox.style.display='block'; });
    showLogin?.addEventListener('click', e => { e.preventDefault(); registerBox.style.display='none'; loginBox.style.display='block'; });

    // ── Login Submit ──────────────────────────────────────────
    const loginForm = $('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', async e => {
            e.preventDefault();
            const email = $('email').value;
            try { const response = await fetch('/auth/login', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({email, password: $('password').value}) }); if (response.ok) { activeUser = await response.json(); renderProfile(activeUser); } } catch (error) { console.warn('Login sync unavailable:', error); }
            if ($('userEmail')) $('userEmail').textContent = email;
            if ($('userAvatar')) $('userAvatar').textContent = email.charAt(0).toUpperCase();
            $('auth-wrapper').style.display = 'none';
            $('app-shell').style.display = 'flex';
            switchTab('dashboard');
        });
    }

    // ── Register Submit ───────────────────────────────────────
    const registerForm = $('registerForm');
    if (registerForm) {
        registerForm.addEventListener('submit', async e => {
            e.preventDefault();
            const email = $('regEmail').value;
            try { const response = await fetch('/auth/register', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({email, password: $('regPassword').value}) }); if (response.ok) { activeUser = await response.json(); renderProfile(activeUser); } } catch (error) { console.warn('Registration sync unavailable:', error); }
            if ($('userEmail')) $('userEmail').textContent = email;
            if ($('userAvatar')) $('userAvatar').textContent = email.charAt(0).toUpperCase();
            $('auth-wrapper').style.display = 'none';
            $('app-shell').style.display = 'flex';
            switchTab('dashboard');
        });
    }

    // ── Logout ────────────────────────────────────────────────
    const logoutBtn = $('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {            closeProfileDropdown();
            try { await fetch('/auth/logout'); } catch (error) { console.warn('Logout sync unavailable:', error); }
            $('app-shell').style.display = 'none';
            $('auth-wrapper').style.display = 'flex';
            if (loginBox) loginBox.style.display = 'block';
            if (registerBox) registerBox.style.display = 'none';
        });
    }

    // ── Find Stock Search ─────────────────────────────────────
    setupCompanyAutocomplete('stockSearchInput', 'stockSearchDropdown', item => openCompanyDetailsPage(item.symbol));

    // WATCHLIST BUTTON BINDINGS
    // ════════════════════════════════════════════════════════════

    // ① "+ New Watchlist" button → open Custom Watchlist modal
    const openNewWatchlistBtn = $('openNewWatchlistBtn');
    if (openNewWatchlistBtn) {
        openNewWatchlistBtn.addEventListener('click', () => {
            const inp = $('customWlName');
            if (inp) inp.value = '';
            openModal('customWatchlistModalOverlay');
            setTimeout(() => inp?.focus(), 150);
        });
    }

    // ② "Industry Watchlist" button → open Industry Watchlist modal
    const openIndustryWatchlistBtn = $('openIndustryWatchlistBtn');
    if (openIndustryWatchlistBtn) {
        openIndustryWatchlistBtn.addEventListener('click', () => {
            const nameInp = $('indWlName');
            if (nameInp) nameInp.value = '';
            openModal('industryWatchlistModalOverlay');
            setTimeout(() => nameInp?.focus(), 150);
        });
    }

    // ③ "Edit Columns" button → sync checkboxes, open modal
    const openEditColumnsBtn = $('openEditColumnsBtn');
    if (openEditColumnsBtn) {
        openEditColumnsBtn.addEventListener('click', () => {
            document.querySelectorAll('.chk-col-toggle').forEach(chk => {
                chk.checked = activeColumnsSet.has(chk.value);
            });
            openModal('editColumnsModalOverlay');
        });
    }

    // ④ "Done" inside Edit Columns → save and close
    const saveColumnsBtn = $('saveColumnsBtn');
    if (saveColumnsBtn) {
        saveColumnsBtn.addEventListener('click', () => {
            activeColumnsSet.clear();
            document.querySelectorAll('.chk-col-toggle:checked').forEach(chk => activeColumnsSet.add(chk.value));
            updateTableHeaderVisibility();
            renderWatchlistTable(allWatchlistItems);
            closeModal('editColumnsModalOverlay');
        });
    }

    // ⑤ "+ Add Stock" button → open Add Stock modal
    const openAddStockModalBtn = $('openAddStockModalBtn');
    if (openAddStockModalBtn) {
        openAddStockModalBtn.addEventListener('click', () => {
            selectedStockSymbol = null;
            const inp = $('addStockSearchInput');
            if (inp) inp.value = '';
            const selBox = $('addStockSelectedBox');
            if (selBox) selBox.style.display = 'none';
            const confirmBtn = $('confirmAddStockBtn');
            if (confirmBtn) confirmBtn.disabled = true;
            const dd = $('addStockAutocompleteDropdown');
            if (dd) { dd.innerHTML = ''; dd.style.display = 'none'; }
            openModal('addStockModalOverlay');
            setTimeout(() => inp?.focus(), 150);
        });
    }

    // ⑥ Autocomplete input — debounced, shows only company names
    const addStockSearchInput = $('addStockSearchInput');
    if (addStockSearchInput) {
        addStockSearchInput.addEventListener('input', () => {
            clearTimeout(autocompleteDebounce);
            autocompleteDebounce = setTimeout(async () => {
                const q = addStockSearchInput.value.trim();
                const dd = $('addStockAutocompleteDropdown');
                if (!dd) return;
                if (q.length < 1) { dd.innerHTML = ''; dd.style.display = 'none'; return; }
                try {
                    const resp = await fetch(`/watchlists/search_autocomplete?q=${encodeURIComponent(q)}`);
                    const data = await resp.json();
                    dd.innerHTML = '';
                    if (data.results && data.results.length > 0) {
                        data.results.forEach(r => {
                            const li = document.createElement('div');
                            li.className = 'wl-autocomplete-item';
                            li.textContent = r.company_name;
                            li.addEventListener('mousedown', e => {
                                e.preventDefault(); // prevent blur before click
                                selectedStockSymbol = r.symbol;
                                addStockSearchInput.value = r.company_name;
                                dd.style.display = 'none';
                                const selBox = $('addStockSelectedBox');
                                const selName = $('selectedCompanyName');
                                if (selBox) selBox.style.display = 'block';
                                if (selName) selName.textContent = r.company_name;
                                const confirmBtn = $('confirmAddStockBtn');
                                if (confirmBtn) confirmBtn.disabled = false;
                            });
                            dd.appendChild(li);
                        });
                        dd.style.display = 'block';
                    } else {
                        dd.innerHTML = '<div class="wl-autocomplete-item" style="color:var(--text-muted);cursor:default;">No results found</div>';
                        dd.style.display = 'block';
                    }
                } catch(err) { console.error('Autocomplete error:', err); }
            }, 200);
        });

        addStockSearchInput.addEventListener('blur', () => {
            setTimeout(() => {
                const dd = $('addStockAutocompleteDropdown');
                if (dd) dd.style.display = 'none';
            }, 200);
        });
    }

    // ⑦ "Add to Watchlist" confirm button
    const confirmAddStockBtn = $('confirmAddStockBtn');
    if (confirmAddStockBtn) {
        confirmAddStockBtn.addEventListener('click', async () => {
            const companyName = $('addStockSearchInput')?.value.trim();
            if (!companyName) return;
            confirmAddStockBtn.disabled = true;
            confirmAddStockBtn.textContent = 'Adding...';
            try {
                const resp = await fetch('/watchlists/add_stock', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ watchlist_id: activeWatchlistId, company: companyName })
                });
                const data = await resp.json();
                if (data.status === 'success') {
                    closeModal('addStockModalOverlay');
                    await loadWatchlistData(activeWatchlistId);
                } else {
                    confirmAddStockBtn.textContent = data.message || 'Error — try again';
                    setTimeout(() => { confirmAddStockBtn.textContent = 'Add to Watchlist'; confirmAddStockBtn.disabled = false; }, 2000);
                }
            } catch(err) {
                console.error('Add stock error:', err);
                confirmAddStockBtn.textContent = 'Network error';
                setTimeout(() => { confirmAddStockBtn.textContent = 'Add to Watchlist'; confirmAddStockBtn.disabled = false; }, 2000);
            }
        });
    }

    // ⑧ Create Custom Watchlist form submit
    const createCustomWatchlistForm = $('createCustomWatchlistForm');
    if (createCustomWatchlistForm) {
        createCustomWatchlistForm.addEventListener('submit', async e => {
            e.preventDefault();
            const name = $('customWlName')?.value.trim();
            if (!name) return;
            try {
                const resp = await fetch('/watchlists/create_custom', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ name })
                });
                const data = await resp.json();
                if (data.status === 'success') {
                    closeModal('customWatchlistModalOverlay');
                    activeWatchlistId = data.watchlist.id;
                    await loadWatchlistData(activeWatchlistId);
                }
            } catch(err) { console.error('Create custom watchlist error:', err); }
        });
    }

    $('confirmCompanyWatchlistBtn')?.addEventListener('click', async () => {
        if (!companyWatchlistSelection || !currentSymbol) return;
        const btn = $('confirmCompanyWatchlistBtn'), message = $('companyWatchlistPickerMessage'); btn.disabled = true; btn.textContent = 'Adding...'; message.textContent = '';
        try { const response = await fetch('/watchlists/add_stock', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ watchlist_id: companyWatchlistSelection, company: currentSymbol }) }); const data = await response.json();
            if (response.status === 409 || data.status === 'duplicate') { message.textContent = data.message || 'This company is already in the selected watchlist.'; message.className = 'company-watchlist-message warning'; return; }
            if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Could not add company');
            message.textContent = 'Company added to Watchlist successfully.'; message.className = 'company-watchlist-message success'; activeWatchlistId = companyWatchlistSelection; await loadWatchlistData(companyWatchlistSelection); setTimeout(closeCompanyWatchlistPicker, 850);
        } catch (error) { message.textContent = error.message || 'Could not add company to watchlist.'; message.className = 'company-watchlist-message error'; console.error('Company watchlist add error:', error); }
        finally { btn.textContent = 'Add Company'; if (message.classList.contains('warning') || message.classList.contains('error')) btn.disabled = false; }
    });
    $('createWatchlistFromCompanyBtn')?.addEventListener('click', () => { closeCompanyWatchlistPicker(); openModal('customWatchlistModalOverlay'); setTimeout(() => $('customWlName')?.focus(), 100); });

    // ⑨ Create Industry Watchlist form submit
    const createIndustryWatchlistForm = $('createIndustryWatchlistForm');
    if (createIndustryWatchlistForm) {
        createIndustryWatchlistForm.addEventListener('submit', async e => {
            e.preventDefault();
            const name = $('indWlName')?.value.trim();
            const sector = $('indWlSector')?.value;
            const minPrice = $('indWlMinPrice')?.value || null;
            const maxPrice = $('indWlMaxPrice')?.value || null;
            const marketCap = $('indWlMarketCap')?.value;
            try {
                const resp = await fetch('/watchlists/create_industry', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ name, sector, min_price: minPrice, max_price: maxPrice, market_cap: marketCap })
                });
                const data = await resp.json();
                if (data.status === 'success') {
                    closeModal('industryWatchlistModalOverlay');
                    activeWatchlistId = data.watchlist.id;
                    await loadWatchlistData(activeWatchlistId);
                }
            } catch(err) { console.error('Create industry watchlist error:', err); }
        });
    }

    // ⑩ Industry Filter popover toggle
    const toggleIndustryFilterBtn = $('toggleIndustryFilterBtn');
    const industryFilterPopover = $('industryFilterPopover');
    if (toggleIndustryFilterBtn && industryFilterPopover) {
        const positionIndustryPopover = () => {
            if (industryFilterPopover.style.display === 'none') return;
            const buttonRect = toggleIndustryFilterBtn.getBoundingClientRect();
            const viewportPadding = 8;
            const popoverRect = industryFilterPopover.getBoundingClientRect();
            let top = buttonRect.bottom + viewportPadding;
            if (top + popoverRect.height > window.innerHeight - viewportPadding && buttonRect.top - popoverRect.height - viewportPadding >= viewportPadding) top = buttonRect.top - popoverRect.height - viewportPadding;
            let left = buttonRect.right - popoverRect.width;
            left = Math.max(viewportPadding, Math.min(left, window.innerWidth - popoverRect.width - viewportPadding));
            top = Math.max(viewportPadding, Math.min(top, window.innerHeight - popoverRect.height - viewportPadding));
            industryFilterPopover.style.left = `${left}px`;
            industryFilterPopover.style.top = `${top}px`;
        };
        toggleIndustryFilterBtn.addEventListener('click', e => {
            e.stopPropagation();
            const visible = industryFilterPopover.style.display !== 'none';
            industryFilterPopover.style.display = visible ? 'none' : 'block';
            if (!visible) requestAnimationFrame(positionIndustryPopover);
        });
        industryFilterPopover.addEventListener('click', e => e.stopPropagation());
        document.addEventListener('click', e => { if (!e.target.closest('#industryFilterPopover') && !e.target.closest('#toggleIndustryFilterBtn')) industryFilterPopover.style.display = 'none'; });
        window.addEventListener('resize', positionIndustryPopover, {passive:true});
        window.addEventListener('scroll', positionIndustryPopover, {passive:true});
    }

    // ⑪ Check All checkbox
    const chkAllIndustry = $('chkAllIndustry');
    if (chkAllIndustry) {
        chkAllIndustry.addEventListener('change', () => {
            document.querySelectorAll('.chk-ind').forEach(c => c.checked = chkAllIndustry.checked);
        });
    }

    // ⑫ Apply industry filter
    const applyIndustryFilterBtn = $('applyIndustryFilterBtn');
    if (applyIndustryFilterBtn) {
        applyIndustryFilterBtn.addEventListener('click', () => {
            renderWatchlistTable(allWatchlistItems);
            if (industryFilterPopover) industryFilterPopover.style.display = 'none';
        });
    }

    const cancelIndustryFilterBtn = $('cancelIndustryFilterBtn');
    if (cancelIndustryFilterBtn) {
        cancelIndustryFilterBtn.addEventListener('click', () => {
            if (industryFilterPopover) industryFilterPopover.style.display = 'none';
        });
    }

    // ⑬ Export CSV
    const exportWatchlistCsvBtn = $('exportWatchlistCsvBtn');
    if (exportWatchlistCsvBtn) {
        exportWatchlistCsvBtn.addEventListener('click', () => {
            if (!allWatchlistItems || allWatchlistItems.length === 0) return;
            const headers = ['Company','Symbol','Sector','CMP','P/E','Mar Cap Cr','Div Yld %','NP Qtr Cr','Qtr Profit Var %','Sales Qtr Cr','Qtr Sales Var %','ROCE %'];
            const rows = allWatchlistItems.map(s => [
                `"${s.name}"`, s.symbol, `"${s.sector}"`, s.price, s.pe, s.market_cap,
                s.div_yield, s.np_qtr, s.qtr_profit_var, s.sales_qtr, s.qtr_sales_var, s.roce
            ]);
            const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
            const blob = new Blob([csv], {type:'text/csv'});
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `watchlist_${activeWatchlistId}_${new Date().toISOString().slice(0,10)}.csv`;
            a.click();
        });
    }

    // ── Auto-refresh every 30 seconds ──────────────────────────
    const refreshInterval = Math.max(5000, Number(window.MARKET_DATA_REFRESH_INTERVAL_MS) || 30000);
    setInterval(() => {
        const activeTab = document.querySelector('.nav-item.active');
        if (!activeTab) return;
        const tabId = activeTab.getAttribute('data-tab');
    if (tabId === 'dashboard') loadDashboardData();
        if (tabId === 'watchlist') loadWatchlistData(activeWatchlistId);
        if (tabId === 'portfolio') loadPortfolioData();
    if (tabId === 'filter-engine') loadFilterEngine();
        if (tabId === 'alerts') loadAlerts();
        if (tabId === 'company-details' && currentSymbol) openCompanyDetailsPage(currentSymbol, currentPeriod, null, null, true);
    }, refreshInterval);

}); // end DOMContentLoaded








