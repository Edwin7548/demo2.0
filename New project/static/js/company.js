let stockData = [];
let charts = {};
let allFundamentalsData = [];
let compareSelected = [];

document.addEventListener('DOMContentLoaded', () => {
    const dateRangeSelect = document.getElementById('dateRange');

    fetch(`/api/data/${encodeURIComponent(COMPANY_NAME)}`)
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                console.error(data.error);
                alert(`Error loading data: ${data.error}`);
                return;
            }
            stockData = data;
            updateDashboard(dateRangeSelect.value);
        })
        .catch(error => {
            console.error('Fetch error:', error);
            alert('Failed to connect to server.');
        });

    dateRangeSelect.addEventListener('change', event => {
        updateDashboard(event.target.value);
    });

    ['togglePrice', 'toggleVolume', 'toggleSMA', 'toggleRSI'].forEach(id => {
        const element = document.getElementById(id);
        if (!element) return;

        element.addEventListener('change', () => {
            if (!charts.mainChart) return;
            const datasetIndexMap = {
                togglePrice: 0,
                toggleVolume: 1,
                toggleSMA: 2,
                toggleRSI: 3
            };
            const meta = charts.mainChart.getDatasetMeta(datasetIndexMap[id]);
            meta.hidden = !element.checked;
            charts.mainChart.update();
        });
    });

    initFundamentalComparison();
});

function getFilteredData(range) {
    if (!stockData || stockData.length === 0) return [];

    const sorted = [...stockData].sort((a, b) => new Date(a.Date) - new Date(b.Date));
    const latestDate = new Date(sorted[sorted.length - 1].Date);
    const cutoffDate = new Date(latestDate);

    switch (range) {
        case '1m':
            cutoffDate.setMonth(cutoffDate.getMonth() - 1);
            break;
        case '3m':
            cutoffDate.setMonth(cutoffDate.getMonth() - 3);
            break;
        case '6m':
            cutoffDate.setMonth(cutoffDate.getMonth() - 6);
            break;
        case '1y':
            cutoffDate.setFullYear(cutoffDate.getFullYear() - 1);
            break;
        case '3y':
            cutoffDate.setFullYear(cutoffDate.getFullYear() - 3);
            break;
        case '5y':
            cutoffDate.setFullYear(cutoffDate.getFullYear() - 5);
            break;
        default:
            cutoffDate.setFullYear(cutoffDate.getFullYear() - 1);
            break;
    }

    return sorted.filter(row => new Date(row.Date) >= cutoffDate);
}

function updateDashboard(range) {
    const data = getFilteredData(range);
    renderTable(data);
    renderCharts(data);
}

function renderTable(data) {
    const tbody = document.getElementById('tableBody');
    tbody.innerHTML = '';
    if (data.length === 0) return;

    const row = data[data.length - 1];
    const dateObj = new Date(row.Date);
    const dateStr = dateObj.toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });

    const formatNumber = value => value
        ? parseFloat(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '-';

    const openValue = parseFloat(row.Open);
    const closeValue = parseFloat(row.Close);
    const price = row.Price ? `Rs. ${formatNumber(row.Price)}` : '-';

    let signalHtml = '-';
    if (!isNaN(openValue) && !isNaN(closeValue)) {
        if (closeValue > openValue) {
            signalHtml = '<span class="badge green">Bullish</span>';
        } else if (closeValue < openValue) {
            signalHtml = '<span class="badge red">Bearish</span>';
        } else {
            signalHtml = '<span class="badge blue">Neutral</span>';
        }
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
        <td>${dateStr}</td>
        <td>${formatNumber(row.Open)}</td>
        <td class="positive-cell">${formatNumber(row.High)}</td>
        <td class="negative-cell">${formatNumber(row.Low)}</td>
        <td>${formatNumber(row.Close)}</td>
        <td class="strong-cell">${price}</td>
        <td>${signalHtml}</td>
    `;
    tbody.appendChild(tr);
}

function renderCharts(data) {
    const labels = data.map(item => {
        const dateObj = new Date(item.Date);
        return dateObj.toLocaleDateString('en-IN', {
            month: 'short',
            day: 'numeric',
            year: '2-digit'
        });
    });

    const priceDataset = {
        label: 'Price (Rs.)',
        data: data.map(item => item.Price),
        borderColor: '#635bff',
        backgroundColor: 'rgba(99, 91, 255, 0.08)',
        borderWidth: 2,
        tension: 0.35,
        yAxisID: 'yPrice',
        hidden: !document.getElementById('togglePrice').checked,
        pointRadius: 0,
        pointHoverRadius: 4
    };

    const volumeDataset = {
        label: 'Volume',
        data: data.map(item => item.Volume),
        type: 'bar',
        backgroundColor: 'rgba(99, 91, 255, 0.18)',
        borderColor: 'rgba(99, 91, 255, 0.24)',
        yAxisID: 'yVolume',
        hidden: !document.getElementById('toggleVolume').checked,
        borderRadius: 4
    };

    const smaDataset = {
        label: 'SMA (14)',
        data: data.map(item => item.SMA),
        borderColor: '#14b8a6',
        borderWidth: 2,
        borderDash: [6, 4],
        tension: 0.35,
        yAxisID: 'yPrice',
        hidden: !document.getElementById('toggleSMA').checked,
        pointRadius: 0,
        pointHoverRadius: 4
    };

    const rsiDataset = {
        label: 'RSI',
        data: data.map(item => item.RSI),
        borderColor: '#f59e0b',
        borderWidth: 2,
        tension: 0.35,
        yAxisID: 'yRSI',
        hidden: !document.getElementById('toggleRSI').checked,
        pointRadius: 0,
        pointHoverRadius: 4
    };

    const options = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false },
            tooltip: {
                mode: 'index',
                intersect: false,
                backgroundColor: '#1f2937',
                titleColor: '#ffffff',
                bodyColor: '#e5e7eb',
                borderColor: 'rgba(99, 91, 255, 0.18)',
                borderWidth: 1,
                padding: 10
            }
        },
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        scales: {
            x: {
                grid: { color: 'rgba(148, 163, 184, 0.12)' },
                ticks: { color: '#64748b', maxTicksLimit: 12 }
            },
            yPrice: {
                type: 'linear',
                display: true,
                position: 'left',
                grid: { color: 'rgba(148, 163, 184, 0.12)' },
                ticks: { color: '#635bff' }
            },
            yVolume: {
                type: 'linear',
                display: true,
                position: 'right',
                grid: { drawOnChartArea: false },
                ticks: { color: '#8b5cf6' },
                suggestedMax: Math.max(...data.map(item => parseFloat(item.Volume) || 0), 0) * 3
            },
            yRSI: {
                type: 'linear',
                display: false,
                suggestedMin: 0,
                suggestedMax: 100
            }
        }
    };

    const ctx = document.getElementById('mainChart').getContext('2d');

    if (charts.mainChart) {
        charts.mainChart.data.labels = labels;
        charts.mainChart.data.datasets = [priceDataset, volumeDataset, smaDataset, rsiDataset];
        charts.mainChart.options = options;
        charts.mainChart.update();
    } else {
        charts.mainChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [priceDataset, volumeDataset, smaDataset, rsiDataset]
            },
            options
        });
    }
}

function initFundamentalComparison() {
    const searchInput = document.getElementById('compareSearchInput');
    const searchDropdown = document.getElementById('compareSearchDropdown');
    const addBtn = document.getElementById('addCompareBtn');
    const tagsContainer = document.getElementById('compareTagsContainer');

    if (!searchInput) return;

    fetch('/api/fundamentals')
        .then(response => response.json())
        .then(data => {
            allFundamentalsData = data || [];
        })
        .catch(error => console.error('Could not prefetch fundamentals:', error));

    let debounceTimer;
    searchInput.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        const query = searchInput.value.trim().toUpperCase();
        searchDropdown.innerHTML = '';
        if (!query) {
            searchDropdown.style.display = 'none';
            return;
        }

        debounceTimer = setTimeout(() => {
            fetch(`/api/search?q=${encodeURIComponent(query)}`)
                .then(response => response.json())
                .then(results => {
                    searchDropdown.innerHTML = '';
                    if (results.length > 0) {
                        results.forEach(company => {
                            const div = document.createElement('div');
                            div.className = 'search-item';
                            div.innerHTML = `<span>${company}</span><span class="badge">NSE</span>`;
                            div.addEventListener('click', () => {
                                searchInput.value = company;
                                searchDropdown.style.display = 'none';
                            });
                            searchDropdown.appendChild(div);
                        });
                    } else {
                        searchDropdown.innerHTML = '<div class="search-item search-item-muted">No results</div>';
                    }
                    searchDropdown.style.display = 'block';
                });
        }, 250);
    });

    document.addEventListener('click', event => {
        if (!searchInput.contains(event.target) && !searchDropdown.contains(event.target)) {
            searchDropdown.style.display = 'none';
        }
    });

    searchInput.addEventListener('keypress', event => {
        if (event.key === 'Enter') addCompany();
    });

    addBtn.addEventListener('click', addCompany);

    function addCompany() {
        const name = searchInput.value.trim().toUpperCase();
        if (!name) return;

        const found = allFundamentalsData.find(item => item.Company.toUpperCase() === name);
        if (!found) {
            alert(`"${name}" not found.`);
            return;
        }
        if (compareSelected.includes(name)) {
            alert(`${name} is already in the comparison.`);
            return;
        }

        compareSelected.push(name);
        searchInput.value = '';
        searchDropdown.style.display = 'none';
        renderTags(tagsContainer);
        renderCompareTable();
    }

    function renderTags(container) {
        container.innerHTML = '';
        compareSelected.forEach(company => {
            const tag = document.createElement('div');
            tag.className = 'compare-tag';
            tag.innerHTML = `
                <span>${company}</span>
                <span class="remove-tag" data-company="${company}" title="Remove">x</span>
            `;
            container.appendChild(tag);
        });

        container.querySelectorAll('.remove-tag').forEach(button => {
            button.addEventListener('click', () => {
                const company = button.dataset.company;
                compareSelected = compareSelected.filter(item => item !== company);
                renderTags(container);
                renderCompareTable();
            });
        });
    }
}

function renderCompareTable() {
    const container = document.getElementById('fundamentals-table-container');
    const emptyMessage = document.getElementById('compareEmptyMsg');
    if (!container) return;

    const oldTable = container.querySelector('table');
    if (oldTable) oldTable.remove();

    if (compareSelected.length === 0) {
        if (emptyMessage) emptyMessage.style.display = 'block';
        return;
    }
    if (emptyMessage) emptyMessage.style.display = 'none';

    const formatNumber = (value, digits = 2) => value != null ? parseFloat(value).toFixed(digits) : '-';
    const formatLarge = value => {
        if (value == null) return '-';
        const number = parseFloat(value);
        if (number >= 100000) return `${(number / 100000).toFixed(2)} L Cr`;
        return number.toLocaleString('en-IN');
    };
    const formatVariation = value => {
        if (value == null) return '-';
        const number = parseFloat(value);
        const color = number >= 0 ? '#059669' : '#dc2626';
        return `<span style="color:${color};font-weight:600;">${number >= 0 ? '+' : ''}${number.toFixed(2)}%</span>`;
    };

    let rows = '';
    compareSelected.forEach((company, index) => {
        const row = allFundamentalsData.find(item => item.Company.toUpperCase() === company);
        if (!row) return;

        const isActive = row.Company.toUpperCase() === COMPANY_NAME.toUpperCase();
        const activeBadge = isActive ? '<span class="badge comparison-badge">Viewing</span>' : '';
        const cmpValue = row.CMP != null
            ? `<strong>Rs. ${parseFloat(row.CMP).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>`
            : '-';

        rows += `
            <tr class="${isActive ? 'fund-active-row' : ''}">
                <td>${index + 1}</td>
                <td class="strong-cell">${row.Company} ${activeBadge}</td>
                <td>${cmpValue}</td>
                <td>${formatNumber(row.PE)}</td>
                <td>${formatLarge(row.MAR_CAP)}</td>
                <td>${formatNumber(row.DIV_YLD)}%</td>
                <td>${formatLarge(row.NP_QTR)}</td>
                <td>${formatVariation(row.QTR_PROFIT_VAR)}</td>
                <td>${formatLarge(row.SALES_QTR)}</td>
                <td>${formatVariation(row.QTR_SALES_VAR)}</td>
                <td>${formatNumber(row.ROCE)}%</td>
            </tr>
        `;
    });

    const table = document.createElement('table');
    table.className = 'modern-table fundamentals-table';
    table.innerHTML = `
        <thead>
            <tr>
                <th>S.No.</th>
                <th>Name</th>
                <th>CMP Rs.</th>
                <th>P/E</th>
                <th>Mar Cap Rs. Cr.</th>
                <th>Div Yld %</th>
                <th>NP Qtr Rs. Cr.</th>
                <th>Qtr Profit Var %</th>
                <th>Sales Qtr Rs. Cr.</th>
                <th>Qtr Sales Var %</th>
                <th>ROCE %</th>
            </tr>
        </thead>
        <tbody>${rows}</tbody>
    `;
    container.appendChild(table);
}
