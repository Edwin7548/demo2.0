const page = document.querySelector(".stock-page");
const symbol = page?.dataset.symbol;
const canvas = document.getElementById("liveChart");
const ctx = canvas?.getContext("2d");
const tooltip = document.getElementById("chartTooltip");
const metricValuesEl = document.getElementById("chartMetricValues");
const legendEl = document.getElementById("chartLegend");

let range = "5Y";
let mode = "price";
let points = [];
let hoverIndex = null;
let chartBox = null;
let historySource = "local";

async function j(url) {
  const response = await fetch(url);
  return response.json();
}

function fmt(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "-";
  return Number(value).toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function fmtCompact(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "-";
  return Number(value).toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

function fmtDate(point) {
  const date = point?.date ? new Date(`${point.date}T00:00:00`) : new Date((point?.ts || 0) * 1000);
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" });
}

function avg(values) {
  const clean = values.filter(value => value !== null && value !== undefined && !Number.isNaN(Number(value)));
  return clean.reduce((sum, value) => sum + Number(value), 0) / Math.max(1, clean.length);
}

function rollingAverage(values, windowSize) {
  return values.map((_, index) => avg(values.slice(Math.max(0, index - windowSize + 1), index + 1)));
}

function themeColor(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function colors() {
  return {
    surface: themeColor("--surface", "#ffffff"),
    grid: themeColor("--chart-grid", "#e2e8f0"),
    label: themeColor("--chart-label", "#667085"),
    ink: themeColor("--ink", "#111827"),
    brand: "#635bff",
    orange: "#f2ad3d",
    slate: "#6f8191",
    bar: "rgba(142, 188, 255, 0.56)",
    barPe: "rgba(103, 190, 231, 0.64)",
    tooltipBorder: "#d5e1f2"
  };
}

function currentPoint() {
  return points[hoverIndex ?? points.length - 1] || null;
}

function primarySeries() {
  if (mode === "pe") return points.map(point => point.pe);
  if (mode === "ps") return points.map(point => point.ps);
  return points.map(point => point.price);
}

function secondarySeries() {
  if (mode === "pe") return points.map(point => point.eps);
  if (mode === "ps") return points.map(point => point.marketCap);
  return points.map(point => point.volume);
}

function lineScale(values, top, height) {
  const clean = values.filter(value => value !== null && value !== undefined && !Number.isNaN(Number(value)));
  let min = Math.min(...clean);
  let max = Math.max(...clean);
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  const padding = (max - min || max || 1) * 0.1;
  min = Math.max(0, min - padding);
  max = max + padding;
  return {
    min,
    max,
    y: value => top + ((max - Number(value)) / Math.max(1, max - min)) * height
  };
}

function barScale(values, height) {
  const max = Math.max(...values.map(value => Number(value) || 0), 1);
  return value => (Number(value) || 0) / max * height * (mode === "price" ? 0.52 : 0.86);
}

function resizeCanvas() {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(640, Math.floor(rect.width || 1200));
  const height = Math.max(420, Math.floor(rect.height || 520));
  if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function drawLine(values, scale, xForIndex, color, width, dash = []) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  values.forEach((value, index) => {
    if (value === null || value === undefined) return;
    const x = xForIndex(index);
    const y = scale.y(value);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();
}

function drawAxes(box, scale, barValues) {
  const c = colors();
  ctx.strokeStyle = c.grid;
  ctx.fillStyle = c.label;
  ctx.font = "12px Inter, Segoe UI, Arial";
  ctx.textBaseline = "middle";

  for (let index = 0; index <= 6; index++) {
    const y = box.top + (index * box.height) / 6;
    ctx.beginPath();
    ctx.moveTo(box.left, y);
    ctx.lineTo(box.right, y);
    ctx.stroke();

    const rightValue = scale.max - (index * (scale.max - scale.min)) / 6;
    ctx.textAlign = "left";
    ctx.fillText(fmt(rightValue, mode === "price" ? 0 : 1), box.right + 8, y);
  }

  const maxBar = Math.max(...barValues.map(value => Number(value) || 0), 1);
  ctx.textAlign = "right";
  for (let index = 0; index <= 4; index++) {
    const y = box.bottom - (index * box.height) / 4;
    const value = (maxBar * index) / 4;
    ctx.fillText(fmtCompact(value), box.left - 8, y);
  }

  ctx.save();
  ctx.translate(24, box.top + box.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillText(mode === "pe" ? "TTM EPS" : mode === "ps" ? "Market Cap" : "Volume", 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(canvas.getBoundingClientRect().width - 18, box.top + box.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillText(mode === "pe" ? "PE" : mode === "ps" ? "Market Cap / Sales" : "Price on NSE", 0, 0);
  ctx.restore();
}

function drawDateTicks(box, xForIndex) {
  const c = colors();
  ctx.fillStyle = c.label;
  ctx.font = "12px Inter, Segoe UI, Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const ticks = Math.min(9, points.length);
  for (let tick = 0; tick < ticks; tick++) {
    const index = Math.round((tick * (points.length - 1)) / Math.max(1, ticks - 1));
    ctx.fillText(fmtDate(points[index]).replace(/\s\d{2}$/, ""), xForIndex(index), box.bottom + 12);
  }
}

function drawBars(values, box, xForIndex) {
  const c = colors();
  const barHeight = barScale(values, box.height);
  const barWidth = Math.max(2, Math.min(36, (box.width / Math.max(1, values.length)) * (mode === "price" ? 0.68 : 0.82)));
  ctx.fillStyle = mode === "price" ? c.bar : c.barPe;
  values.forEach((value, index) => {
    const height = barHeight(value);
    ctx.fillRect(xForIndex(index) - barWidth / 2, box.bottom - height, barWidth, height);
  });
}

function drawHover(box, scale, xForIndex) {
  if (hoverIndex === null || !points[hoverIndex]) {
    if (tooltip) tooltip.setAttribute("aria-hidden", "true");
    return;
  }

  const point = points[hoverIndex];
  const c = colors();
  const x = xForIndex(hoverIndex);
  const y = scale.y(primarySeries()[hoverIndex]);

  ctx.save();
  ctx.strokeStyle = "#c9d2df";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, box.top);
  ctx.lineTo(x, box.bottom);
  ctx.stroke();

  ctx.fillStyle = c.brand;
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (!tooltip) return;
  const lines = tooltipLines(point);
  tooltip.innerHTML = lines.map((line, index) => index === 0 ? `<span>${line}</span>` : `<b>${line}</b>`).join("");
  tooltip.style.left = `${Math.min(Math.max(x + 14, box.left + 8), box.right - 160)}px`;
  tooltip.style.top = `${Math.max(box.top + 8, y - 64)}px`;
  tooltip.setAttribute("aria-hidden", "false");
}

function tooltipLines(point) {
  if (mode === "pe") {
    return [
      fmtDate(point),
      `PE: ${fmt(point.pe, 1)}`,
      `Median PE: ${fmt(point.medianPe, 1)}`,
      `EPS: ${fmt(point.eps, 2)}`
    ];
  }
  if (mode === "ps") {
    return [
      fmtDate(point),
      `Market Cap / Sales: ${fmt(point.ps, 2)}`,
      `Market Cap: Rs ${fmt(point.marketCap, 0)} Cr`,
      `Price: Rs ${fmt(point.price, 2)}`
    ];
  }
  return [
    fmtDate(point),
    `Rs ${fmt(point.price, 2)}`,
    `DMA50: ${fmt(point.dma50, 2)}`,
    `DMA200: ${fmt(point.dma200, 2)}`,
    `Vol: ${fmtCompact(point.volume)}`
  ];
}

function draw() {
  if (!ctx || points.length < 2) return;
  resizeCanvas();
  const rect = canvas.getBoundingClientRect();
  const c = colors();
  const box = {
    left: 64,
    right: rect.width - 64,
    top: 48,
    bottom: rect.height - 66
  };
  box.width = box.right - box.left;
  box.height = box.bottom - box.top;
  chartBox = box;

  const primary = primarySeries();
  const bars = secondarySeries();
  const scale = lineScale(primary, box.top, box.height);
  const xForIndex = index => box.left + (index * box.width) / Math.max(1, points.length - 1);

  ctx.clearRect(0, 0, rect.width, rect.height);
  ctx.fillStyle = c.surface;
  ctx.fillRect(0, 0, rect.width, rect.height);

  drawAxes(box, scale, bars);
  drawBars(bars, box, xForIndex);

  if (mode === "price") {
    if (document.getElementById("showSma")?.checked) drawLine(points.map(point => point.dma50), scale, xForIndex, c.orange, 1.8);
    if (document.getElementById("showEma")?.checked) drawLine(points.map(point => point.dma200), scale, xForIndex, c.slate, 2);
    if (document.getElementById("showPrice")?.checked) drawLine(primary, scale, xForIndex, c.brand, 2.2);
  } else if (mode === "pe") {
    if (document.getElementById("showSma")?.checked) drawLine(points.map(point => point.medianPe), scale, xForIndex, "#b8c0ca", 1.6, [5, 5]);
    if (document.getElementById("showPrice")?.checked) drawLine(primary, scale, xForIndex, c.brand, 2.2);
  } else {
    if (document.getElementById("showPrice")?.checked) drawLine(primary, scale, xForIndex, c.brand, 2.2);
  }

  drawDateTicks(box, xForIndex);
  drawHover(box, scale, xForIndex);
  renderMetricValues();
}

function renderMetricValues() {
  if (!metricValuesEl) return;
  const point = currentPoint();
  if (!point) return;
  let items;
  if (mode === "pe") {
    items = [
      ["P/E Ratio", fmt(point.pe, 2)],
      ["Median P/E", fmt(point.medianPe, 2)],
      ["TTM EPS", fmt(point.eps, 2)]
    ];
  } else if (mode === "ps") {
    items = [
      ["Market Cap / Sales", fmt(point.ps, 2)],
      ["Market Cap", `Rs ${fmt(point.marketCap, 0)} Cr`],
      ["Price on NSE", `Rs ${fmt(point.price, 2)}`]
    ];
  } else {
    items = [
      ["Price on NSE", `Rs ${fmt(point.price, 2)}`],
      ["50 DMA", fmt(point.dma50, 2)],
      ["200 DMA", fmt(point.dma200, 2)],
      ["Volume", fmtCompact(point.volume)]
    ];
  }
  metricValuesEl.innerHTML = items.map(([label, value]) => `<div><span>${label}</span><b>${value}</b></div>`).join("");
}

function updateLegend() {
  if (!legendEl) return;
  const labelPrice = legendEl.querySelector('[data-metric="price"]');
  const labelDma50 = legendEl.querySelector('[data-metric="dma50"]');
  const labelDma200 = legendEl.querySelector('[data-metric="dma200"]');
  const labelVolume = legendEl.querySelector('[data-metric="volume"]');

  if (mode === "pe") {
    labelPrice.childNodes[1].textContent = " PE";
    labelDma50.childNodes[1].textContent = ` Median PE = ${fmt(points[0]?.medianPe, 1)}`;
    labelDma200.style.display = "none";
    labelVolume.childNodes[1].textContent = " TTM EPS";
    labelVolume.style.display = "";
  } else if (mode === "ps") {
    labelPrice.childNodes[1].textContent = " Market Cap / Sales";
    labelDma50.style.display = "none";
    labelDma200.style.display = "none";
    labelVolume.childNodes[1].textContent = " Market Cap";
    labelVolume.style.display = "";
  } else {
    labelPrice.childNodes[1].textContent = " Price on NSE";
    labelDma50.childNodes[1].textContent = " 50 DMA";
    labelDma50.style.display = "";
    labelDma200.childNodes[1].textContent = " 200 DMA";
    labelDma200.style.display = "";
    labelVolume.childNodes[1].textContent = " Volume";
    labelVolume.style.display = "";
  }
}

function setOhlc(q) {
  const ids = { ohlcOpen: "open", ohlcHigh: "high", ohlcLow: "low", ohlcClose: "close" };
  Object.entries(ids).forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = `Rs ${fmt(q[key])}`;
  });
  const vol = document.getElementById("ohlcVolume");
  if (vol) vol.textContent = fmtCompact(q.volume);
}

function appendQuote(q) {
  const previous = points[points.length - 1] || {};
  const prices = [...points.map(point => point.price), Number(q.price || previous.price || 0)];
  const pe = Number(q.pe || previous.pe || 1);
  const price = Number(q.price || previous.price || 0);
  const eps = price / Math.max(1, pe);
  const row = {
    date: new Date().toISOString().slice(0, 10),
    ts: Math.floor(Date.now() / 1000),
    price,
    volume: Number(q.volume || previous.volume || 0),
    dma50: rollingAverage(prices, 50).at(-1),
    dma200: rollingAverage(prices, 200).at(-1),
    pe,
    eps,
    medianPe: previous.medianPe || pe,
    ps: previous.ps || 0,
    marketCap: previous.marketCap || 0
  };
  points.push(row);
  points = points.slice(-1200);
}

async function loadHistory() {
  const payload = await j(`/api/stock/${symbol}/history?range=${range}`);
  if (payload.error) return;
  points = payload.points || [];
  historySource = payload.source || "local";
  hoverIndex = null;
  updateLegend();
  draw();
}

async function tick() {
  const q = await j(`/api/quote/${symbol}`);
  if (q.error) return;
  const livePrice = document.getElementById("livePrice");
  if (livePrice) livePrice.textContent = fmt(q.price);
  setOhlc(q);
  appendQuote(q);
  requestAnimationFrame(draw);
}

function signedChange(value) {
  const number = Number(value || 0);
  return `${number >= 0 ? "+" : ""}${number.toFixed(2)}%`;
}

function initCompanySwitcher() {
  const input = document.getElementById("companySwitcherInput");
  const results = document.getElementById("companySwitcherResults");
  if (!input || !results) return;

  let timer;
  let latestRows = [];
  const closeResults = () => {
    results.classList.remove("show");
    results.setAttribute("aria-hidden", "true");
  };
  const renderRows = rows => {
    latestRows = rows;
    results.innerHTML = rows.length
      ? rows.map(row => `<button class="company-switcher-item" type="button" data-symbol="${row.symbol}">
          <span><b>${row.symbol}</b><small>${row.name}</small></span>
          <em>${row.sector || "Diversified"}</em>
          <strong>Rs ${fmt(row.price, 2)}</strong>
          <i class="${Number(row.day_change || 0) >= 0 ? "positive" : "negative"}">${signedChange(row.day_change)}</i>
        </button>`).join("")
      : "<div class='company-switcher-empty'>No matching companies</div>";
    results.classList.toggle("show", rows.length > 0);
    results.setAttribute("aria-hidden", rows.length ? "false" : "true");
    results.querySelectorAll("[data-symbol]").forEach(button => {
      button.addEventListener("click", () => {
        window.location.href = `/stock/${button.dataset.symbol}`;
      });
    });
  };

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const query = input.value.trim();
    if (!query) {
      latestRows = [];
      closeResults();
      return;
    }
    timer = setTimeout(async () => {
      try {
        const rows = await fetch(`/api/search?q=${encodeURIComponent(query)}`).then(response => response.json());
        renderRows(rows.filter(row => row.symbol !== symbol));
      } catch {
        renderRows([]);
      }
    }, 180);
  });

  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && latestRows[0]) {
      event.preventDefault();
      window.location.href = `/stock/${latestRows[0].symbol}`;
    }
    if (event.key === "Escape") closeResults();
  });

  document.addEventListener("click", event => {
    if (!event.target.closest(".company-switcher")) closeResults();
  });
}

document.querySelectorAll(".range").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".range").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    range = button.dataset.range;
    loadHistory();
  });
});

document.querySelectorAll(".mode").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    mode = button.dataset.mode;
    hoverIndex = null;
    updateLegend();
    requestAnimationFrame(draw);
  });
});

["showPrice", "showSma", "showEma", "showVolume"].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("change", () => requestAnimationFrame(draw));
});

canvas?.addEventListener("mousemove", event => {
  if (!chartBox || points.length < 2) return;
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const ratio = (x - chartBox.left) / Math.max(1, chartBox.width);
  hoverIndex = Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))));
  requestAnimationFrame(draw);
});

canvas?.addEventListener("mouseleave", () => {
  hoverIndex = null;
  if (tooltip) tooltip.setAttribute("aria-hidden", "true");
  requestAnimationFrame(draw);
});

document.getElementById("moreMetricsBtn")?.addEventListener("click", event => {
  event.stopPropagation();
  const menu = document.getElementById("moreMetricsMenu");
  const isOpen = menu?.classList.toggle("show");
  menu?.setAttribute("aria-hidden", isOpen ? "false" : "true");
});

document.addEventListener("click", () => {
  const menu = document.getElementById("moreMetricsMenu");
  menu?.classList.remove("show");
  menu?.setAttribute("aria-hidden", "true");
});

function ensureAlertModal() {
  if (document.getElementById("chartAlertModal")) return;
  const companyName = document.querySelector(".company-title-row h1")?.textContent?.trim() || symbol;
  document.body.insertAdjacentHTML("beforeend", `
    <div id="chartAlertModal" class="modal-backdrop alert-sheet-backdrop" aria-hidden="true">
      <section class="app-modal alert-sheet-modal" role="dialog" aria-modal="true" aria-labelledby="chartAlertTitle">
        <div class="alert-sheet-head">
          <h2 id="chartAlertTitle">Alerts for ${companyName}</h2>
          <button class="alert-sheet-close" type="button" data-close-alert-modal>X</button>
        </div>

        <div class="alert-active-card">
          <h3>Active Alerts</h3>
          <div id="chartActiveAlerts" class="alert-empty-box">Loading alerts...</div>
        </div>

        <div class="alert-preset-card">
          <div class="alert-preset-title">
            <h3>Price</h3>
            <span id="alertPriceChip" class="alert-value-chip">currently -</span>
          </div>
          <div class="alert-preset-buttons">
            <button data-alert-preset="price-above" type="button">Price goes above X</button>
            <button data-alert-preset="price-below" type="button">Price falls below X</button>
            <button data-alert-preset="price-dma50" type="button">Price goes above 50DMA</button>
            <button data-alert-preset="price-dma200" type="button">Price goes above 200DMA</button>
          </div>
        </div>

        <div class="alert-preset-card">
          <div class="alert-preset-title">
            <h3>Price to Earning</h3>
            <span id="alertPeChip" class="alert-value-chip">currently -</span>
          </div>
          <div class="alert-preset-buttons">
            <button data-alert-preset="pe-above" type="button">PE reaches X</button>
            <button data-alert-preset="pe-below" type="button">PE falls below X</button>
            <button data-alert-preset="pe-double" type="button">PE doubles</button>
          </div>
        </div>

        <div class="alert-preset-card">
          <div class="alert-preset-title">
            <h3>Technical</h3>
            <span id="alertRsiChip" class="alert-value-chip">RSI -</span>
          </div>
          <div class="alert-preset-buttons">
            <button data-alert-preset="rsi-below" type="button">RSI falls below X</button>
            <button data-alert-preset="rsi-above" type="button">RSI rises above X</button>
            <button data-alert-preset="volume-spike" type="button">Volume exceeds X times 20D average</button>
          </div>
        </div>

        <form id="chartAlertForm" class="alert-config-panel" hidden>
          <div>
            <span class="muted">Selected alert</span>
            <b id="chartAlertPresetLabel">Price goes above X</b>
          </div>
          <label>Value
            <input id="chartAlertTarget" type="number" step="0.01" required>
          </label>
          <label>Delivery
            <select id="chartAlertChannel">
              <option value="in-app">In app</option>
              <option value="email">Email</option>
              <option value="sms">SMS</option>
              <option value="whatsapp">WhatsApp</option>
            </select>
          </label>
          <p id="chartAlertMessage" class="modal-message" aria-live="polite"></p>
          <div class="modal-actions">
            <button class="soft-action" type="button" data-close-alert-modal>Cancel</button>
            <button type="submit">Create Alert</button>
          </div>
        </form>
      </section>
    </div>
  `);

  document.getElementById("chartAlertModal").addEventListener("click", event => {
    if (event.target.id === "chartAlertModal" || event.target.closest("[data-close-alert-modal]")) closeAlertModal();
  });

  document.querySelectorAll("[data-alert-preset]").forEach(button => {
    button.addEventListener("click", () => selectAlertPreset(button.dataset.alertPreset, button.textContent.trim()));
  });
  document.getElementById("chartAlertForm").addEventListener("submit", submitChartAlert);
}

async function openAlertModal() {
  ensureAlertModal();
  updateAlertSheetValues();
  loadChartActiveAlerts();
  const message = document.getElementById("chartAlertMessage");
  if (message) message.textContent = "";
  document.getElementById("chartAlertForm").hidden = true;
  const modal = document.getElementById("chartAlertModal");
  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");
}

function closeAlertModal() {
  const modal = document.getElementById("chartAlertModal");
  if (!modal) return;
  modal.classList.remove("show");
  modal.setAttribute("aria-hidden", "true");
  document.querySelectorAll("[data-alert-preset]").forEach(button => button.classList.remove("active"));
}

function rsiValue() {
  const text = [...document.querySelectorAll(".ratio-panel span")]
    .find(node => node.textContent.trim() === "RSI")
    ?.parentElement?.querySelector("b")?.textContent;
  return Number(text || 0);
}

function updateAlertSheetValues() {
  const point = currentPoint() || {};
  document.getElementById("alertPriceChip").textContent = `currently ${fmt(point.price, 2)}`;
  document.getElementById("alertPeChip").textContent = `currently ${fmt(point.pe, 5)}`;
  document.getElementById("alertRsiChip").textContent = `RSI ${fmt(rsiValue(), 2)}`;
}

async function loadChartActiveAlerts() {
  const box = document.getElementById("chartActiveAlerts");
  if (!box) return;
  try {
    const alerts = await fetch("/api/alerts").then(response => response.json());
    const active = alerts.filter(alert => alert.symbol === symbol && alert.enabled && !alert.triggered);
    box.className = active.length ? "chart-active-alert-list" : "alert-empty-box";
    box.innerHTML = active.length
      ? active.map(alert => `<div><b>${alert.metric || "price"}</b><span>${alert.condition} ${fmt(alert.target, 2)} via ${alert.channel}</span></div>`).join("")
      : "No active alerts for this stock.";
  } catch {
    box.className = "alert-empty-box";
    box.textContent = "No active alerts for this stock.";
  }
}

function selectAlertPreset(preset, label) {
  const point = currentPoint() || {};
  const config = {
    "price-above": { condition: ">", metric: "price", target: point.price || "" },
    "price-below": { condition: "<", metric: "price", target: point.price || "" },
    "price-dma50": { condition: ">", metric: "price", target: point.dma50 || point.price || "" },
    "price-dma200": { condition: ">", metric: "price", target: point.dma200 || point.price || "" },
    "pe-above": { condition: ">", metric: "pe", target: point.pe || "" },
    "pe-below": { condition: "<", metric: "pe", target: point.pe || "" },
    "pe-double": { condition: ">", metric: "pe", target: (Number(point.pe || 0) * 2).toFixed(2) },
    "rsi-below": { condition: "<", metric: "rsi", target: 30 },
    "rsi-above": { condition: ">", metric: "rsi", target: 70 },
    "volume-spike": { condition: "vol>", metric: "volume_multiple", target: 2 }
  }[preset];
  if (!config) return;
  document.querySelectorAll("[data-alert-preset]").forEach(button => button.classList.toggle("active", button.dataset.alertPreset === preset));
  const form = document.getElementById("chartAlertForm");
  form.dataset.condition = config.condition;
  form.dataset.metric = config.metric;
  document.getElementById("chartAlertPresetLabel").textContent = label;
  document.getElementById("chartAlertTarget").value = config.target;
  document.getElementById("chartAlertMessage").textContent = "";
  form.hidden = false;
  form.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function submitChartAlert(event) {
  event.preventDefault();
  const form = document.getElementById("chartAlertForm");
  const condition = form.dataset.condition || ">";
  const metric = form.dataset.metric || "price";
  const target = document.getElementById("chartAlertTarget").value;
  const channel = document.getElementById("chartAlertChannel").value;
  const message = document.getElementById("chartAlertMessage");
  message.textContent = "Creating alert...";
  try {
    await fetch("/api/alerts", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        symbol,
        condition,
        metric,
        target,
        channel
      })
    }).then(response => response.json().then(data => response.ok ? data : Promise.reject(data)));
    message.textContent = "Alert created successfully.";
    await loadChartActiveAlerts();
    setTimeout(() => {
      document.getElementById("chartAlertForm").hidden = true;
      message.textContent = "";
    }, 900);
  } catch (error) {
    message.textContent = error.error || "Alert failed.";
  }
}

document.querySelector(".alert-chip")?.addEventListener("click", event => {
  event.preventDefault();
  openAlertModal();
});

window.addEventListener("resize", () => requestAnimationFrame(draw));
window.addEventListener("marketbuddy:themechange", () => requestAnimationFrame(draw));

loadHistory();
initCompanySwitcher();
setInterval(tick, historySource === "live" ? 15000 : 3500);
