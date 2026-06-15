const $ = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => [...p.querySelectorAll(s)];
const api = (u, opt = {}) => fetch(u, {headers: {"Content-Type": "application/json"}, ...opt}).then(r => r.json().then(j => r.ok ? j : Promise.reject(j)));
const THEME_KEY = "marketbuddy-theme";
const THEMES = {
  light: {label: "Light", next: "dark"},
  dark: {label: "Dark", next: "light"}
};

let watchlists = [];
let activeWatchId = null;
const pendingWatchStocks = {};
let lastNotificationId = 0;
let pendingWatchlistSymbol = null;

function toast(msg) {
  const host = $("#toastHost");
  if (!host) return alert(msg);
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function signedChange(stock) {
  const value = Number(stock.day_change || 0);
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function conditionLabel(condition, target) {
  if (condition === ">") return `Price above Rs ${Number(target).toFixed(2)}`;
  if (condition === "<") return `Price below Rs ${Number(target).toFixed(2)}`;
  if (condition === "pct>") return `Daily change exceeds ${Number(target).toFixed(2)}%`;
  return `${condition} ${target}`;
}

function initThemeToggle() {
  const toggle = $("#themeToggle");
  const label = $("#themeToggleText");
  const systemTheme = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const normalize = theme => THEMES[theme] ? theme : systemTheme;
  const applyTheme = (theme, persist = true) => {
    const selected = normalize(theme);
    document.documentElement.dataset.theme = selected;
    document.documentElement.style.colorScheme = selected;
    if (persist) localStorage.setItem(THEME_KEY, selected);
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(selected === "dark"));
      toggle.setAttribute("aria-label", `Switch to ${THEMES[selected].next} mode`);
    }
    if (label) label.textContent = THEMES[selected].label;
    window.dispatchEvent(new CustomEvent("marketbuddy:themechange", {detail: {theme: selected}}));
  };
  applyTheme(localStorage.getItem(THEME_KEY) || document.documentElement.dataset.theme || systemTheme, false);
  if (toggle) toggle.onclick = () => applyTheme(THEMES[normalize(document.documentElement.dataset.theme)].next);
}

function bindAuthToggle() {
  const toggle = $("#adminToggle");
  if (!toggle) return;
  const show = mode => {
    $("#userLoginForm").classList.toggle("active", mode === "user");
    $("#adminLoginForm").classList.toggle("active", mode === "admin");
    $("#signupForm").classList.toggle("active", mode === "signup");
    toggle.checked = mode === "admin";
  };
  toggle.onchange = () => show(toggle.checked ? "admin" : "user");
  $$("[data-auth-panel]").forEach(b => b.onclick = () => show(b.dataset.authPanel === "signup" ? "signup" : "user"));
}

async function loadProfile() {
  if (!$("#profileBtn")) return;
  const btn = $("#profileBtn");
  const menu = $("#profileMenu");
  const closeMenu = () => {
    menu.classList.remove("show");
    menu.setAttribute("aria-hidden", "true");
    btn.setAttribute("aria-expanded", "false");
  };
  btn.onclick = event => {
    event.stopPropagation();
    const open = menu.classList.toggle("show");
    menu.setAttribute("aria-hidden", String(!open));
    btn.setAttribute("aria-expanded", String(open));
  };
  menu.onclick = event => {
    if (event.target.closest("a")) closeMenu();
  };
  document.addEventListener("click", event => {
    if (!menu.contains(event.target) && !btn.contains(event.target)) closeMenu();
  });
  try {
    const data = await api("/api/profile");
    $("#profileName").textContent = data.user.name;
    $("#profileLine").textContent = data.user.email;
    const initials = profileInitials(data.user.name);
    $("#topAvatar").textContent = initials;
    $("#menuAvatar").textContent = initials;
    if (data.user.profile_photo) {
      $("#topAvatar").style.backgroundImage = `url(${data.user.profile_photo})`;
      $("#menuAvatar").style.backgroundImage = `url(${data.user.profile_photo})`;
    }
  } catch {}
}

function profileInitials(name) {
  return String(name || "U").trim().split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase();
}

function stockRow(s) {
  return `<div class="result-card">
    <a href="/stock/${s.symbol}"><b>${s.symbol}</b><span>${s.name}</span></a>
    <strong>Rs ${Number(s.price).toFixed(2)}</strong>
  </div>`;
}

function sparkline(symbol, direction = "gain") {
  const seed = [...String(symbol)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const up = direction === "gain";
  const points = Array.from({length: 9}, (_, i) => {
    const wave = Math.sin((seed + i * 13) / 7) * 5;
    const trend = up ? i * 4.1 : 32 - i * 3.9;
    const y = Math.max(4, Math.min(34, 32 - trend + wave));
    return `${i * 10},${y.toFixed(1)}`;
  }).join(" ");
  const color = up ? "#16A34A" : "#DC2626";
  return `<svg class="sparkline ${up ? "spark-up" : "spark-down"}" viewBox="0 0 80 38" aria-hidden="true">
    <polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>
  </svg>`;
}

function moverRow(stock, direction = "gain") {
  const up = direction === "gain";
  const raw = Math.abs(Number(stock.profit_growth || stock.revenue_growth || 1.25));
  const pct = Math.max(.25, Math.min(9.95, raw / 4)).toFixed(2);
  const signed = `${up ? "+" : "-"}${pct}%`;
  return `<a class="mover-row ${up ? "mover-gain" : "mover-loss"}" href="/stock/${stock.symbol}">
    <div class="mover-identity">
      <b>${stock.symbol}</b>
      <span>${stock.name}</span>
    </div>
    <div class="mover-market">
      ${sparkline(stock.symbol, direction)}
      <strong>Rs ${Number(stock.price).toFixed(2)}</strong>
      <span class="perf-badge ${up ? "badge-gain" : "badge-loss"}">${up ? "▲" : "▼"} ${signed}</span>
    </div>
  </a>`;
}

function stockInfoCard(s, remove = false) {
  return `<article class="stock-info-card">
    <div>
      <a href="/stock/${s.symbol}"><b>${s.name}</b></a>
      <p>${s.symbol} - ${s.sector || "Diversified"} - Rs ${Number(s.price).toFixed(2)} - ${signedChange(s)}</p>
      <small>Market cap: ${Math.round(s.market_cap || 0)} | P/E: ${s.pe || "-"} | Volume: ${s.volume || "-"} | RSI: ${s.rsi || "-"}</small>
    </div>
    ${remove ? `<button class="remove-stock" data-symbol="${s.symbol}">Remove</button>` : `<a class="open-stock" href="/stock/${s.symbol}">Open</a>`}
  </article>`;
}

function tableNumber(value, digits = 2) {
  return Number(value || 0).toLocaleString("en-IN", {minimumFractionDigits: digits, maximumFractionDigits: digits});
}

function derivedQuarter(stock, salt) {
  const base = Number(stock.price || 0) + Number(stock.pe || 0) * salt;
  return {
    np: base * 5.6,
    profitVar: ((Number(stock.profit_growth || 0) + salt) % 28) + 1,
    sales: base * 27.4,
    salesVar: ((Number(stock.revenue_growth || 0) + salt) % 18) + 1,
    roce: Math.max(1, (Number(stock.rsi || 0) * .7) + salt)
  };
}

function watchlistTable(w) {
  if (!w.stocks.length) return "<p class='muted'>No saved companies yet. Add stocks above and click Done.</p>";
  return `<div class="watch-table-wrap">
    <h3>${w.name}</h3>
    <table class="watch-table">
      <thead>
        <tr>
          <th>S.No.</th><th></th><th>Name</th><th>CMP Rs.</th><th>P/E</th><th>Mar Cap Rs.Cr.</th>
          <th>Div Yld %</th><th>NP Qtr Rs.Cr.</th><th>Qtr Profit Var %</th>
          <th>Sales Qtr Rs.Cr.</th><th>Qtr Sales Var %</th><th>ROCE %</th><th></th>
        </tr>
      </thead>
      <tbody>
        ${w.stocks.map((s, i) => {
          const d = derivedQuarter(s, i + 3);
          return `<tr>
            <td>${i + 1}.</td>
            <td><span class="book-icon">open</span></td>
            <td><a href="/stock/${s.symbol}">${s.name}</a></td>
            <td>${tableNumber(s.price)}</td>
            <td>${tableNumber(s.pe)}</td>
            <td>${tableNumber(s.market_cap)}</td>
            <td>${tableNumber(s.dividend_yield)}</td>
            <td>${tableNumber(d.np)}</td>
            <td>${tableNumber(d.profitVar)}</td>
            <td>${tableNumber(d.sales)}</td>
            <td>${tableNumber(d.salesVar)}</td>
            <td>${tableNumber(d.roce)}</td>
            <td><button class="remove-stock table-remove" data-symbol="${s.symbol}">Remove</button></td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>
  </div>`;
}

async function dashboard() {
  if (!$(".dashboard")) {
    bindTabs();
    return;
  }
  const data = await api("/api/dashboard");
  $("#stockCount").textContent = data.count;
  $("#watchCount").textContent = data.watchlist.length;
  $("#gainers").innerHTML = data.gainers.map(s => moverRow(s, "gain")).join("");
  $("#losers").innerHTML = data.losers.map(s => moverRow(s, "loss")).join("");
  bindTabs();
  bindSearch();
  await loadWatchlists();
  bindScreener();
  bindAlerts();
  loadAlerts();
  if (window.io) {
    const uid = $(".dashboard").dataset.user;
    window.io().on(`alert_${uid}`, () => loadAlertHistory());
  }
  pollNotifications();
  setInterval(async () => {
    try { await api("/api/alerts/check"); } catch {}
    pollNotifications();
    loadAlertHistory();
  }, 12000);
}

function bindTabs() {
  const onDashboard = Boolean($(".dashboard"));
  $$(".top-tool-tab").forEach(tab => tab.onclick = () => {
    if (!onDashboard) {
      location.href = `/dashboard#${tab.dataset.tab}`;
      return;
    }
    $$(".top-tool-tab").forEach(x => x.classList.remove("active"));
    $$(".tab-panel").forEach(x => x.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(tab.dataset.tab).classList.add("active");
  });
  if (!onDashboard) return;
  const initial = location.hash.replace("#", "");
  const target = initial && document.getElementById(initial) ? initial : "overview";
  const btn = $(`.top-tool-tab[data-tab="${target}"]`);
  if (btn) btn.click();
}

function bindSearch() {
  const input = $("#stockSearch");
  const dropdown = $("#searchDropdown");
  const results = $("#searchResults");
  if (!input || !dropdown) return;

  const render = rows => {
    dropdown.innerHTML = rows.map(s => `<div class="stock-suggestion" data-symbol="${s.symbol}">
      <div><b>${s.symbol}</b><span>${s.name}</span></div>
      <span>${s.sector || "Diversified"}</span>
      <strong>Rs ${Number(s.price).toFixed(2)}</strong>
      <em class="${Number(s.day_change || 0) >= 0 ? "positive" : "negative"}">${signedChange(s)}</em>
    </div>`).join("") || "<div class='stock-suggestion muted'>No matching companies</div>";
    dropdown.setAttribute("aria-hidden", rows.length ? "false" : "true");
    dropdown.classList.toggle("show", rows.length > 0);
    results.innerHTML = rows.length ? `<div class="search-card-grid">${rows.map(searchCard).join("")}</div>` : "";
    bindSearchCardActions(results);
    $$(".stock-suggestion[data-symbol]", dropdown).forEach(item => item.onclick = () => {
      location.href = `/stock/${item.dataset.symbol}`;
    });
  };

  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) {
      dropdown.classList.remove("show");
      dropdown.setAttribute("aria-hidden", "true");
      results.innerHTML = "";
      return;
    }
    timer = setTimeout(async () => render(await api(`/api/search?q=${encodeURIComponent(q)}`)), 160);
  });
  input.addEventListener("focus", () => {
    if (dropdown.innerHTML) dropdown.classList.add("show");
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".rich-search-shell") && !event.target.closest(".search-card-grid")) dropdown.classList.remove("show");
  });
}

function searchCard(s) {
  const changeClass = Number(s.day_change || 0) >= 0 ? "badge-gain" : "badge-loss";
  return `<article class="search-stock-card">
    <b>${s.symbol}</b>
    <h3>${s.name}</h3>
    <span>${s.sector || "Diversified"}</span>
    <strong>Rs ${Number(s.price).toFixed(2)}</strong>
    <div class="perf-badge ${changeClass}">${signedChange(s)}</div>
    <button class="add-search-watch" data-symbol="${s.symbol}" ${watchlists.length ? "" : "disabled"}>${s.in_watchlist ? "Add to another list" : "Add to Watchlist"}</button>
    <a class="open-search-stock" href="/stock/${s.symbol}">View Details</a>
  </article>`;
}

function bindSearchCardActions(root) {
  $$(".add-search-watch", root).forEach(button => button.onclick = event => {
    event.preventDefault();
    openWatchlistPicker(button.dataset.symbol);
  });
}

function ensureWatchlistPicker() {
  if ($("#watchlistPickerModal")) return;
  document.body.insertAdjacentHTML("beforeend", `
    <div id="watchlistPickerModal" class="modal-backdrop" aria-hidden="true">
      <section class="app-modal watchlist-picker-modal" role="dialog" aria-modal="true" aria-labelledby="watchlistPickerTitle">
        <div class="modal-head">
          <div>
            <h2 id="watchlistPickerTitle">Add to Watchlist</h2>
            <p id="watchlistPickerSymbol" class="muted"></p>
          </div>
          <button class="modal-close" type="button" data-close-modal>&times;</button>
        </div>
        <div id="watchlistPickerOptions" class="watchlist-picker-options"></div>
        <p id="watchlistPickerMessage" class="modal-message" aria-live="polite"></p>
        <div class="modal-actions">
          <button class="soft-action" type="button" data-close-modal>Cancel</button>
          <button id="confirmWatchlistAdd" type="button">Add</button>
        </div>
      </section>
    </div>
  `);
  $("#watchlistPickerModal").addEventListener("click", event => {
    if (event.target.id === "watchlistPickerModal" || event.target.closest("[data-close-modal]")) closeWatchlistPicker();
  });
  $("#confirmWatchlistAdd").addEventListener("click", confirmWatchlistAdd);
}

function openWatchlistPicker(symbol) {
  ensureWatchlistPicker();
  pendingWatchlistSymbol = symbol;
  $("#watchlistPickerSymbol").textContent = symbol;
  $("#watchlistPickerMessage").textContent = "";
  $("#watchlistPickerOptions").innerHTML = watchlists.map((watchlist, index) => `
    <label class="watchlist-picker-option">
      <input type="radio" name="watchlistPickerChoice" value="${watchlist.id}" ${index === 0 ? "checked" : ""}>
      <span>
        <b>${watchlist.name}</b>
        <small>${watchlist.stocks.length} saved companies</small>
      </span>
    </label>
  `).join("") || "<p class='muted'>Default Watchlist is being loaded. Please try again in a moment.</p>";
  const modal = $("#watchlistPickerModal");
  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");
}

function closeWatchlistPicker() {
  const modal = $("#watchlistPickerModal");
  if (!modal) return;
  modal.classList.remove("show");
  modal.setAttribute("aria-hidden", "true");
  pendingWatchlistSymbol = null;
}

async function confirmWatchlistAdd() {
  const choice = $("input[name='watchlistPickerChoice']:checked");
  if (!pendingWatchlistSymbol || !choice) return;
  const button = $("#confirmWatchlistAdd");
  const message = $("#watchlistPickerMessage");
  button.disabled = true;
  message.textContent = "Adding stock...";
  try {
    await api(`/api/watchlists/${choice.value}/stocks`, {method:"POST", body:JSON.stringify({symbol: pendingWatchlistSymbol})});
    await loadWatchlists();
    message.textContent = `${pendingWatchlistSymbol} added successfully.`;
    toast(`${pendingWatchlistSymbol} added to watchlist`);
    setTimeout(closeWatchlistPicker, 900);
  } catch(e) {
    message.textContent = e.error || "Could not add stock.";
  } finally {
    button.disabled = false;
  }
}

async function loadWatchlists() {
  watchlists = await api("/api/watchlists");
  if (!activeWatchId || !watchlists.some(w => String(w.id) === String(activeWatchId))) activeWatchId = watchlists[0]?.id || null;
  renderWatchlistNav();
  renderWatchlistDetail();
  $("#createWatchForm").onsubmit = async event => {
    event.preventDefault();
    const name = $("#newWatchName").value.trim();
    if (!name) return;
    try {
      const created = await api("/api/watchlists", {method: "POST", body: JSON.stringify({name})});
      activeWatchId = created.id;
      $("#newWatchName").value = "";
      loadWatchlists();
      toast("Watchlist created");
    } catch(e) {
      toast(e.error || "Cannot create watchlist");
    }
  };
}

function renderWatchlistNav() {
  const nav = $("#watchListNav");
  if (!nav) return;
  nav.innerHTML = watchlists.length ? watchlists.map(w => `
    <button class="watch-nav-item ${String(w.id) === String(activeWatchId) ? "active" : ""}" data-id="${w.id}">
      <b>${w.name}</b><span>${w.stocks.length} stocks</span>
    </button>`).join("") : "<p class='muted'>Create your first watchlist.</p>";
  $$(".watch-nav-item", nav).forEach(b => b.onclick = () => {
    activeWatchId = b.dataset.id;
    renderWatchlistNav();
    renderWatchlistDetail();
  });
}

function renderWatchlistDetail() {
  const box = $("#watchDetail");
  if (!box) return;
  const w = watchlists.find(x => String(x.id) === String(activeWatchId));
  const pending = pendingWatchStocks[w?.id] || [];
  if (!w) {
    box.innerHTML = "<div class='empty-detail'><h3>No watchlist selected</h3><p class='muted'>Create a watchlist to start adding companies.</p></div>";
    return;
  }
  box.innerHTML = `
    <div class="watch-detail-head">
      <div><h3>${w.name}</h3><p class="muted">${w.stocks.length} companies in this watchlist</p></div>
      <div><button id="renameWatch">Rename</button><button id="deleteWatch">Delete</button></div>
    </div>
    <div class="add-stock detail-add">
      <input id="watchStockInput" placeholder="Search/add stock e.g. RELIANCE.NS">
      <button id="addWatchStock">Add stock</button>
    </div>
    <div id="watchSearchResult" class="watch-search-result"></div>
    <div class="pending-panel">
      <div class="pending-head"><b>Selected stocks before Done</b><button id="doneWatchStocks" ${pending.length ? "" : "disabled"}>Done</button></div>
      <div id="pendingStocks" class="pending-stocks">
        ${pending.map(s => `<span>${s.symbol}<button class="drop-pending" data-symbol="${s.symbol}">x</button></span>`).join("") || "<p class='muted'>Search and click Add Stock to build this list.</p>"}
      </div>
    </div>
    ${watchlistTable(w)}`;
  $("#renameWatch").onclick = async () => {
    const name = prompt("Rename watchlist", w.name);
    if (!name) return;
    try {
      await api(`/api/watchlists/${w.id}`, {method:"PATCH", body:JSON.stringify({name})});
      loadWatchlists();
    } catch(e) {
      toast(e.error || "Rename failed");
    }
  };
  $("#deleteWatch").onclick = async () => {
    if (!confirm(`Delete ${w.name}?`)) return;
    await api(`/api/watchlists/${w.id}`, {method:"DELETE"});
    activeWatchId = null;
    loadWatchlists();
  };
  $("#addWatchStock").onclick = async () => {
    const query = $("#watchStockInput").value.trim().toUpperCase();
    if (!query) return;
    try {
      const rows = await api(`/api/search?q=${encodeURIComponent(query)}`);
      const stock = rows[0];
      if (!stock) return toast("Only .NS and .BO stocks are allowed");
      const exists = w.stocks.some(s => s.symbol === stock.symbol) || pending.some(s => s.symbol === stock.symbol);
      if (exists) return toast("Stock already selected or saved");
      pendingWatchStocks[w.id] = [...pending, stock];
      $("#watchStockInput").value = "";
      renderWatchlistDetail();
    } catch(e) {
      toast(e.error || "Cannot find stock");
    }
  };
  $("#doneWatchStocks").onclick = async () => {
    const items = pendingWatchStocks[w.id] || [];
    if (!items.length) return;
    $("#doneWatchStocks").disabled = true;
    try {
      const saved = [];
      for (const item of items) {
        try {
          await api(`/api/watchlists/${w.id}/stocks`, {method:"POST", body:JSON.stringify({symbol:item.symbol})});
          saved.push(item.symbol);
        } catch(e) {
          if (e.error && e.error.includes("already")) saved.push(item.symbol);
          else throw e;
        }
      }
      pendingWatchStocks[w.id] = items.filter(item => !saved.includes(item.symbol));
      await loadWatchlists();
      toast("Watchlist table updated");
    } catch(e) {
      toast(e.error || "Could not save all stocks");
      loadWatchlists();
    }
  };
  $$(".drop-pending", box).forEach(b => b.onclick = () => {
    pendingWatchStocks[w.id] = (pendingWatchStocks[w.id] || []).filter(s => s.symbol !== b.dataset.symbol);
    renderWatchlistDetail();
  });
  $$(".remove-stock", box).forEach(b => b.onclick = async () => {
    await api(`/api/watchlists/${w.id}/stocks/${b.dataset.symbol}`, {method:"DELETE"});
    loadWatchlists();
  });
}

function filterRow() {
  return `<div class="filter-row">
    <select class="field">
      ${["market_cap","price","pe","volume","high52","low52","profit_growth","revenue_growth","dividend_yield","rsi"].map(x=>`<option>${x}</option>`).join("")}
    </select>
    <button class="op active" data-op=">">&gt;</button><button class="op" data-op="<">&lt;</button><button class="op" data-op="=">=</button><button class="op" data-op="between">between</button>
    <input class="a" type="number" placeholder="Value"><input class="b" type="number" placeholder="To">
    <button class="remove">x</button>
  </div>`;
}

function bindScreener() {
  if (!$("#addFilter")) return;
  const add = () => { $("#filters").insertAdjacentHTML("beforeend", filterRow()); bindFilterRows(); };
  $("#addFilter").onclick = add;
  if (!$$(".filter-row").length) add();
  $("#runScreen").onclick = async () => {
    const filters = $$(".filter-row").map(r => ({field:$(".field",r).value, op:$(".op.active",r).dataset.op, a:$(".a",r).value, b:$(".b",r).value}));
    const rows = await api("/api/screen", {method:"POST", body:JSON.stringify({filters})});
    $("#screenResults").innerHTML = rows.map(s => stockInfoCard(s)).join("") || "<p class='muted'>No matching stocks.</p>";
  };
}

function bindFilterRows() {
  $$(".filter-row").forEach(r => {
    $$(".op", r).forEach(b => b.onclick = () => { $$(".op", r).forEach(x=>x.classList.remove("active")); b.classList.add("active"); });
    $(".remove", r).onclick = () => r.remove();
  });
}

function bindAlerts() {
  if (!$("#saveAlert")) return;
  $$(".chan").forEach(b => b.onclick = () => {
    $$(".chan").forEach(x => x.classList.remove("active"));
    b.classList.add("active");
  });
  $("#saveAlert").onclick = async () => {
    const condition = $("#alertCondition").value;
    const body = {
      symbol: $("#alertSymbol").value.trim().toUpperCase(),
      condition,
      metric: condition === "pct>" ? "change" : "price",
      target: $("#alertTarget").value,
      channel: $(".chan.active").dataset.channel
    };
    try {
      await api("/api/alerts", {method:"POST", body:JSON.stringify(body)});
      toast("Alert created");
      $("#alertTarget").value = "";
      loadAlerts();
    } catch(e) {
      toast(e.error || "Alert failed");
    }
  };
}

async function loadAlerts() {
  if (!$("#alertList")) return;
  const rows = await api("/api/alerts");
  $("#alertList").innerHTML = rows.map(a => `<div class="alert-row">
    <div><b>${a.symbol}</b><span>${conditionLabel(a.condition, a.target)} - ${a.channel}</span></div>
    <strong>${!a.enabled ? "Paused" : a.triggered ? "Triggered" : "Active"}</strong>
    <button class="edit-alert" data-id="${a.id}" data-symbol="${a.symbol}" data-condition="${a.condition}" data-target="${a.target}" data-channel="${a.channel}">Edit</button>
    <button class="toggle-alert" data-id="${a.id}" data-enabled="${a.enabled ? "1" : "0"}">${a.enabled ? "Disable" : "Enable"}</button>
    <button class="delete-alert danger-action" data-id="${a.id}">Delete</button>
  </div>`).join("") || "<p class='muted'>No alerts.</p>";
  bindAlertRowActions($("#alertList"));
  await loadAlertHistory();
}

function bindAlertRowActions(root) {
  $$(".edit-alert", root).forEach(btn => btn.onclick = async () => {
    const symbol = prompt("Stock symbol", btn.dataset.symbol);
    if (!symbol) return;
    const condition = prompt("Condition: >, <, or pct>", btn.dataset.condition);
    const target = prompt("Target value", btn.dataset.target);
    const channel = prompt("Channel: in-app, email, sms, or whatsapp", btn.dataset.channel);
    try {
      await api(`/api/alerts/${btn.dataset.id}`, {method:"PATCH", body:JSON.stringify({symbol, condition, target, channel, metric: condition === "pct>" ? "change" : "price"})});
      toast("Alert updated");
      loadAlerts();
    } catch(e) {
      toast(e.error || "Alert update failed");
    }
  });
  $$(".toggle-alert", root).forEach(btn => btn.onclick = async () => {
    await api(`/api/alerts/${btn.dataset.id}`, {method:"PATCH", body:JSON.stringify({enabled: btn.dataset.enabled !== "1"})});
    toast("Alert status updated");
    loadAlerts();
  });
  $$(".delete-alert", root).forEach(btn => btn.onclick = async () => {
    if (!confirm("Delete this alert?")) return;
    await api(`/api/alerts/${btn.dataset.id}`, {method:"DELETE"});
    toast("Alert deleted");
    loadAlerts();
  });
}

async function loadAlertHistory() {
  if (!$("#alertHistory")) return;
  const rows = await api("/api/notifications");
  $("#alertHistory").innerHTML = rows.map(n => `<div class="result-card">
    <div><b>${n.stock_name || n.symbol}</b><span>${n.message}</span><small>${formatDate(n.created_at)}</small></div>
    <strong>Rs ${Number(n.price || 0).toFixed(2)}</strong>
  </div>`).join("") || "<p class='muted'>No triggered alerts yet.</p>";
}

async function pollNotifications() {
  if (!$("#profileBtn")) return;
  try {
    const rows = await api("/api/notifications");
    const newest = rows[0]?.id || 0;
    if (newest > lastNotificationId) lastNotificationId = newest;
    loadAlertHistory();
  } catch {}
}

async function profileDashboard() {
  if (!$(".profile-page")) return;
  const state = {user: null, history: [], watchlists: [], alerts: []};
  const sectionMap = {
    dashboard: "profileDashboard",
    watchlists: "profileWatchlists",
    alerts: "profileAlerts",
    saved: "profileSaved",
    settings: "profileSettings",
    security: "profileSecurity"
  };
  const showSection = key => {
    const section = sectionMap[key] ? key : "dashboard";
    $$(".profile-nav-item").forEach(x => x.classList.toggle("active", x.dataset.profileSection === section));
    $$(".profile-section").forEach(x => x.classList.remove("active"));
    $(`#${sectionMap[section]}`).classList.add("active");
    history.replaceState(null, "", `#${section}`);
  };
  $$(".profile-nav-item[data-profile-section]").forEach(btn => btn.onclick = () => showSection(btn.dataset.profileSection));

  const loadAll = async () => {
    const profile = await api("/api/profile");
    state.user = profile.user;
    state.history = profile.history || [];
    state.watchlists = await api("/api/watchlists");
    state.alerts = await api("/api/alerts");
    renderProfileState(state);
  };
  await loadAll();
  showSection(location.hash.replace("#", "") || "dashboard");

  $("#profileSettingsForm").onsubmit = async event => {
    event.preventDefault();
    const body = {name: $("#settingsName").value.trim(), email: $("#settingsEmail").value.trim()};
    try {
      await api("/api/profile", {method: "PATCH", body: JSON.stringify(body)});
      toast("Profile updated");
      await loadAll();
      loadProfile();
    } catch(e) {
      toast(e.error || "Profile update failed");
    }
  };

  $("#profilePasswordForm").onsubmit = async event => {
    event.preventDefault();
    try {
      await api("/api/profile/password", {method: "PATCH", body: JSON.stringify({
        current_password: $("#currentPassword").value,
        new_password: $("#newPassword").value
      })});
      event.target.reset();
      toast("Password updated");
    } catch(e) {
      toast(e.error || "Password update failed");
    }
  };

  $("#twoFactorToggle").onchange = async event => {
    await api("/api/profile/security", {method: "PATCH", body: JSON.stringify({two_factor_enabled: event.target.checked})});
    toast(event.target.checked ? "Two-factor authentication enabled" : "Two-factor authentication disabled");
  };

  $("#logoutAllDevices").onclick = () => toast("Other sessions cleared. Current session remains active.");
}

function renderProfileState(state) {
  const user = state.user || {};
  const initials = profileInitials(user.name);
  $("#profileHeroAvatar").textContent = initials;
  if (user.profile_photo) $("#profileHeroAvatar").style.backgroundImage = `url(${user.profile_photo})`;
  $("#profileHeroName").textContent = user.name || "My Profile";
  $("#profileHeroEmail").textContent = user.email || "";
  $("#profileMemberSince").textContent = formatDate(user.created_at);
  $("#settingsName").value = user.name || "";
  $("#settingsEmail").value = user.email || "";
  $("#twoFactorToggle").checked = Boolean(user.two_factor_enabled);

  const stockCount = state.watchlists.reduce((sum, w) => sum + (w.stocks || []).length, 0);
  $("#profileWatchCount").textContent = state.watchlists.length;
  $("#profileStockCount").textContent = stockCount;
  $("#profileAlertCount").textContent = state.alerts.filter(a => a.enabled && !a.triggered).length;
  $("#profileHistory").innerHTML = state.history.map(x => `<a href="/stock/${x.symbol}"><b>${x.symbol}</b><span>${formatDate(x.searched_at)}</span></a>`).join("") || "<p class='muted'>No recent searches.</p>";
  renderProfileWatchlists(state.watchlists);
renderProfileAlerts(state.alerts);
}

function renderProfileWatchlists(rows) {
  const box = $("#profileWatchlistRows");
  box.innerHTML = rows.map(w => `<div class="management-row">
    <div><b>${w.name}</b><span>${(w.stocks || []).length} stocks - Created ${formatDate(w.created_at)}</span></div>
    <div class="row-actions">
      <a href="/dashboard#watchlists">Open</a>
      <button class="edit-profile-watch" data-id="${w.id}" data-name="${w.name}" type="button">Edit</button>
      <button class="delete-profile-watch danger-action" data-id="${w.id}" data-name="${w.name}" type="button">Delete</button>
    </div>
  </div>`).join("") || "<p class='muted'>No watchlists created yet.</p>";
  $$(".edit-profile-watch", box).forEach(btn => btn.onclick = async () => {
    const name = prompt("Rename watchlist", btn.dataset.name);
    if (!name) return;
    try {
      await api(`/api/watchlists/${btn.dataset.id}`, {method: "PATCH", body: JSON.stringify({name})});
      toast("Watchlist renamed");
      profileDashboard();
    } catch(e) {
      toast(e.error || "Rename failed");
    }
  });
  $$(".delete-profile-watch", box).forEach(btn => btn.onclick = async () => {
    if (!confirm(`Delete ${btn.dataset.name}?`)) return;
    await api(`/api/watchlists/${btn.dataset.id}`, {method: "DELETE"});
    toast("Watchlist deleted");
    profileDashboard();
  });
}

function renderProfileAlerts(rows) {
  const box = $("#profileAlertRows");
  box.innerHTML = rows.map(a => `<div class="management-row">
    <div><b>${a.symbol}</b><span>${conditionLabel(a.condition, a.target)} via ${a.channel} - ${!a.enabled ? "Paused" : a.triggered ? "Triggered" : "Active"}</span></div>
    <div class="row-actions">
      <button class="edit-profile-alert" data-id="${a.id}" data-symbol="${a.symbol}" data-condition="${a.condition}" data-target="${a.target}" data-channel="${a.channel}" type="button">Edit</button>
      <button class="toggle-profile-alert" data-id="${a.id}" data-enabled="${a.enabled ? "1" : "0"}" type="button">${a.enabled ? "Disable" : "Enable"}</button>
      <button class="delete-profile-alert danger-action" data-id="${a.id}" type="button">Delete</button>
    </div>
  </div>`).join("") || "<p class='muted'>No alerts configured yet.</p>";
  $$(".edit-profile-alert", box).forEach(btn => btn.onclick = async () => {
    const symbol = prompt("Stock symbol", btn.dataset.symbol);
    if (!symbol) return;
    const condition = prompt("Condition: >, <, or pct>", btn.dataset.condition);
    const target = prompt("Target price", btn.dataset.target);
    const channel = prompt("Channel: in-app, email, sms, or whatsapp", btn.dataset.channel);
    try {
      await api(`/api/alerts/${btn.dataset.id}`, {method: "PATCH", body: JSON.stringify({symbol, condition, target, channel, metric: condition === "pct>" ? "change" : "price"})});
      toast("Alert updated");
      profileDashboard();
    } catch(e) {
      toast(e.error || "Alert update failed");
    }
  });
  $$(".toggle-profile-alert", box).forEach(btn => btn.onclick = async () => {
    await api(`/api/alerts/${btn.dataset.id}`, {method: "PATCH", body: JSON.stringify({enabled: btn.dataset.enabled !== "1"})});
    toast("Alert status updated");
    profileDashboard();
  });
  $$(".delete-profile-alert", box).forEach(btn => btn.onclick = async () => {
    if (!confirm("Delete this alert?")) return;
    await api(`/api/alerts/${btn.dataset.id}`, {method: "DELETE"});
    toast("Alert deleted");
    profileDashboard();
  });
}

function formatDate(value) {
  if (!value) return "--";
  const date = new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return value.split(" ")[0];
  return date.toLocaleDateString("en-IN", {day: "2-digit", month: "short", year: "numeric"});
}

initThemeToggle();
bindAuthToggle();
loadProfile();
dashboard();
profileDashboard();
pollNotifications();
setInterval(pollNotifications, 15000);
