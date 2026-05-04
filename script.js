const storeKey = "riceWholesaleProData";
const appData = loadData();
let salesChart;
let stockChart;
const pkrFormatter = new Intl.NumberFormat("en-PK", {
  style: "currency",
  currency: "PKR",
  maximumFractionDigits: 0
});

const els = {
  loginScreen: document.getElementById("loginScreen"),
  appShell: document.getElementById("appShell"),
  globalLoader: document.getElementById("globalLoader"),
  toast: document.getElementById("appToast"),
  toastMessage: document.getElementById("toastMessage"),
  reportOutput: document.getElementById("reportOutput")
};

document.addEventListener("DOMContentLoaded", init);

function init() {
  seedIfEmpty();
  normalizeProductTypes();
  normalizeVendorMaterials();
  normalizeCustomers();
  appData.reports = appData.reports || [];
  appData.customers = appData.customers || [];
  appData.vendors = appData.vendors || [];
  ensureDemoData();
  normalizeCustomers();
  normalizeVendors();
  appData.stockAdjustments = appData.stockAdjustments || [];
  normalizeProductsInventory();

  autoApplyMarketRatesOnce();

  bindMarketRates();

  bindAuth();
  bindNavigation();
  bindLogout();
  bindForms();
  bindReports();
  bindCustomerTools();
  bindVendorTools();
  bindInventoryTools();
  syncVendorCategoryPreview();
  initScrollAnimations();
}

function normalizePhoneDigits(value) {
  return (value || "").toString().replace(/\D/g, "");
}

function normalizeCustomer(customer) {
  const c = customer;
  if (!c) return c;
  c.business = (c.business || "").toString();
  const allowedSegments = new Set(["Retail", "Wholesale", "Exporter"]);
  c.segment = allowedSegments.has(c.segment) ? c.segment : "Retail";
  const allowedTerms = new Set(["Cash", "Credit 7", "Credit 15", "Credit 30"]);
  c.paymentTerms = allowedTerms.has(c.paymentTerms) ? c.paymentTerms : "Cash";
  c.creditLimit = typeof c.creditLimit === "number" ? c.creditLimit : Number(c.creditLimit || 0) || 500000;
  c.notes = (c.notes || "").toString();
  c.balance = typeof c.balance === "number" ? c.balance : Number(c.balance || 0) || 0;
  c.createdAt = c.createdAt || new Date().toISOString();
  c.lastPurchaseAt = c.lastPurchaseAt || new Date(Date.now() - 7 * 86400000).toISOString();
  return c;
}

function normalizeCustomers() {
  if (!appData.customers?.length) return;
  let changed = false;
  appData.customers.forEach((raw) => {
    const before = JSON.stringify(raw);
    normalizeCustomer(raw);
    const after = JSON.stringify(raw);
    if (before !== after) changed = true;
  });
  if (changed) persist();
}

function normalizeVendor(vendor) {
  const v = vendor;
  if (!v) return v;

  v.business = (v.business || "").toString();
  v.city = (v.city || "").toString();
  v.ntn = (v.ntn || "").toString();
  v.notes = (v.notes || "").toString();

  v.materialRaw = (v.materialRaw || "").toString();
  const coarseCategories = new Set(["Basmati", "IRRI", "Sella"]);
  const material = (v.material || "").toString().trim();
  if (!v.materialRaw && material && !coarseCategories.has(material)) {
    v.materialRaw = material;
  }

  const inferredCategory = mapVendorMaterialToCategory(v.materialRaw || material || "") || "IRRI";
  v.materialCategory = inferredCategory;

  // Keep legacy `material` aligned with normalized category for older assumptions.
  v.material = v.materialCategory;

  const allowedTerms = new Set(["Cash", "Credit 7", "Credit 15", "Credit 30"]);
  v.paymentTerms = allowedTerms.has(v.paymentTerms) ? v.paymentTerms : "Cash";

  const allowedStatus = new Set(["Active", "Hold", "Blacklist"]);
  v.status = allowedStatus.has(v.status) ? v.status : "Active";

  v.creditLimit =
    typeof v.creditLimit === "number" ? v.creditLimit : Number(v.creditLimit || 0) || 750000;

  v.payable = typeof v.payable === "number" ? v.payable : Number(v.payable || 0) || 0;

  v.leadTimeDays =
    typeof v.leadTimeDays === "number" ? v.leadTimeDays : Number(v.leadTimeDays || 0) || 3;

  v.minOrderBags =
    typeof v.minOrderBags === "number" ? v.minOrderBags : Number(v.minOrderBags || 0) || 50;

  v.createdAt = v.createdAt || new Date().toISOString();
  v.updatedAt = v.updatedAt || v.createdAt;
  return v;
}

function normalizeVendors() {
  if (!appData.vendors?.length) return;
  let changed = false;
  appData.vendors.forEach((raw) => {
    const before = JSON.stringify(raw);
    normalizeVendor(raw);
    const after = JSON.stringify(raw);
    if (before !== after) changed = true;
  });
  if (changed) persist();
}

function bindMarketRates() {
  const btn = document.getElementById("applyRatesBtn");
  if (!btn) return;
  btn.addEventListener("click", () => {
    const get = (id) => Number(document.getElementById(id).value);
    const basSell = get("rateBasmatiSell");
    const basCost = get("rateBasmatiCost");
    const irriSell = get("rateIrriSell");
    const irriCost = get("rateIrriCost");
    const selSell = get("rateSellaSell");
    const selCost = get("rateSellaCost");

    if ([basSell, basCost, irriSell, irriCost, selSell, selCost].some((x) => Number.isNaN(x) || x <= 0)) {
      showToast("Please enter valid positive numbers for all rates.");
      return;
    }

    showLoader(true);
    setTimeout(() => {
      applyRatesToProducts({
        Basmati: { sell: basSell, cost: basCost },
        IRRI: { sell: irriSell, cost: irriCost },
        Sella: { sell: selSell, cost: selCost }
      });
        // Non-destructive: keep sales history, only recalc finances.
        recalcSalesUsingCurrentRates();
      persist();
      showLoader(false);
      localStorage.setItem("riceManualRatesSet", "1");
      // Prevent one-time auto-rate logic from overwriting manual values.
      localStorage.setItem("riceMarketRatesAppliedOnce", "1");
      showToast("Market rates updated.");
      refreshAll();
    }, 450);
  });
}

function applyRatesToProducts(map) {
  (appData.products || []).forEach((p) => {
    if (!map[p.type]) return;
    p.price = Math.round(map[p.type].sell);
    p.costPrice = Math.round(map[p.type].cost);
  });
}

function reseedDemoSalesUsingCurrentRates() {
  // Keep it simple so charts & profit update immediately.
  const typeToProduct = {};
  (appData.products || []).forEach((p) => {
    if (p.type === "Basmati" || p.type === "IRRI" || p.type === "Sella") {
      if (!typeToProduct[p.type]) typeToProduct[p.type] = p;
    }
  });

  const baseQtyByType = { Basmati: 260, IRRI: 120, Sella: 45 };
  Object.entries(typeToProduct).forEach(([type, p]) => {
    p.quantity = baseQtyByType[type] || p.quantity;
  });

  appData.sales = [];
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const salesPlan = [
    {
      type: "Basmati",
      entries: [
        { mode: "sale", qty: 22, dayAgo: 0, factor: 1.02 },
        { mode: "return", qty: 2, dayAgo: 0, factor: 1.02 },
        { mode: "sale", qty: 18, dayAgo: 2, factor: 1.01 },
        { mode: "sale", qty: 26, dayAgo: 5, factor: 1.03 }
      ]
    },
    {
      type: "IRRI",
      entries: [
        { mode: "sale", qty: 34, dayAgo: 1, factor: 1.01 },
        { mode: "return", qty: 3, dayAgo: 1, factor: 1.01 },
        { mode: "sale", qty: 28, dayAgo: 6, factor: 0.99 },
        { mode: "sale", qty: 24, dayAgo: 9, factor: 1.0 }
      ]
    },
    {
      type: "Sella",
      entries: [
        { mode: "sale", qty: 20, dayAgo: 0, factor: 1.01 },
        { mode: "return", qty: 1, dayAgo: 3, factor: 1.0 },
        { mode: "sale", qty: 16, dayAgo: 4, factor: 1.02 },
        { mode: "sale", qty: 22, dayAgo: 8, factor: 1.0 }
      ]
    }
  ];

  salesPlan.forEach((plan) => {
    const product = typeToProduct[plan.type];
    if (!product) return;
    plan.entries.forEach((e) => {
      const sign = e.mode === "return" ? -1 : 1;
      const unitPrice = Math.round(product.price * e.factor);
      const unitCost = product.costPrice;
      const signedQty = sign * e.qty;

      product.quantity = Math.max(0, product.quantity + signedQty);

      const total = e.qty * unitPrice * (e.mode === "return" ? -1 : 1);
      const cogs = e.qty * unitCost * (e.mode === "return" ? -1 : 1);
      const grossProfit = total - cogs;

      appData.sales.push({
        id: crypto.randomUUID(),
        date: new Date(now - e.dayAgo * dayMs).toISOString(),
        productId: product.id,
        productName: product.name,
        mode: e.mode,
        qty: e.qty,
        unitPrice,
        total,
        cogs,
        grossProfit,
        rateFactor: e.factor
      });
    });
  });
}

function recalcSalesUsingCurrentRates() {
  // Update unitPrice/total/cogs/grossProfit for existing sales entries.
  // Does NOT touch appData.sales list (so history remains).
  (appData.sales || []).forEach((entry) => {
    const product = appData.products.find((p) => p.id === entry.productId);
    if (!product) return;

    const sign = entry.mode === "return" ? -1 : 1;
    const factor = typeof entry.rateFactor === "number" ? entry.rateFactor : null;
    const unitPrice = factor ? Math.round(product.price * factor) : entry.unitPrice;
    const total = entry.qty * unitPrice * (sign === -1 ? -1 : 1);
    const cogs = entry.qty * product.costPrice * (sign === -1 ? -1 : 1);
    const grossProfit = total - cogs;

    entry.unitPrice = unitPrice;
    entry.total = total;
    entry.cogs = cogs;
    entry.grossProfit = grossProfit;
  });
}

function getProductUnitCost(p) {
  if (!p) return 0;
  const c = Number(p.costPrice);
  if (Number.isFinite(c) && c > 0) return c;
  const price = Number(p.price) || 0;
  return price > 0 ? Math.round(price * 0.75) : 0;
}

function getReorderPoint(p) {
  const n = Number(p?.reorderPoint);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 50;
}

function isProductLowStock(p) {
  return p.quantity <= getReorderPoint(p);
}

function normalizeProductsInventory() {
  let changed = false;
  (appData.products || []).forEach((p) => {
    const rp = p.reorderPoint;
    if (rp === undefined || rp === null || Number.isNaN(Number(rp))) {
      p.reorderPoint = 50;
      changed = true;
    } else {
      const n = Math.max(0, Math.round(Number(rp)));
      if (p.reorderPoint !== n) {
        p.reorderPoint = n;
        changed = true;
      }
    }
  });
  if (changed) persist();
}

function lastInventoryMovementMs(productId) {
  let max = 0;
  (appData.sales || []).forEach((s) => {
    if (s.productId === productId) {
      const t = new Date(s.date).getTime();
      if (t > max) max = t;
    }
  });
  (appData.stockAdjustments || []).forEach((a) => {
    if (a.productId === productId) {
      const t = new Date(a.date).getTime();
      if (t > max) max = t;
    }
  });
  return max || null;
}

function daysIdleForProduct(productId) {
  const ms = lastInventoryMovementMs(productId);
  if (!ms) return null;
  return Math.floor((Date.now() - ms) / 86400000);
}

function weeklyRunRateBags(productId) {
  const windowMs = 30 * 86400000;
  const since = Date.now() - windowMs;
  let qtyOut = 0;
  (appData.sales || []).forEach((s) => {
    if (s.productId !== productId || s.mode !== "sale") return;
    if (new Date(s.date).getTime() < since) return;
    qtyOut += s.qty;
  });
  const weeks = windowMs / (7 * 86400000);
  if (qtyOut > 0) return Math.max(1, Math.round(qtyOut / weeks));
  return null;
}

function getFilteredInventorySorted() {
  const q = (document.getElementById("inventorySearch")?.value || "").trim().toLowerCase();
  const typeFilter = document.getElementById("inventoryTypeFilter")?.value || "";
  const lowOnly = Boolean(document.getElementById("inventoryLowOnly")?.checked);
  const sort = document.getElementById("inventorySort")?.value || "name_asc";

  let rows = (appData.products || []).map((p) => ({ ...p }));
  rows = rows.filter((p) => {
    if (typeFilter && p.type !== typeFilter) return false;
    if (lowOnly && !isProductLowStock(p)) return false;
    if (!q) return true;
    return `${p.name} ${p.type}`.toLowerCase().includes(q);
  });

  rows.sort((a, b) => {
    const costA = getProductUnitCost(a);
    const costB = getProductUnitCost(b);
    const valA = a.quantity * costA;
    const valB = b.quantity * costB;
    const idleA = daysIdleForProduct(a.id);
    const idleB = daysIdleForProduct(b.id);
    const idleSortA = idleA === null ? 1e9 : idleA;
    const idleSortB = idleB === null ? 1e9 : idleB;
    switch (sort) {
      case "name_desc":
        return b.name.localeCompare(a.name);
      case "qty_desc":
        return b.quantity - a.quantity;
      case "qty_asc":
        return a.quantity - b.quantity;
      case "value_desc":
        return valB - valA;
      case "idle_desc":
        return idleSortB - idleSortA;
      case "name_asc":
      default:
        return a.name.localeCompare(b.name);
    }
  });

  return rows;
}

function fillInventoryAdjustSelect() {
  const sel = document.getElementById("inventoryAdjustProduct");
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML = (appData.products || [])
    .map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`)
    .join("");
  const still = (appData.products || []).some((p) => p.id === current);
  sel.value = still ? current : appData.products?.[0]?.id || "";
}

function bindInventoryTools() {
  const section = document.getElementById("inventory");
  if (!section || section.dataset.invToolsBound === "1") return;
  section.dataset.invToolsBound = "1";

  const rerenderInventoryBlocks = () => {
    renderInventory();
    renderInventoryInsights();
    renderInventoryForecast();
    renderProductInsights();
  };

  document.getElementById("inventorySearch")?.addEventListener("input", rerenderInventoryBlocks);
  document.getElementById("inventoryTypeFilter")?.addEventListener("change", rerenderInventoryBlocks);
  document.getElementById("inventoryLowOnly")?.addEventListener("change", rerenderInventoryBlocks);
  document.getElementById("inventorySort")?.addEventListener("change", rerenderInventoryBlocks);

  document.getElementById("exportInventoryCsv")?.addEventListener("click", () => {
    const rows = getFilteredInventorySorted().map((p) => {
      const lastMs = lastInventoryMovementMs(p.id);
      const lastStr = lastMs ? new Date(lastMs).toLocaleString() : "Never";
      const idle = daysIdleForProduct(p.id);
      const idleStr = idle === null ? "" : String(idle);
      const value = Math.round(p.quantity * getProductUnitCost(p));
      const low = isProductLowStock(p) ? "Low" : "OK";
      return [
        escapeCsvField(p.name),
        escapeCsvField(p.type),
        String(Math.round(p.quantity)),
        String(getReorderPoint(p)),
        String(value),
        escapeCsvField(lastStr),
        idleStr,
        escapeCsvField(low)
      ].join(",");
    });
    const csv = ["Name,Type,Qty_Bags,ReorderAt,ValueAtCost_PKR,LastMovement,DaysIdle,Status", ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "inventory-snapshot.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Inventory CSV downloaded.");
  });

  document.getElementById("inventoryAdjustForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const productId = document.getElementById("inventoryAdjustProduct")?.value;
    const direction = document.getElementById("inventoryAdjustDirection")?.value || "remove";
    const qty = Number(document.getElementById("inventoryAdjustQty")?.value);
    const reason = document.getElementById("inventoryAdjustReason")?.value || "Other";
    const note = (document.getElementById("inventoryAdjustNote")?.value || "").trim();

    const product = appData.products.find((p) => p.id === productId);
    if (!product) {
      showToast("Select a valid product.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast("Enter a valid bag quantity.");
      return;
    }

    const delta = direction === "add" ? Math.round(qty) : -Math.round(qty);
    const nextQty = product.quantity + delta;
    if (nextQty < 0) {
      showToast("Not enough stock for this adjustment.");
      return;
    }

    product.quantity = nextQty;
    appData.stockAdjustments.push({
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      productId: product.id,
      productName: product.name,
      qtyDelta: delta,
      reason,
      note
    });
    persist();
    document.getElementById("inventoryAdjustQty").value = "1";
    document.getElementById("inventoryAdjustNote").value = "";
    showToast("Stock adjustment saved.");
    refreshAll();
  });

  section.addEventListener("change", (e) => {
    const el = e.target;
    if (!el.matches?.("input[data-reorder-product]")) return;
    const id = el.dataset.reorderProduct;
    const p = appData.products.find((x) => x.id === id);
    if (!p) return;
    let v = Math.round(Number(el.value));
    if (!Number.isFinite(v) || v < 0) v = 0;
    p.reorderPoint = v;
    el.value = String(v);
    persist();
    refreshAll();
  });
}

function normalizeProductTypes() {
  // Keep UI limited to: Basmati / IRRI / Sella.
  // Existing saved items might have older or detailed type names (e.g. "IRRI-6", "1121 Sella").
  let changed = false;
  (appData.products || []).forEach((p) => {
    const raw = (p.type || "").toString();
    const lower = raw.toLowerCase();
    let next = null;

    if (lower.includes("basmati")) next = "Basmati";
    else if (lower.includes("sella")) next = "Sella";
    else if (lower.includes("irri")) next = "IRRI";

    if (next && p.type !== next) {
      p.type = next;
      changed = true;
    }
  });

  if (changed) persist();
}

function normalizeVendorMaterials() {
  let changed = false;
  (appData.vendors || []).forEach((v) => {
    const material = (v.material || "").toString().trim();
    const materialRawExisting = (v.materialRaw || "").toString().trim();
    const inferred = mapVendorMaterialToCategory(materialRawExisting || material);

    // Preserve free-text material for the UI; keep `material` as the coarse category for legacy logic.
    if (!materialRawExisting && material && material !== inferred) {
      v.materialRaw = material;
      changed = true;
    }

    if (inferred && v.material !== inferred) {
      v.material = inferred;
      changed = true;
    }
  });
  if (changed) persist();
}

function mapVendorMaterialToCategory(raw) {
  const lower = (raw || "").toLowerCase();
  if (!lower) return "";
  if (lower.includes("basmati")) return "Basmati";
  if (lower.includes("sella") || lower.includes("1121")) return "Sella";
  if (lower.includes("irri")) return "IRRI";
  // If user writes generic "rice"/"bulk" without exact variety, treat it as IRRI bulk.
  if (lower.includes("rice") || lower.includes("bulk") || lower.includes("grain")) return "IRRI";
  return "IRRI";
}

function syncVendorCategoryPreview() {
  const input = document.getElementById("vendorMaterial");
  const out = document.getElementById("vendorCategory");
  if (!input || !out) return;
  const cat = mapVendorMaterialToCategory(input.value);
  out.value = cat || "Mapped on save";
}

function bindAuth() {
  document.getElementById("loginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("loginId").value.trim();
    const pw = document.getElementById("loginPassword").value.trim();

    if (!id || !pw) {
      showToast("Please enter Login ID and Password.");
      return;
    }
    if (id !== "admin" || pw !== "12345") {
      showToast("Invalid credentials. Use admin / 12345");
      return;
    }
    showLoader(true);
    setTimeout(() => {
      els.loginScreen.classList.add("d-none");
      els.appShell.classList.remove("d-none");
      document.getElementById("loginPassword").value = "";
      showLoader(false);
      refreshAll();
      showToast("Welcome to Rice Wholesale Pro");
    }, 1200);
  });
}

function closeMobileTopNav() {
  const collapseEl = document.getElementById("topNav");
  if (!collapseEl?.classList.contains("show")) return;

  if (typeof bootstrap !== "undefined" && bootstrap.Collapse) {
    const inst =
      bootstrap.Collapse.getInstance(collapseEl) ?? bootstrap.Collapse.getOrCreateInstance(collapseEl);
    inst.hide();
  } else {
    collapseEl.classList.remove("show");
    const toggler = document.querySelector('.navbar-toggler[data-bs-target="#topNav"]');
    toggler?.classList.add("collapsed");
    toggler?.setAttribute("aria-expanded", "false");
  }
}

function bindNavigation() {
  document.querySelectorAll(".nav-route").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      closeMobileTopNav();
      const page = link.dataset.page;
      switchPage(page);
      document.getElementById("mobileSidebar")?.classList.remove("show");
    });
  });
  const sidebarToggle = document.getElementById("sidebarToggle");
  const closeSidebar = document.getElementById("closeSidebar");
  if (sidebarToggle) {
    sidebarToggle.addEventListener("click", () => {
      document.getElementById("mobileSidebar").classList.toggle("show");
    });
  }
  if (closeSidebar) {
    closeSidebar.addEventListener("click", () => {
      document.getElementById("mobileSidebar").classList.remove("show");
    });
  }
}

function bindLogout() {
  const logout = () => {
    showLoader(true);
    setTimeout(() => {
      closeMobileTopNav();
      els.appShell.classList.add("d-none");
      els.loginScreen.classList.remove("d-none");
      document.getElementById("mobileSidebar").classList.remove("show");
      document.getElementById("loginPassword").value = "";
      switchPage("dashboard");
      showLoader(false);
      showToast("You have been logged out.");
    }, 600);
  };

  document.getElementById("logoutBtn").addEventListener("click", logout);
  document.getElementById("logoutBtnMobile").addEventListener("click", logout);
}

function bindForms() {
  document.getElementById("productForm").addEventListener("submit", onProductSave);
  document.getElementById("productSearch").addEventListener("input", renderProducts);
  document.getElementById("productFilterType").addEventListener("change", renderProducts);

  document.getElementById("warehouseForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const location = document.getElementById("whLocation").value.trim();
    const capacity = Number(document.getElementById("whCapacity").value);
    if (!location || capacity <= 0) {
      showToast("Please provide valid warehouse details.");
      return;
    }
    appData.warehouses.push({ id: crypto.randomUUID(), location, capacity });
    persist();
    e.target.reset();
    renderWarehouses();
    showToast("Warehouse location added.");
  });

  document.getElementById("salesForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const productId = document.getElementById("saleProduct").value;
    const qty = Number(document.getElementById("saleQty").value);
    const mode = document.getElementById("saleType").value;
    const unitPrice = Number(document.getElementById("salePrice").value);
    const product = appData.products.find((p) => p.id === productId);

    if (!product || qty <= 0 || unitPrice <= 0) {
      showToast("Complete all sales fields with valid values.");
      return;
    }
    if (mode === "sale" && product.quantity < qty) {
      showToast("Not enough stock for this sale.");
      return;
    }

    product.quantity += mode === "return" ? qty : -qty;
    appData.sales.push({
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      productId,
      productName: product.name,
      mode,
      qty,
      unitPrice,
      total: qty * unitPrice * (mode === "return" ? -1 : 1),
      cogs: qty * (product.costPrice || product.price * 0.75) * (mode === "return" ? -1 : 1),
      grossProfit:
        qty * unitPrice * (mode === "return" ? -1 : 1) -
        qty * (product.costPrice || product.price * 0.75) * (mode === "return" ? -1 : 1)
    });
    persist();
    e.target.reset();
    refreshAll();
    showToast(`${mode === "sale" ? "Sale" : "Return"} recorded`);
  });

  document.getElementById("customerForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("customerName").value.trim();
    const business = document.getElementById("customerBusiness").value.trim();
    const phoneRaw = document.getElementById("customerPhone").value.trim();
    const city = document.getElementById("customerCity").value.trim();
    const segment = document.getElementById("customerSegment").value;
    const paymentTerms = document.getElementById("customerPaymentTerms").value;
    const creditLimit = Number(document.getElementById("customerCreditLimit").value);
    const outstandingRaw = document.getElementById("customerOutstanding").value.trim();
    const notes = document.getElementById("customerNotes").value.trim();

    if (!name || !phoneRaw || !city) {
      showToast("Please enter customer name, phone, and city.");
      return;
    }

    const phoneDigits = normalizePhoneDigits(phoneRaw);
    if (phoneDigits.length < 10) {
      showToast("Please enter a valid phone number.");
      return;
    }

    const dup = appData.customers.some((c) => normalizePhoneDigits(c.phone) === phoneDigits);
    if (dup) {
      showToast("This phone number already exists. Please use a unique phone.");
      return;
    }

    const outstanding = outstandingRaw ? Number(outstandingRaw) : NaN;
    const balance = Number.isFinite(outstanding) && outstanding >= 0 ? Math.round(outstanding) : Math.round(20000 + Math.random() * 120000);

    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      showToast("Please enter a valid credit limit.");
      return;
    }

    appData.customers.push(
      normalizeCustomer({
        id: crypto.randomUUID(),
        name,
        business,
        phone: phoneRaw,
        city,
        segment,
        paymentTerms,
        creditLimit: Math.round(creditLimit),
        balance,
        notes,
        createdAt: new Date().toISOString(),
        lastPurchaseAt: new Date().toISOString()
      })
    );
    persist();
    e.target.reset();
    // Sensible defaults after reset
    document.getElementById("customerCreditLimit").value = "500000";
    renderCustomers();
    showToast("Customer added.");
  });

  document.getElementById("vendorForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("vendorName").value.trim();
    const business = document.getElementById("vendorBusiness").value.trim();
    const phoneRaw = document.getElementById("vendorPhone").value.trim();
    const city = document.getElementById("vendorCity").value.trim();
    const ntn = document.getElementById("vendorNtn").value.trim();
    const materialRaw = document.getElementById("vendorMaterial").value.trim();
    const paymentTerms = document.getElementById("vendorPaymentTerms").value;
    const creditLimit = Number(document.getElementById("vendorCreditLimit").value);
    const payableRaw = document.getElementById("vendorPayable").value.trim();
    const leadTimeDays = Number(document.getElementById("vendorLeadTimeDays").value);
    const minOrderBags = Number(document.getElementById("vendorMinOrderBags").value);
    const status = document.getElementById("vendorStatus").value;
    const notes = document.getElementById("vendorNotes").value.trim();

    if (!name || !phoneRaw || !city || !materialRaw) {
      showToast("Please enter vendor name, phone, city, and material.");
      return;
    }

    const phoneDigits = normalizePhoneDigits(phoneRaw);
    if (phoneDigits.length < 10) {
      showToast("Please enter a valid phone number.");
      return;
    }

    const dup = appData.vendors.some((v) => normalizePhoneDigits(v.phone) === phoneDigits);
    if (dup) {
      showToast("This phone number already exists. Please use a unique phone.");
      return;
    }

    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      showToast("Please enter a valid credit limit.");
      return;
    }

    if (!Number.isFinite(leadTimeDays) || leadTimeDays <= 0) {
      showToast("Please enter a valid lead time (days).");
      return;
    }

    if (!Number.isFinite(minOrderBags) || minOrderBags <= 0) {
      showToast("Please enter a valid minimum order (bags).");
      return;
    }

    const payableParsed = payableRaw ? Number(payableRaw) : NaN;
    const payable =
      Number.isFinite(payableParsed) && payableParsed >= 0
        ? Math.round(payableParsed)
        : Math.round(30000 + Math.random() * 150000);

    const materialCategory = mapVendorMaterialToCategory(materialRaw);

    appData.vendors.push(
      normalizeVendor({
        id: crypto.randomUUID(),
        name,
        business,
        phone: phoneRaw,
        city,
        ntn,
        materialRaw,
        materialCategory,
        material: materialCategory,
        paymentTerms,
        creditLimit: Math.round(creditLimit),
        payable,
        leadTimeDays: Math.round(leadTimeDays),
        minOrderBags: Math.round(minOrderBags),
        status,
        notes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      })
    );
    persist();
    e.target.reset();
    // Sensible defaults after reset
    document.getElementById("vendorCreditLimit").value = "750000";
    document.getElementById("vendorLeadTimeDays").value = "3";
    document.getElementById("vendorMinOrderBags").value = "50";
    syncVendorCategoryPreview();
    renderVendors();
    showToast("Vendor added.");
  });

  const vendorMaterialInput = document.getElementById("vendorMaterial");
  if (vendorMaterialInput && vendorMaterialInput.dataset.bound !== "1") {
    vendorMaterialInput.dataset.bound = "1";
    vendorMaterialInput.addEventListener("input", syncVendorCategoryPreview);
    vendorMaterialInput.addEventListener("change", syncVendorCategoryPreview);
  }
}

function bindCustomerTools() {
  const search = document.getElementById("customerSearch");
  const city = document.getElementById("customerCityFilter");
  const sort = document.getElementById("customerSort");
  const exportBtn = document.getElementById("exportCustomersCsv");
  if (!search || !city || !sort || !exportBtn) return;
  if (exportBtn.dataset.bound === "1") return;
  exportBtn.dataset.bound = "1";

  const rerender = () => renderCustomers();
  search.addEventListener("input", rerender);
  city.addEventListener("change", rerender);
  sort.addEventListener("change", rerender);

  exportBtn.addEventListener("click", () => {
    const rows = getFilteredCustomersSorted().map((c) =>
      [
        escapeCsvField(c.name),
        escapeCsvField(c.business || ""),
        escapeCsvField(c.phone),
        escapeCsvField(c.city),
        escapeCsvField(c.segment || "Retail"),
        escapeCsvField(c.paymentTerms || "Cash"),
        String(Math.round(Number(c.balance || 0))),
        String(Math.round(Number(c.creditLimit || 0))),
        escapeCsvField(c.notes || "")
      ].join(",")
    );
    const csv = ["Name,Business,Phone,City,Segment,PaymentTerms,Outstanding_PKR,CreditLimit_PKR,Notes", ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "customers.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Customers CSV downloaded.");
  });
}

function bindVendorTools() {
  const search = document.getElementById("vendorSearch");
  const city = document.getElementById("vendorCityFilter");
  const category = document.getElementById("vendorMaterialFilter");
  const status = document.getElementById("vendorStatusFilter");
  const sort = document.getElementById("vendorSort");
  const exportBtn = document.getElementById("exportVendorsCsv");
  if (!search || !city || !category || !status || !sort || !exportBtn) return;
  if (exportBtn.dataset.bound === "1") return;
  exportBtn.dataset.bound = "1";

  const rerender = () => renderVendors();
  search.addEventListener("input", rerender);
  city.addEventListener("change", rerender);
  category.addEventListener("change", rerender);
  status.addEventListener("change", rerender);
  sort.addEventListener("change", rerender);

  exportBtn.addEventListener("click", () => {
    const rows = getFilteredVendorsSorted().map((v) =>
      [
        escapeCsvField(v.name),
        escapeCsvField(v.business || ""),
        escapeCsvField(v.phone),
        escapeCsvField(v.city || ""),
        escapeCsvField(v.ntn || ""),
        escapeCsvField(v.materialRaw || ""),
        escapeCsvField(v.materialCategory || v.material || ""),
        escapeCsvField(v.paymentTerms || "Cash"),
        String(Math.round(Number(v.payable || 0))),
        String(Math.round(Number(v.creditLimit || 0))),
        String(Math.round(Number(v.leadTimeDays || 0))),
        String(Math.round(Number(v.minOrderBags || 0))),
        escapeCsvField(v.status || "Active"),
        escapeCsvField(v.notes || "")
      ].join(",")
    );
    const csv = [
      "Name,Business,Phone,City,NTN,Material,Category,PaymentTerms,Payable_PKR,CreditLimit_PKR,LeadDays,MOQ_Bags,Status,Notes",
      ...rows
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vendors.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Vendors CSV downloaded.");
  });
}

function escapeCsvField(value) {
  const s = (value ?? "").toString();
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function getFilteredCustomersSorted() {
  const q = (document.getElementById("customerSearch")?.value || "").trim().toLowerCase();
  const cityFilter = document.getElementById("customerCityFilter")?.value || "";
  const sort = document.getElementById("customerSort")?.value || "name_asc";

  const filtered = (appData.customers || [])
    .map((c) => normalizeCustomer({ ...c }))
    .filter((c) => {
      if (cityFilter && c.city !== cityFilter) return false;
      if (!q) return true;
      const hay = `${c.name} ${c.business} ${c.phone} ${c.city} ${c.segment} ${c.paymentTerms} ${c.notes}`.toLowerCase();
      return hay.includes(q);
    });

  const sorted = [...filtered].sort((a, b) => {
    switch (sort) {
      case "name_desc":
        return b.name.localeCompare(a.name);
      case "balance_desc":
        return (b.balance || 0) - (a.balance || 0);
      case "balance_asc":
        return (a.balance || 0) - (b.balance || 0);
      case "city_asc":
        return a.city.localeCompare(b.city) || a.name.localeCompare(b.name);
      case "name_asc":
      default:
        return a.name.localeCompare(b.name);
    }
  });

  return sorted;
}

function getFilteredVendorsSorted() {
  const q = (document.getElementById("vendorSearch")?.value || "").trim().toLowerCase();
  const cityFilter = document.getElementById("vendorCityFilter")?.value || "";
  const categoryFilter = document.getElementById("vendorMaterialFilter")?.value || "";
  const statusFilter = document.getElementById("vendorStatusFilter")?.value || "";
  const sort = document.getElementById("vendorSort")?.value || "name_asc";

  const filtered = (appData.vendors || [])
    .map((v) => normalizeVendor({ ...v }))
    .filter((v) => {
      if (cityFilter && v.city !== cityFilter) return false;
      if (categoryFilter && (v.materialCategory || v.material) !== categoryFilter) return false;
      if (statusFilter && v.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${v.name} ${v.business} ${v.phone} ${v.city} ${v.ntn} ${v.materialRaw} ${v.materialCategory} ${v.material} ${v.paymentTerms} ${v.status} ${v.notes}`
        .toLowerCase();
      return hay.includes(q);
    });

  const sorted = [...filtered].sort((a, b) => {
    switch (sort) {
      case "name_desc":
        return b.name.localeCompare(a.name);
      case "payable_desc":
        return (b.payable || 0) - (a.payable || 0);
      case "payable_asc":
        return (a.payable || 0) - (b.payable || 0);
      case "city_asc":
        return (a.city || "").localeCompare(b.city || "") || a.name.localeCompare(b.name);
      case "name_asc":
      default:
        return a.name.localeCompare(b.name);
    }
  });

  return sorted;
}

function waMeLinkFromPhone(phone) {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return "#";
  const pk = digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
  return `https://wa.me/${pk}`;
}

function telHref(phone) {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return "#";
  return `tel:${digits}`;
}

function bindReports() {
  document.getElementById("generateReport").addEventListener("click", (e) => {
    e.preventDefault();
    const type = document.getElementById("reportType").value;
    renderReport(type);
  });

  document.getElementById("exportCSV").addEventListener("click", () => {
    const rows = appData.sales.map((s) =>
      [
        new Date(s.date).toLocaleString(),
        s.productName,
        s.mode,
        s.qty,
        formatCurrency(s.unitPrice),
        formatCurrency(s.total)
      ].join(",")
    );
    const csv = ["Date,Product,Type,Qty,Unit Price,Total", ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rice-report.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("CSV report downloaded.");
  });

  document.getElementById("exportPDF").addEventListener("click", () => {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF();
    pdf.setFontSize(16);
    pdf.text("Rice Wholesale Pro - Sales Report", 14, 18);
    pdf.setFontSize(11);
    appData.sales.slice(0, 20).forEach((item, idx) => {
      const line = `${idx + 1}. ${item.productName} | ${item.mode} | Qty ${item.qty} | Total ${formatCurrency(item.total)}`;
      pdf.text(line, 14, 30 + idx * 8);
    });
    pdf.save("rice-report.pdf");
    showToast("PDF exported successfully.");
  });

  document.getElementById("reportCreateForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("reportId").value;
    const name = document.getElementById("reportName").value.trim();
    const range = document.getElementById("reportRange").value;
    const owner = document.getElementById("reportOwner").value.trim();
    if (!name || !owner) {
      showToast("Please enter report name and owner.");
      return;
    }
    if (id) {
      const report = appData.reports.find((r) => r.id === id);
      if (report) {
        report.name = name;
        report.range = range;
        report.owner = owner;
      }
    } else {
      appData.reports.push({
        id: crypto.randomUUID(),
        name,
        range,
        owner,
        createdAt: new Date().toISOString()
      });
    }
    persist();
    e.target.reset();
    document.getElementById("reportId").value = "";
    document.getElementById("reportSubmitBtn").textContent = "Create";
    renderReportList();
    showToast(id ? "Report updated successfully." : "Report created successfully.");
  });
}

function onProductSave(e) {
  e.preventDefault();
  const id = document.getElementById("productId").value;
  const name = document.getElementById("productName").value.trim();
  const type = document.getElementById("productType").value.trim();
  const price = Number(document.getElementById("productPrice").value);
  const costPrice = Number(document.getElementById("productCost").value);
  const quantity = Number(document.getElementById("productQty").value);

  if (!name || !type || price <= 0 || costPrice <= 0 || quantity < 0) {
    showToast("Please enter valid product data.");
    return;
  }

  if (id) {
    const p = appData.products.find((x) => x.id === id);
    p.name = name;
    p.type = type;
    p.price = price;
    p.costPrice = costPrice;
    p.quantity = quantity;
    showToast("Product updated.");
  } else {
    appData.products.push({
      id: crypto.randomUUID(),
      name,
      type,
      price,
      costPrice,
      quantity,
      reorderPoint: 50
    });
    showToast("Product added.");
  }
  persist();
  e.target.reset();
  document.getElementById("productId").value = "";
  refreshAll();
}

function renderProducts() {
  const q = document.getElementById("productSearch").value.trim().toLowerCase();
  const typeFilter = document.getElementById("productFilterType").value;
  const tbody = document.getElementById("productTableBody");
  tbody.innerHTML = "";

  const types = [...new Set(appData.products.map((p) => p.type))];
  const select = document.getElementById("productFilterType");
  const existing = select.value;
  select.innerHTML = `<option value="">All Types</option>${types
    .map((t) => `<option ${t === existing ? "selected" : ""} value="${t}">${t}</option>`)
    .join("")}`;

  appData.products
    .filter((p) => (!typeFilter || p.type === typeFilter) && `${p.name} ${p.type}`.toLowerCase().includes(q))
    .forEach((p) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${p.name}</td>
        <td>${p.type}</td>
        <td>${formatCurrency(p.price)}</td>
        <td>${formatCurrency(p.costPrice || p.price * 0.75)}</td>
        <td>${p.quantity}</td>
        <td>
          <button class="btn btn-sm btn-outline-info me-1" onclick="editProduct('${p.id}')">Edit</button>
          <button class="btn btn-sm btn-outline-danger" onclick="deleteProduct('${p.id}')">Delete</button>
        </td>`;
      tbody.appendChild(tr);
    });
  fillSalesProductOptions();
  renderInventory();
}

function renderWarehouses() {
  const wrap = document.getElementById("warehouseList");
  wrap.innerHTML = "";
  appData.warehouses.forEach((w) => {
    const used = appData.products.reduce((sum, p) => sum + p.quantity, 0) % (w.capacity || 1);
    const pct = Math.min(100, Math.round((used / w.capacity) * 100));
    const col = document.createElement("div");
    col.className = "col-md-6 col-xl-4";
    col.innerHTML = `
      <div class="glass-card warehouse-card h-100">
        <h6>${w.location}</h6>
        <small class="text-muted">Capacity: ${w.capacity} bags</small>
        <div class="progress mt-3">
          <div class="progress-bar bg-info" style="width:${pct}%">${pct}%</div>
        </div>
      </div>`;
    wrap.appendChild(col);
  });
}

function renderWarehouseSummary() {
  const body = document.getElementById("warehouseSummaryBody");
  if (!body) return;
  body.innerHTML = "";
  if (!appData.warehouses.length) {
    body.innerHTML = `<tr><td colspan="4" class="text-center text-muted">No warehouse data.</td></tr>`;
    return;
  }

  const totalStock = appData.products.reduce((sum, p) => sum + p.quantity, 0);
  const totalCapacity = appData.warehouses.reduce((sum, w) => sum + w.capacity, 0) || 1;
  appData.warehouses.forEach((w) => {
    const allocated = Math.round((w.capacity / totalCapacity) * totalStock);
    const utilization = Math.min(100, Math.round((allocated / w.capacity) * 100));
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${w.location}</td>
      <td>${w.capacity.toLocaleString()} bags</td>
      <td>${allocated.toLocaleString()} bags</td>
      <td>${utilization}%</td>`;
    body.appendChild(tr);
  });
}

function renderProductInsights() {
  const mixEl = document.getElementById("productCategoryMix");
  const priceEl = document.getElementById("pricingInsights");
  const restockEl = document.getElementById("restockRecommendations");
  if (!mixEl || !priceEl || !restockEl) return;

  const byType = {};
  appData.products.forEach((p) => {
    byType[p.type] = (byType[p.type] || 0) + 1;
  });
  mixEl.innerHTML = Object.entries(byType)
    .map(([type, count]) => `<div class="feed-item"><strong>${type}</strong><div class="small text-muted">${count} SKUs active</div></div>`)
    .join("");

  const prices = appData.products.map((p) => p.price);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 0;
  const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
  const cards = [
    { title: "Min Price", value: formatCurrency(min) },
    { title: "Average Price", value: formatCurrency(avg) },
    { title: "Max Price", value: formatCurrency(max) },
    { title: "Price Spread", value: formatCurrency(max - min) }
  ];
  priceEl.innerHTML = cards.map((c) => `<div class="col-6"><div class="mini-stat"><small class="text-muted d-block">${c.title}</small><strong>${c.value}</strong></div></div>`).join("");

  const low = appData.products.filter((p) => isProductLowStock(p));
  restockEl.innerHTML = low.length
    ? low
        .map((p) => {
          const rp = getReorderPoint(p);
          const suggest = Math.max(40, rp * 2 - p.quantity);
          return `<div class="feed-item"><strong>${escapeHtml(p.name)}</strong><div class="small text-muted">Current: ${p.quantity} bags | Reorder at: ${rp} | Suggested: +${suggest}</div></div>`;
        })
        .join("")
    : `<div class="feed-item">All products are sufficiently stocked.</div>`;
}

function renderWarehouseExtras() {
  const dispatchEl = document.getElementById("dispatchPlan");
  const complianceEl = document.getElementById("warehouseCompliance");
  if (!dispatchEl || !complianceEl) return;

  dispatchEl.innerHTML = appData.warehouses
    .map((w, idx) => {
      const etaHours = 6 + idx * 4;
      const truckLoads = 2 + idx;
      return `<div class="feed-item"><strong>${w.location}</strong><div class="small text-muted">${truckLoads} truckloads inbound | ETA ${etaHours}h</div></div>`;
    })
    .join("");

  const complianceCards = [
    { title: "Fire Safety", value: "98%" },
    { title: "Humidity Control", value: "94%" },
    { title: "Stacking Protocol", value: "96%" },
    { title: "Security Checks", value: "99%" }
  ];
  complianceEl.innerHTML = complianceCards.map((c) => `<div class="col-6"><div class="mini-stat"><small class="text-muted d-block">${c.title}</small><strong>${c.value}</strong></div></div>`).join("");
}

function renderInventory() {
  const body = document.getElementById("inventoryBody");
  const totalEl = document.getElementById("inventoryTotalValue");
  if (!body) return;

  fillInventoryAdjustSelect();

  const totalValue = (appData.products || []).reduce(
    (sum, p) => sum + p.quantity * getProductUnitCost(p),
    0
  );
  if (totalEl) totalEl.textContent = formatCurrency(Math.round(totalValue));

  body.innerHTML = "";
  const rows = getFilteredInventorySorted();
  if (!rows.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="8" class="text-center text-muted">No products match your filters.</td>`;
    body.appendChild(tr);
    return;
  }

  rows.forEach((p) => {
    const rp = getReorderPoint(p);
    const low = isProductLowStock(p);
    const lastMs = lastInventoryMovementMs(p.id);
    const lastLabel = lastMs ? new Date(lastMs).toLocaleDateString() : "Never";
    const idleDays = daysIdleForProduct(p.id);
    const idleLabel = idleDays === null ? "—" : String(idleDays);
    const value = Math.round(p.quantity * getProductUnitCost(p));

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="fw-semibold">${escapeHtml(p.name)}</td>
      <td>${escapeHtml(p.type)}</td>
      <td class="text-end ${low ? "low-stock fw-semibold" : ""}">${p.quantity}</td>
      <td class="text-end" style="max-width: 110px">
        <input type="number" min="0" class="form-control form-control-sm text-end" data-reorder-product="${p.id}" value="${rp}" aria-label="Reorder threshold (bags)" />
      </td>
      <td class="text-end">${formatCurrency(value)}</td>
      <td><span class="small text-muted">${lastLabel}</span></td>
      <td class="text-end">${idleLabel}</td>
      <td><span class="badge ${low ? "text-bg-danger" : "text-bg-success"}">${low ? "Low" : "OK"}</span></td>`;
    body.appendChild(tr);
  });
}

function renderInventoryInsights() {
  const movementBox = document.getElementById("inventoryMovements");
  const healthBox = document.getElementById("stockHealthCards");
  if (!movementBox || !healthBox) return;

  const limit = 12;
  const saleRows = (appData.sales || []).map((entry) => ({
    ts: new Date(entry.date).getTime(),
    html: (() => {
      const direction = entry.mode === "sale" ? "Outflow" : "Inflow";
      const label = entry.mode === "sale" ? "Sale" : "Return";
      return `<div class="feed-item"><strong>${label}</strong><div class="small text-muted">${direction} · ${escapeHtml(entry.productName)} | Qty ${entry.qty} | ${new Date(entry.date).toLocaleString()}</div></div>`;
    })()
  }));
  const adjRows = (appData.stockAdjustments || []).map((a) => ({
    ts: new Date(a.date).getTime(),
    html: (() => {
      const sign = a.qtyDelta >= 0 ? "+" : "";
      const note = a.note ? ` · ${escapeHtml(a.note)}` : "";
      return `<div class="feed-item"><strong>Adjustment (${escapeHtml(a.reason)})</strong><div class="small text-muted">${sign}${a.qtyDelta} bags · ${escapeHtml(a.productName)} | ${new Date(a.date).toLocaleString()}${note}</div></div>`;
    })()
  }));
  const combined = [...saleRows, ...adjRows].sort((a, b) => b.ts - a.ts).slice(0, limit);
  movementBox.innerHTML = combined.length
    ? combined.map((x) => x.html).join("")
    : `<div class="feed-item">No movement logs.</div>`;

  const totalItems = appData.products.length;
  const lowStock = appData.products.filter((p) => isProductLowStock(p)).length;
  const healthy = totalItems - lowStock;
  const avgQty = totalItems ? Math.round(appData.products.reduce((a, b) => a + b.quantity, 0) / totalItems) : 0;
  const invValue = Math.round(
    (appData.products || []).reduce((sum, p) => sum + p.quantity * getProductUnitCost(p), 0)
  );
  const stockCards = [
    { title: "Value at Cost", value: formatCurrency(invValue) },
    { title: "Healthy SKUs", value: healthy.toLocaleString() },
    { title: "Low / At Reorder", value: lowStock.toLocaleString() },
    { title: "Avg Qty / SKU", value: avgQty.toLocaleString() }
  ];
  healthBox.innerHTML = stockCards.map((c) => `<div class="col-6"><div class="mini-stat"><small class="text-muted d-block">${c.title}</small><strong>${c.value}</strong></div></div>`).join("");
}

function renderInventoryForecast() {
  const forecastEl = document.getElementById("inventoryForecastCards");
  if (!forecastEl) return;
  const cards = appData.products.slice(0, 4).map((p) => {
    const inferredWeekly = weeklyRunRateBags(p.id);
    const weeklyRunRate = inferredWeekly ?? Math.max(8, Math.round(p.quantity * 0.16));
    const dailyRun = Math.max(1, weeklyRunRate / 7);
    const daysCover = Math.round(p.quantity / dailyRun);
    const risk = daysCover < 12 ? "High risk" : daysCover < 20 ? "Medium risk" : "Low risk";
    const basis = inferredWeekly ? "30d sales trend" : "demo pace";
    return `<div class="col-md-6 col-xl-3"><div class="mini-stat"><small class="text-muted d-block">${escapeHtml(p.name)}</small><strong>${weeklyRunRate} bags/week</strong><div class="small">${daysCover} days cover | ${risk} <span class="text-muted">(${basis})</span></div></div></div>`;
  });
  forecastEl.innerHTML = cards.join("");
}

function renderSales() {
  const body = document.getElementById("salesBody");
  body.innerHTML = "";
  let total = 0;
  [...appData.sales].reverse().forEach((s) => {
    total += s.total;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${new Date(s.date).toLocaleDateString()}</td>
      <td>${s.productName}</td>
      <td>${s.mode}</td>
      <td>${s.qty}</td>
      <td>${formatCurrency(s.unitPrice)}</td>
      <td>${formatCurrency(s.total)}</td>
      <td><button class="btn btn-sm btn-outline-secondary" onclick="printInvoice('${s.id}')">Print</button></td>`;
    body.appendChild(tr);
  });
  document.getElementById("salesTotal").textContent = formatCurrency(total);
}

function renderSalesInsights() {
  const topEl = document.getElementById("topSellingProduct");
  const returnRateEl = document.getElementById("returnRate");
  const avgOrderEl = document.getElementById("avgOrderValue");
  if (!topEl || !returnRateEl || !avgOrderEl) return;

  const saleEntries = appData.sales.filter((s) => s.mode === "sale");
  const returnEntries = appData.sales.filter((s) => s.mode === "return");
  const qtyByProduct = {};
  saleEntries.forEach((entry) => {
    qtyByProduct[entry.productName] = (qtyByProduct[entry.productName] || 0) + entry.qty;
  });
  const topProduct = Object.entries(qtyByProduct).sort((a, b) => b[1] - a[1])[0];
  const totalSaleQty = saleEntries.reduce((sum, s) => sum + s.qty, 0);
  const totalReturnQty = returnEntries.reduce((sum, s) => sum + s.qty, 0);
  const returnRate = totalSaleQty ? ((totalReturnQty / totalSaleQty) * 100).toFixed(1) : "0.0";
  const avgOrder = saleEntries.length
    ? saleEntries.reduce((sum, s) => sum + s.total, 0) / saleEntries.length
    : 0;

  topEl.textContent = topProduct ? `${topProduct[0]} (${topProduct[1]} bags)` : "-";
  returnRateEl.textContent = `${returnRate}%`;
  avgOrderEl.textContent = formatCurrency(avgOrder);
}

function renderSalesExtras() {
  const regionalEl = document.getElementById("regionalSalesSnapshot");
  const customerEl = document.getElementById("customerSignals");
  if (!regionalEl || !customerEl) return;

  const totalSales = appData.sales.filter((x) => x.mode === "sale").reduce((sum, s) => sum + s.total, 0);
  const regions = [
    { name: "Lahore", pct: 34 },
    { name: "Karachi", pct: 29 },
    { name: "Faisalabad", pct: 18 },
    { name: "Peshawar", pct: 11 },
    { name: "Multan", pct: 8 }
  ];
  regionalEl.innerHTML = regions
    .map((r) => `<div class="feed-item"><strong>${r.name}</strong><div class="small text-muted">${r.pct}% contribution | ${formatCurrency((totalSales * r.pct) / 100)}</div></div>`)
    .join("");

  const cards = [
    { title: "Active Buyers", value: "42" },
    { title: "Repeat Purchase Rate", value: "68%" },
    { title: "On-time Payments", value: "91%" },
    { title: "High Value Accounts", value: "12" }
  ];
  customerEl.innerHTML = cards.map((c) => `<div class="col-6"><div class="mini-stat"><small class="text-muted d-block">${c.title}</small><strong>${c.value}</strong></div></div>`).join("");
}

function renderReport(type) {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const ranges = { daily: 1, weekly: 7, monthly: 30 };
  const selected = appData.sales.filter((s) => now - new Date(s.date).getTime() <= ranges[type] * day);
  const saleCount = selected.filter((x) => x.mode === "sale").length;
  const returnCount = selected.filter((x) => x.mode === "return").length;
  const value = selected.reduce((a, b) => a + b.total, 0);
  const cogs = selected.reduce((sum, entry) => sum + Math.abs(resolveCogs(entry)), 0);
  const grossProfit = selected.reduce((sum, entry) => sum + resolveGrossProfit(entry), 0);
  els.reportOutput.innerHTML = `
    <h5 class="mb-3 text-capitalize">${type} Report</h5>
    <p>Total entries: <strong>${selected.length}</strong></p>
    <p>Sales: <strong>${saleCount}</strong> | Returns: <strong>${returnCount}</strong></p>
    <p>Revenue: <strong>${formatCurrency(value)}</strong> | COGS: <strong>${formatCurrency(cogs)}</strong></p>
    <p>Gross Profit: <strong>${formatCurrency(grossProfit)}</strong></p>`;
}

function renderReportList() {
  const body = document.getElementById("reportListBody");
  if (!body) return;
  body.innerHTML = "";
  if (!appData.reports.length) {
    body.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No reports created yet.</td></tr>`;
    return;
  }
  [...appData.reports]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .forEach((r) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${r.name}</td>
        <td class="text-capitalize">${r.range}</td>
        <td>${r.owner}</td>
        <td>${new Date(r.createdAt).toLocaleDateString()}</td>
        <td>
          <button class="btn btn-sm btn-outline-info me-1" onclick="editReport('${r.id}')">Edit</button>
          <button class="btn btn-sm btn-outline-danger" onclick="deleteReport('${r.id}')">Delete</button>
        </td>`;
      body.appendChild(tr);
    });
}

function renderDashboard() {
  const totalStock = appData.products.reduce((sum, p) => sum + p.quantity, 0);
  const totalSales = appData.sales.filter((s) => s.mode === "sale").reduce((sum, s) => sum + s.total, 0);
  const returns = appData.sales.filter((s) => s.mode === "return").reduce((sum, s) => sum + Math.abs(s.total), 0);
  const grossProfit = appData.sales.reduce((sum, s) => sum + resolveGrossProfit(s), 0);
  const operatingExpense = Math.round((totalSales - returns) * 0.03);
  const profit = grossProfit - operatingExpense;
  const pending = Math.max(5, 26 - appData.sales.length);

  animateCounter("totalStockCounter", totalStock);
  animateCounter("totalSalesCounter", Math.round(totalSales), formatCurrency);
  animateCounter("profitCounter", Math.round(Math.max(profit, 0)), formatCurrency);
  animateCounter("pendingCounter", pending);
  renderCharts();
  renderSalesByTypeTable();
  renderBusinessHighlights(totalStock, totalSales, profit, pending);
  renderActivityFeed();
}

function renderBusinessHighlights(totalStock, totalSales, profit, pending) {
  const wrap = document.getElementById("businessHighlights");
  if (!wrap) return;
  const highestPriced = [...appData.products].sort((a, b) => b.price - a.price)[0];
  const lowStockCount = appData.products.filter((p) => isProductLowStock(p)).length;
  const cards = [
    { title: "Revenue Run Rate", value: formatCurrency(Math.round(totalSales * 1.18)) },
    { title: "Current Profit", value: formatCurrency(Math.round(profit)) },
    { title: "Total Stock Units", value: totalStock.toLocaleString() },
    { title: "Pending Orders", value: pending.toLocaleString() },
    { title: "Low Stock Items", value: lowStockCount.toLocaleString() },
    { title: "Premium Product", value: highestPriced ? highestPriced.name : "-" }
  ];
  wrap.innerHTML = cards.map((c) => `<div class="col-6"><div class="mini-stat"><small class="text-muted d-block">${c.title}</small><strong>${c.value}</strong></div></div>`).join("");
}

function renderActivityFeed() {
  const feed = document.getElementById("activityFeed");
  if (!feed) return;
  const events = [...appData.sales]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 8)
    .map((entry) => {
      const label = entry.mode === "sale" ? "Sale Completed" : "Return Processed";
      const amount = formatCurrency(Math.abs(entry.total));
      return `<div class="feed-item"><strong>${label}</strong><div class="small text-muted">${entry.productName} | Qty ${entry.qty} | ${amount}</div></div>`;
    });
  feed.innerHTML = events.length ? events.join("") : `<div class="feed-item">No recent activity found.</div>`;
}

function renderCharts() {
  const salesCanvas = document.getElementById("salesChart");
  const stockCanvas = document.getElementById("stockChart");

  // If Chart.js CDN didn't load (offline / blocked), avoid crashing the whole app.
  if (typeof Chart === "undefined") {
    if (salesCanvas) salesCanvas.replaceWith(buildChartFallback("Charts failed to load. Please check internet / CDN access."));
    if (stockCanvas) stockCanvas.replaceWith(buildChartFallback("Charts failed to load. Please check internet / CDN access."));
    return;
  }

  if (!salesCanvas || !stockCanvas) return;

  const typeMetrics = getSalesByTypeMetrics();
  const labels = Object.keys(typeMetrics);
  const salesValues = labels.map((type) => typeMetrics[type].grossSales);
  const returnValues = labels.map((type) => typeMetrics[type].returns);
  const netValues = labels.map((type) => typeMetrics[type].netSales);

  if (salesChart) salesChart.destroy();
  salesChart = new Chart(salesCanvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Gross Sales (PKR)",
          data: salesValues,
          borderWidth: 1
        },
        {
          label: "Returns (PKR)",
          data: returnValues,
          borderWidth: 1
        },
        {
          label: "Net Sales (PKR)",
          type: "line",
          data: netValues,
          tension: 0.35,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: getComputedStyle(document.body).color } },
        tooltip: {
          callbacks: {
            label(context) {
              const value = context.parsed.y ?? context.parsed;
              return `${context.dataset.label}: ${formatCurrency(value)}`;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: getComputedStyle(document.body).color } },
        y: {
          ticks: {
            color: getComputedStyle(document.body).color,
            callback(value) {
              return formatCurrency(value);
            }
          }
        }
      }
    }
  });

  if (stockChart) stockChart.destroy();
  stockChart = new Chart(stockCanvas, {
    type: "doughnut",
    data: {
      labels: appData.products.map((p) => p.name),
      datasets: [{ data: appData.products.map((p) => p.quantity) }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: getComputedStyle(document.body).color } },
        tooltip: {
          callbacks: {
            label(context) {
              return `${context.label}: ${formatCurrency(context.parsed)}`;
            }
          }
        }
      }
    }
  });
}

function buildChartFallback(message) {
  const div = document.createElement("div");
  div.className = "chart-fallback d-flex align-items-center justify-content-center text-center p-4";
  div.innerHTML = `<div><div class="fw-semibold mb-1">Charts unavailable</div><div class="text-muted small">${message}</div></div>`;
  return div;
}

function renderSalesByTypeTable() {
  const body = document.getElementById("salesByTypeBody");
  if (!body) return;
  const typeMetrics = getSalesByTypeMetrics();
  const rows = Object.entries(typeMetrics).sort((a, b) => b[1].netSales - a[1].netSales);

  body.innerHTML = "";
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No sales records yet.</td></tr>`;
    return;
  }

  rows.forEach(([type, metrics]) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${type}</td>
      <td>${metrics.saleQty.toLocaleString()}</td>
      <td>${metrics.returnQty.toLocaleString()}</td>
      <td>${formatCurrency(metrics.grossSales)}</td>
      <td>${formatCurrency(metrics.returns)}</td>
      <td class="${metrics.netSales < 0 ? "low-stock" : ""}">${formatCurrency(metrics.netSales)}</td>
    `;
    body.appendChild(tr);
  });
}

function getSalesByTypeMetrics() {
  const typeMetrics = {};
  appData.products.forEach((p) => {
    if (!typeMetrics[p.type]) {
      typeMetrics[p.type] = {
        grossSales: 0,
        returns: 0,
        netSales: 0,
        saleQty: 0,
        returnQty: 0
      };
    }
  });

  appData.sales.forEach((entry) => {
    const product = appData.products.find((p) => p.id === entry.productId);
    const type = product?.type || "Unknown";
    if (!typeMetrics[type]) {
      typeMetrics[type] = {
        grossSales: 0,
        returns: 0,
        netSales: 0,
        saleQty: 0,
        returnQty: 0
      };
    }
    if (entry.mode === "sale") {
      typeMetrics[type].grossSales += entry.total;
      typeMetrics[type].saleQty += entry.qty;
    } else {
      typeMetrics[type].returns += Math.abs(entry.total);
      typeMetrics[type].returnQty += entry.qty;
    }
    typeMetrics[type].netSales = typeMetrics[type].grossSales - typeMetrics[type].returns;
  });

  return typeMetrics;
}

function switchPage(pageId) {
  window.scrollTo(0, 0);
  showLoader(true);
  setTimeout(() => {
    document.querySelectorAll(".app-page").forEach((p) => {
      p.classList.remove("active", "page-enter");
    });
    const target = document.getElementById(pageId);
    target.classList.add("active");
    setTimeout(() => target.classList.add("page-enter"), 20);
    document.querySelectorAll(".nav-link").forEach((n) => {
      n.classList.toggle("active", n.dataset.page === pageId);
    });

    // Chart.js sometimes calculates 0 size if canvas was previously hidden.
    if (pageId === "dashboard") {
      setTimeout(() => {
        renderCharts();
        if (salesChart) salesChart.resize();
        if (stockChart) stockChart.resize();
      }, 60);
    }
    showLoader(false);
    window.scrollTo(0, 0);
  }, 350);
}

function refreshAll() {
  renderProducts();
  renderProductInsights();
  renderWarehouses();
  renderWarehouseSummary();
  renderWarehouseExtras();
  renderInventory();
  renderInventoryInsights();
  renderInventoryForecast();
  renderSales();
  renderSalesInsights();
  renderSalesExtras();
  renderCustomers();
  renderVendors();
  renderDashboard();
  renderReport(document.getElementById("reportType").value || "daily");
  renderReportList();

  // New DOM nodes get created during renders; re-apply scroll reveal hooks.
  initScrollAnimations();
}

function renderCustomers() {
  const body = document.getElementById("customerBody");
  if (!body) return;
  body.innerHTML = "";

  const citySelect = document.getElementById("customerCityFilter");
  if (citySelect) {
    const selected = citySelect.value;
    const cities = [...new Set((appData.customers || []).map((c) => c.city).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b)
    );
    citySelect.innerHTML = `<option value="">All cities</option>`;
    cities.forEach((city) => {
      const opt = document.createElement("option");
      opt.value = city;
      opt.textContent = city;
      citySelect.appendChild(opt);
    });
    const stillExists = cities.includes(selected);
    citySelect.value = stillExists ? selected : "";
  }

  const rows = getFilteredCustomersSorted();
  if (!rows.length) {
    const tr = document.createElement("tr");
    const colSpan = 8;
    tr.innerHTML = `<td colspan="${colSpan}" class="text-center text-muted">No customers found.</td>`;
    body.appendChild(tr);
    return;
  }

  rows.forEach((raw) => {
    const c = normalizeCustomer({ ...raw });
    const tr = document.createElement("tr");

    const businessLine = c.business
      ? `<div class="small text-muted">${escapeHtml(c.business)}</div>`
      : `<div class="small text-muted">-</div>`;

    const notesLine = c.notes
      ? `<div class="small text-muted text-truncate" style="max-width: 360px" title="${escapeHtml(c.notes)}">${escapeHtml(
          c.notes
        )}</div>`
      : "";

    tr.innerHTML = `
      <td>
        <div class="fw-semibold">${escapeHtml(c.name)}</div>
        ${businessLine}
        ${notesLine}
      </td>
      <td class="text-nowrap">${escapeHtml(c.phone)}</td>
      <td>${escapeHtml(c.city)}</td>
      <td><span class="badge text-bg-info">${escapeHtml(c.segment)}</span></td>
      <td>${escapeHtml(c.paymentTerms)}</td>
      <td class="text-end">${formatCurrency(c.balance)}</td>
      <td class="text-end">${formatCurrency(c.creditLimit)}</td>
      <td>
        <div class="d-flex flex-wrap gap-1 justify-content-end">
          <a class="btn btn-sm btn-outline-success" href="${waMeLinkFromPhone(c.phone)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">
            <i class="fa-brands fa-whatsapp"></i>
          </a>
          <a class="btn btn-sm btn-outline-light" href="${telHref(c.phone)}" aria-label="Call"><i class="fa-solid fa-phone"></i></a>
          <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete-customer" data-id="${c.id}">
            Delete
          </button>
        </div>
      </td>`;

    const del = tr.querySelector('[data-action="delete-customer"]');
    if (del) del.addEventListener("click", () => deleteCustomer(c.id));

    body.appendChild(tr);
  });
}

function escapeHtml(value) {
  return (value ?? "")
    .toString()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderVendors() {
  const body = document.getElementById("vendorBody");
  if (!body) return;
  body.innerHTML = "";

  const citySelect = document.getElementById("vendorCityFilter");
  if (citySelect) {
    const selected = citySelect.value;
    const cities = [...new Set((appData.vendors || []).map((v) => v.city).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b)
    );
    citySelect.innerHTML = `<option value="">All cities</option>`;
    cities.forEach((city) => {
      const opt = document.createElement("option");
      opt.value = city;
      opt.textContent = city;
      citySelect.appendChild(opt);
    });
    const stillExists = cities.includes(selected);
    citySelect.value = stillExists ? selected : "";
  }

  const rows = getFilteredVendorsSorted();
  if (!rows.length) {
    const tr = document.createElement("tr");
    const colSpan = 12;
    tr.innerHTML = `<td colspan="${colSpan}" class="text-center text-muted">No vendors found.</td>`;
    body.appendChild(tr);
    return;
  }

  rows.forEach((raw) => {
    const v = normalizeVendor({ ...raw });
    const tr = document.createElement("tr");

    const businessLine = v.business
      ? `<div class="small text-muted">${escapeHtml(v.business)}</div>`
      : `<div class="small text-muted">-</div>`;

    const notesLine = v.notes
      ? `<div class="small text-muted text-truncate" style="max-width: 360px" title="${escapeHtml(v.notes)}">${escapeHtml(
          v.notes
        )}</div>`
      : "";

    const materialLine = escapeHtml(v.materialRaw || v.materialCategory || v.material || "-");

    const status = v.status || "Active";
    const statusClass =
      status === "Active" ? "text-bg-success" : status === "Hold" ? "text-bg-warning text-dark" : "text-bg-danger";

    tr.innerHTML = `
      <td>
        <div class="fw-semibold">${escapeHtml(v.name)}</div>
        ${businessLine}
        ${notesLine}
      </td>
      <td class="text-nowrap">${escapeHtml(v.phone)}</td>
      <td>${escapeHtml(v.city || "-")}</td>
      <td><div class="small">${materialLine}</div></td>
      <td><span class="badge text-bg-secondary">${escapeHtml(v.materialCategory || v.material || "-")}</span></td>
      <td>${escapeHtml(v.paymentTerms || "Cash")}</td>
      <td class="text-end">${formatCurrency(v.payable)}</td>
      <td class="text-end">${formatCurrency(v.creditLimit)}</td>
      <td class="text-end">${escapeHtml(String(Math.round(Number(v.leadTimeDays || 0))))}</td>
      <td class="text-end">${escapeHtml(String(Math.round(Number(v.minOrderBags || 0))))}</td>
      <td><span class="badge ${statusClass}">${escapeHtml(status)}</span></td>
      <td>
        <div class="d-flex flex-wrap gap-1 justify-content-end">
          <a class="btn btn-sm btn-outline-success" href="${waMeLinkFromPhone(v.phone)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">
            <i class="fa-brands fa-whatsapp"></i>
          </a>
          <a class="btn btn-sm btn-outline-light" href="${telHref(v.phone)}" aria-label="Call"><i class="fa-solid fa-phone"></i></a>
          <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete-vendor" data-id="${v.id}">
            Delete
          </button>
        </div>
      </td>`;

    const del = tr.querySelector('[data-action="delete-vendor"]');
    if (del) del.addEventListener("click", () => deleteVendor(v.id));

    body.appendChild(tr);
  });
}

function fillSalesProductOptions() {
  const select = document.getElementById("saleProduct");
  select.innerHTML = appData.products
    .map((p) => `<option value="${p.id}" data-price="${p.price}">${p.name} (${p.quantity})</option>`)
    .join("");
  select.addEventListener("change", applySelectedProductPrice);
  applySelectedProductPrice();
}

function applySelectedProductPrice() {
  const select = document.getElementById("saleProduct");
  const opt = select.selectedOptions[0];
  if (opt) document.getElementById("salePrice").value = opt.dataset.price;
}

function animateCounter(id, target, formatter = (val) => Number(val).toLocaleString()) {
  const el = document.getElementById(id);
  const numericText = (el.textContent || "").replace(/[^\d.-]/g, "");
  const start = Number(numericText) || 0;
  const steps = 24;
  const increment = (target - start) / steps;
  let current = start;
  let i = 0;
  const timer = setInterval(() => {
    i++;
    current += increment;
    el.textContent = i >= steps ? formatter(target) : formatter(Math.round(current));
    if (i >= steps) clearInterval(timer);
  }, 25);
}

function initScrollAnimations() {
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const items = [
    ...document.querySelectorAll(".glass-card"),
    ...document.querySelectorAll(".metric-card"),
    ...document.querySelectorAll(".mini-stat"),
    ...document.querySelectorAll(".feed-item"),
    ...document.querySelectorAll(".table tbody tr")
  ];

  // Add base class once; reveal-in will be applied via observer.
  items.forEach((el, idx) => {
    el.classList.add("reveal");
    const mod = idx % 4;
    if (mod === 1) el.classList.add("reveal-delay-1");
    if (mod === 2) el.classList.add("reveal-delay-2");
    if (mod === 3) el.classList.add("reveal-delay-3");
  });

  if (reduceMotion) {
    items.forEach((el) => el.classList.add("reveal-in"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add("reveal-in");
      });
    },
    { threshold: 0.12, rootMargin: "80px 0px -10% 0px" }
  );

  items.forEach((el) => observer.observe(el));
}

function showToast(message) {
  els.toastMessage.textContent = message;
  bootstrap.Toast.getOrCreateInstance(els.toast).show();
}

function showLoader(show) {
  els.globalLoader.classList.toggle("d-none", !show);
}

function persist() {
  localStorage.setItem(storeKey, JSON.stringify(appData));
}

function formatCurrency(value) {
  return pkrFormatter.format(Number(value) || 0);
}

function resolveCogs(entry) {
  if (typeof entry.cogs === "number") return entry.cogs;
  const product = appData.products.find((p) => p.id === entry.productId);
  const unitCost = product?.costPrice || entry.unitPrice * 0.72;
  const sign = entry.mode === "return" ? -1 : 1;
  return entry.qty * unitCost * sign;
}

function resolveGrossProfit(entry) {
  if (typeof entry.grossProfit === "number") return entry.grossProfit;
  return entry.total - resolveCogs(entry);
}

function autoApplyMarketRatesOnce() {
  // One-time apply so user doesn't lose customized data every refresh.
  // You can clear browser storage to reapply.
  if (localStorage.getItem("riceManualRatesSet")) return;
  const flag = localStorage.getItem("riceMarketRatesAppliedOnce");
  if (flag) return;
  applyMarketRatesAndReseedDemo();
  localStorage.setItem("riceMarketRatesAppliedOnce", "1");
}

function applyMarketRatesAndReseedDemo() {
  // Indicative "real-world" rates sourced from publicly listed export/market tables.
  // Unit used here: 1 bag = 50kg (because export prices are per MT).
  const FX = 280; // Assumed USD->PKR for conversion. Adjust if you use a different rate.
  const bagsPerMT = 20; // 1000kg / 50kg
  const sellUsdPerMT = {
    Basmati: 1180,
    IRRI: 390,
    Sella: 1110
  };
  const costFactor = 0.78; // Demo procurement-to-selling relationship
  const baseQtyByType = { Basmati: 260, IRRI: 120, Sella: 45 };

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const typeToProduct = {};
  (appData.products || []).forEach((p) => {
    if (p.type === "Basmati" || p.type === "IRRI" || p.type === "Sella") typeToProduct[p.type] = p;
  });

  Object.entries(sellUsdPerMT).forEach(([type, usdPerMT]) => {
    const product = typeToProduct[type];
    if (!product) return;
    const sellPrice = Math.round((usdPerMT * FX) / bagsPerMT);
    const costPrice = Math.round(sellPrice * costFactor);
    product.price = sellPrice;
    product.costPrice = costPrice;
    product.quantity = baseQtyByType[type] || product.quantity;
  });

  const productsById = {};
  (appData.products || []).forEach((p) => (productsById[p.id] = p));

  // Rebuild demo sales using the new market-based prices.
  appData.sales = [];
  const salesPlan = [
    { type: "Basmati", entries: [
      { mode: "sale", qty: 22, dayAgo: 0, factor: 1.02 },
      { mode: "return", qty: 2, dayAgo: 0, factor: 1.02 },
      { mode: "sale", qty: 18, dayAgo: 2, factor: 1.01 },
      { mode: "sale", qty: 26, dayAgo: 5, factor: 1.03 }
    ]},
    { type: "IRRI", entries: [
      { mode: "sale", qty: 34, dayAgo: 1, factor: 1.01 },
      { mode: "return", qty: 3, dayAgo: 1, factor: 1.01 },
      { mode: "sale", qty: 28, dayAgo: 6, factor: 0.99 },
      { mode: "sale", qty: 24, dayAgo: 9, factor: 1.00 }
    ]},
    { type: "Sella", entries: [
      { mode: "sale", qty: 20, dayAgo: 0, factor: 1.01 },
      { mode: "return", qty: 1, dayAgo: 3, factor: 1.00 },
      { mode: "sale", qty: 16, dayAgo: 4, factor: 1.02 },
      { mode: "sale", qty: 22, dayAgo: 8, factor: 1.00 }
    ]}
  ];

  salesPlan.forEach((plan) => {
    const product = typeToProduct[plan.type];
    if (!product) return;
    plan.entries.forEach((e) => {
      const sign = e.mode === "return" ? -1 : 1;
      const unitPrice = Math.round(product.price * e.factor);
      const unitCost = product.costPrice;
      const signedQty = sign * e.qty;

      // Update inventory quantity for the demo.
      product.quantity = Math.max(0, product.quantity + signedQty);

      const total = e.qty * unitPrice * (e.mode === "return" ? -1 : 1);
      const cogs = e.qty * unitCost * (e.mode === "return" ? -1 : 1);
      const grossProfit = total - cogs;

      appData.sales.push({
        id: crypto.randomUUID(),
        date: new Date(now - e.dayAgo * dayMs).toISOString(),
        productId: product.id,
        productName: product.name,
        mode: e.mode,
        qty: e.qty,
        unitPrice,
        total,
        cogs,
        grossProfit,
        rateFactor: e.factor
      });
    });
  });

  persist();
}

function loadData() {
  const raw = localStorage.getItem(storeKey);
  return raw
    ? JSON.parse(raw)
    : { products: [], warehouses: [], sales: [], reports: [], customers: [], vendors: [], stockAdjustments: [] };
}

function seedIfEmpty() {
  if (!appData.products.length) {
    appData.products = [
      { id: crypto.randomUUID(), name: "Super Basmati", type: "Basmati", price: 7800, costPrice: 5900, quantity: 260 },
      { id: crypto.randomUUID(), name: "IRRI-6", type: "IRRI", price: 4300, costPrice: 3250, quantity: 120 },
      { id: crypto.randomUUID(), name: "Sella Gold", type: "Sella", price: 6900, costPrice: 5200, quantity: 45 }
    ];
  }
  const defaultWarehouses = [
    { location: "Lahore Central", capacity: 900 },
    { location: "Karachi Port", capacity: 1200 },
    { location: "Islamabad Hub", capacity: 680 },
    { location: "Faisalabad Depot", capacity: 740 },
    { location: "Multan Storage", capacity: 610 },
    { location: "Peshawar Transit", capacity: 520 },
    { location: "Quetta Distribution", capacity: 560 },
    { location: "Rawalpindi Market", capacity: 620 },
    { location: "Hyderabad Sindh Point", capacity: 540 },
    { location: "Sialkot Trade Zone", capacity: 500 },
    { location: "Gujranwala Bulk Yard", capacity: 590 },
    { location: "Sargodha Supply Center", capacity: 470 },
    { location: "Bahawalpur Storage", capacity: 460 },
    { location: "Sukkur Inland Hub", capacity: 510 },
    { location: "Larkana City Depot", capacity: 420 },
    { location: "Abbottabad Route Point", capacity: 390 },
    { location: "Mardan Stock Point", capacity: 410 },
    { location: "DG Khan Transit", capacity: 440 },
    { location: "Rahim Yar Khan Hub", capacity: 450 },
    { location: "Gwadar Port Link", capacity: 530 }
  ];
  if (!appData.warehouses.length) {
    appData.warehouses = defaultWarehouses.map((w) => ({
      id: crypto.randomUUID(),
      location: w.location,
      capacity: w.capacity
    }));
  } else {
    const existingLocations = new Set(appData.warehouses.map((w) => w.location));
    defaultWarehouses.forEach((w) => {
      if (!existingLocations.has(w.location)) {
        appData.warehouses.push({
          id: crypto.randomUUID(),
          location: w.location,
          capacity: w.capacity
        });
      }
    });
  }
  if (!appData.sales.length && appData.products.length) {
    const [basmati, irri, sella] = appData.products;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const fakeEntries = [
      { product: basmati, mode: "sale", qty: 20, unitPrice: 7900, daysAgo: 0 },
      { product: basmati, mode: "return", qty: 2, unitPrice: 7900, daysAgo: 0 },
      { product: basmati, mode: "sale", qty: 18, unitPrice: 8000, daysAgo: 2 },
      { product: irri, mode: "sale", qty: 26, unitPrice: 4400, daysAgo: 1 },
      { product: irri, mode: "return", qty: 3, unitPrice: 4400, daysAgo: 1 },
      { product: irri, mode: "sale", qty: 15, unitPrice: 4450, daysAgo: 6 },
      { product: sella, mode: "sale", qty: 14, unitPrice: 7000, daysAgo: 0 },
      { product: sella, mode: "return", qty: 1, unitPrice: 7000, daysAgo: 3 },
      { product: sella, mode: "sale", qty: 12, unitPrice: 7100, daysAgo: 8 },
      { product: basmati, mode: "sale", qty: 10, unitPrice: 8050, daysAgo: 14 },
      { product: irri, mode: "sale", qty: 9, unitPrice: 4500, daysAgo: 19 },
      { product: sella, mode: "sale", qty: 11, unitPrice: 7150, daysAgo: 25 }
    ];

    fakeEntries.forEach((entry) => {
      const signedQty = entry.mode === "return" ? entry.qty : -entry.qty;
      entry.product.quantity = Math.max(20, entry.product.quantity + signedQty);
      appData.sales.push({
        id: crypto.randomUUID(),
        date: new Date(now - entry.daysAgo * dayMs).toISOString(),
        productId: entry.product.id,
        productName: entry.product.name,
        mode: entry.mode,
        qty: entry.qty,
        unitPrice: entry.unitPrice,
        total: entry.qty * entry.unitPrice * (entry.mode === "return" ? -1 : 1),
        cogs: entry.qty * (entry.product.costPrice || entry.product.price * 0.75) * (entry.mode === "return" ? -1 : 1),
        grossProfit:
          entry.qty * entry.unitPrice * (entry.mode === "return" ? -1 : 1) -
          entry.qty * (entry.product.costPrice || entry.product.price * 0.75) * (entry.mode === "return" ? -1 : 1)
      });
    });
  }
  if (!appData.reports?.length) {
    appData.reports = [
      { id: crypto.randomUUID(), name: "Daily Operations Summary", range: "daily", owner: "Operations", createdAt: new Date(Date.now() - 86400000).toISOString() },
      { id: crypto.randomUUID(), name: "Weekly Revenue Pulse", range: "weekly", owner: "Finance Team", createdAt: new Date(Date.now() - 3 * 86400000).toISOString() },
      { id: crypto.randomUUID(), name: "Monthly Stock Intelligence", range: "monthly", owner: "Inventory Manager", createdAt: new Date(Date.now() - 8 * 86400000).toISOString() }
    ];
  }
  if (!appData.customers?.length) {
    appData.customers = [];
  }
  const defaultCustomers = [
    { name: "Al-Rehman Traders", phone: "03001234567", city: "Lahore", balance: 85000 },
    { name: "Punjab Foods", phone: "03017654321", city: "Multan", balance: 47000 },
    { name: "Karachi Grain House", phone: "03025551234", city: "Karachi", balance: 132000 },
    { name: "Islamabad Rice Mart", phone: "03036667890", city: "Islamabad", balance: 64000 },
    { name: "Faisalabad Agro Link", phone: "03047774567", city: "Faisalabad", balance: 72000 },
    { name: "Rawalpindi Foodline", phone: "03058885678", city: "Rawalpindi", balance: 59000 },
    { name: "Sialkot Basmati Point", phone: "03069996789", city: "Sialkot", balance: 78000 },
    { name: "Gujranwala Rice Circle", phone: "03071117890", city: "Gujranwala", balance: 68000 },
    { name: "Hyderabad Supply Co", phone: "03082228901", city: "Hyderabad", balance: 91000 },
    { name: "Peshawar Grain Movers", phone: "03093339012", city: "Peshawar", balance: 53000 },
    { name: "Quetta Dry Foods", phone: "03104440123", city: "Quetta", balance: 61000 },
    { name: "Sukkur Rice Depot", phone: "03115551234", city: "Sukkur", balance: 57000 },
    { name: "Bahawalpur Wholesale Hub", phone: "03126662345", city: "Bahawalpur", balance: 49500 },
    { name: "Abbottabad Foods", phone: "03137773456", city: "Abbottabad", balance: 44200 },
    { name: "Rahim Yar Khan Buyers", phone: "03148884567", city: "Rahim Yar Khan", balance: 52200 },
    { name: "Mardan Rice Buyers", phone: "03159995678", city: "Mardan", balance: 39800 }
  ];
  const existingCustomers = new Set((appData.customers || []).map((c) => `${c.name}|${c.phone}`));
  defaultCustomers.forEach((c, idx) => {
    const key = `${c.name}|${c.phone}`;
    if (!existingCustomers.has(key)) {
      const balance = c.balance;
      const segment = balance >= 110000 ? "Exporter" : balance >= 75000 ? "Wholesale" : "Retail";
      const paymentTerms = balance >= 100000 ? "Credit 15" : balance >= 65000 ? "Credit 7" : "Cash";
      const creditLimit = Math.max(250000, Math.round(balance * 2.2));
      const business =
        segment === "Exporter"
          ? `${c.name} Exports`
          : segment === "Wholesale"
            ? `${c.name} Wholesale`
            : `${c.name} Trading`;
      const notes =
        balance >= 100000
          ? "Key account: prioritize dispatch + payment follow-ups."
          : balance <= 45000
            ? "Low outstanding: good payer profile."
            : "Standard wholesale buyer.";

      appData.customers.push(
        normalizeCustomer({
          id: crypto.randomUUID(),
          name: c.name,
          business,
          phone: c.phone,
          city: c.city,
          segment,
          paymentTerms,
          creditLimit,
          balance,
          notes,
          createdAt: new Date(Date.now() - idx * 86400000).toISOString(),
          lastPurchaseAt: new Date(Date.now() - (idx + 3) * 86400000).toISOString()
        })
      );
    }
  });
  if (!appData.vendors?.length) {
    appData.vendors = [];
  }
  const defaultVendors = [
    {
      name: "Sindh Rice Mills",
      business: "Sindh Rice Mills (Pvt.) Ltd.",
      phone: "03112223344",
      city: "Karachi",
      ntn: "7123456-7",
      materialRaw: "IRRI-6 bulk, mill-polished",
      payable: 126000,
      paymentTerms: "Credit 15",
      creditLimit: 1200000,
      leadTimeDays: 4,
      minOrderBags: 60,
      status: "Active",
      notes: "Gate QC: moisture target 12–13%; keep lot IDs on BOL."
    },
    {
      name: "Basmati Export Hub",
      business: "Basmati Export Hub",
      phone: "03223334455",
      city: "Lahore",
      ntn: "8234567-8",
      materialRaw: "1121 extra long grain (steam)",
      payable: 192000,
      paymentTerms: "Credit 30",
      creditLimit: 2500000,
      leadTimeDays: 6,
      minOrderBags: 40,
      status: "Active",
      notes: "Premium lane: prioritize airtight packing for export-bound lots."
    },
    {
      name: "Punjab Grain Suppliers",
      business: "Punjab Grain Suppliers",
      phone: "03330001122",
      city: "Gujranwala",
      materialRaw: "Double polish sella (commercial)",
      payable: 98000,
      paymentTerms: "Credit 7",
      creditLimit: 900000,
      leadTimeDays: 3,
      minOrderBags: 80,
      status: "Active",
      notes: "Good for high-velocity replenishment; confirm polish grade each season."
    },
    {
      name: "Lahore Agro Procurement",
      business: "Lahore Agro Procurement",
      phone: "03331112233",
      city: "Lahore",
      materialRaw: "Super Kernel basmati (aged)",
      payable: 117000,
      paymentTerms: "Credit 15",
      creditLimit: 1600000,
      leadTimeDays: 5,
      minOrderBags: 35,
      status: "Hold",
      notes: "On hold: reconcile last 2 invoices before increasing credit exposure."
    },
    {
      name: "Karachi Port Rice Source",
      business: "Karachi Port Rice Source",
      phone: "03332223344",
      city: "Karachi",
      materialRaw: "Export-grade long grain (container packing)",
      payable: 166000,
      paymentTerms: "Credit 30",
      creditLimit: 3200000,
      leadTimeDays: 7,
      minOrderBags: 50,
      status: "Active",
      notes: "Port timing sensitive: align dispatch with stuffing windows."
    },
    {
      name: "Multan Crop Traders",
      business: "Multan Crop Traders",
      phone: "03333334455",
      city: "Multan",
      materialRaw: "IRRI-6 fresh crop",
      payable: 84000,
      paymentTerms: "Cash",
      creditLimit: 650000,
      leadTimeDays: 2,
      minOrderBags: 100,
      status: "Active",
      notes: "Harvest window volatility: confirm broken % before final price lock."
    },
    {
      name: "Faisalabad Milling Co",
      business: "Faisalabad Milling Co.",
      phone: "03334445566",
      city: "Faisalabad",
      materialRaw: "Broken rice (grade B)",
      payable: 76000,
      paymentTerms: "Cash",
      creditLimit: 450000,
      leadTimeDays: 2,
      minOrderBags: 120,
      status: "Active",
      notes: "Best for industrial/bulk buyers; not for premium retail display."
    },
    {
      name: "Rawalpindi Grain Link",
      business: "Rawalpindi Grain Link",
      phone: "03335556677",
      city: "Rawalpindi",
      materialRaw: "Basmati 386 (regular cut)",
      payable: 103000,
      paymentTerms: "Credit 7",
      creditLimit: 1100000,
      leadTimeDays: 4,
      minOrderBags: 45,
      status: "Active",
      notes: "Northern logistics: confirm unloading slot at warehouse gate."
    },
    {
      name: "Hyderabad Rice Feeders",
      business: "Hyderabad Rice Feeders",
      phone: "03336667788",
      city: "Hyderabad",
      materialRaw: "1121 steam (sorted)",
      payable: 121000,
      paymentTerms: "Credit 15",
      creditLimit: 1400000,
      leadTimeDays: 5,
      minOrderBags: 40,
      status: "Active",
      notes: "Strong on consistent length grading; keep sample seal photos on file."
    },
    {
      name: "Sukkur Inland Traders",
      business: "Sukkur Inland Traders",
      phone: "03337778899",
      city: "Sukkur",
      materialRaw: "IRRI sella mix (price-sensitive)",
      payable: 93000,
      paymentTerms: "Credit 7",
      creditLimit: 850000,
      leadTimeDays: 3,
      minOrderBags: 90,
      status: "Active",
      notes: "Inland freight adds lead time in monsoon season—buffer 1 day."
    },
    {
      name: "Quetta Dry Cargo Foods",
      business: "Quetta Dry Cargo Foods",
      phone: "03338889900",
      city: "Quetta",
      materialRaw: "Long grain white rice (commercial)",
      payable: 88000,
      paymentTerms: "Cash",
      creditLimit: 700000,
      leadTimeDays: 6,
      minOrderBags: 70,
      status: "Active",
      notes: "Route constraints: confirm axle-load compliance for long-haul trucks."
    },
    {
      name: "Peshawar Food Supply",
      business: "Peshawar Food Supply",
      phone: "03339990011",
      city: "Peshawar",
      materialRaw: "Brown rice (whole grain)",
      payable: 69000,
      paymentTerms: "Cash",
      creditLimit: 520000,
      leadTimeDays: 4,
      minOrderBags: 55,
      status: "Active",
      notes: "Niche demand; verify shelf-life expectations with buyers."
    },
    {
      name: "Gujranwala Export Mills",
      business: "Gujranwala Export Mills",
      phone: "03440001122",
      city: "Gujranwala",
      materialRaw: "PK-386 basmati (mill head rice available)",
      payable: 109000,
      paymentTerms: "Credit 15",
      creditLimit: 1500000,
      leadTimeDays: 4,
      minOrderBags: 50,
      status: "Active",
      notes: "Can supply head rice by request; note it separately on PO."
    },
    {
      name: "Sialkot Rice Network",
      business: "Sialkot Rice Network",
      phone: "03441112233",
      city: "Sialkot",
      materialRaw: "White rice (standard polish)",
      payable: 74000,
      paymentTerms: "Credit 7",
      creditLimit: 780000,
      leadTimeDays: 3,
      minOrderBags: 75,
      status: "Active",
      notes: "Good for mixed retail packs; confirm bag branding lead time."
    },
    {
      name: "Bahawalpur Farm Link",
      business: "Bahawalpur Farm Link",
      phone: "03442223344",
      city: "Bahawalpur",
      materialRaw: "Paddy procurement (raw)",
      payable: 97000,
      paymentTerms: "Cash",
      creditLimit: 950000,
      leadTimeDays: 2,
      minOrderBags: 200,
      status: "Blacklist",
      notes: "Blacklist: repeated grading disputes—do not purchase without HQ approval."
    }
  ];
  const existingVendors = new Set((appData.vendors || []).map((v) => `${v.name}|${v.phone}`));
  defaultVendors.forEach((v) => {
    const key = `${v.name}|${v.phone}`;
    if (!existingVendors.has(key)) {
      const materialCategory = mapVendorMaterialToCategory(v.materialRaw);
      appData.vendors.push(
        normalizeVendor({
          id: crypto.randomUUID(),
          ...v,
          materialCategory,
          material: materialCategory,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        })
      );
    }
  });
  persist();
}

function ensureDemoData() {
  if (appData.products.length < 3 || appData.sales.length >= 8) return;
  const now = Date.now();
  const topUp = appData.products.flatMap((product, idx) => ([
    {
      product,
      mode: "sale",
      qty: 6 + idx * 2,
      unitPrice: product.price + 100,
      daysAgo: idx + 1
    },
    {
      product,
      mode: "return",
      qty: 1,
      unitPrice: product.price + 100,
      daysAgo: idx + 2
    }
  ]));

  topUp.forEach((entry) => {
    const dayMs = 24 * 60 * 60 * 1000;
    entry.product.quantity = Math.max(15, entry.product.quantity + (entry.mode === "return" ? entry.qty : -entry.qty));
    appData.sales.push({
      id: crypto.randomUUID(),
      date: new Date(now - entry.daysAgo * dayMs).toISOString(),
      productId: entry.product.id,
      productName: entry.product.name,
      mode: entry.mode,
      qty: entry.qty,
      unitPrice: entry.unitPrice,
      total: entry.qty * entry.unitPrice * (entry.mode === "return" ? -1 : 1),
      cogs: entry.qty * (entry.product.costPrice || entry.product.price * 0.75) * (entry.mode === "return" ? -1 : 1),
      grossProfit:
        entry.qty * entry.unitPrice * (entry.mode === "return" ? -1 : 1) -
        entry.qty * (entry.product.costPrice || entry.product.price * 0.75) * (entry.mode === "return" ? -1 : 1)
    });
  });

  persist();
}

function deleteReport(id) {
  appData.reports = appData.reports.filter((r) => r.id !== id);
  persist();
  renderReportList();
  showToast("Report deleted.");
}

function editReport(id) {
  const r = appData.reports.find((x) => x.id === id);
  if (!r) return;
  document.getElementById("reportId").value = r.id;
  document.getElementById("reportName").value = r.name;
  document.getElementById("reportRange").value = r.range;
  document.getElementById("reportOwner").value = r.owner;
  document.getElementById("reportSubmitBtn").textContent = "Update";
}

function printInvoice(saleId) {
  const item = appData.sales.find((s) => s.id === saleId);
  if (!item) return;
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF();
  pdf.setFontSize(16);
  pdf.text("Rice Wholesale Pro - Invoice", 14, 18);
  pdf.setFontSize(11);
  pdf.text(`Invoice ID: ${item.id.slice(0, 8).toUpperCase()}`, 14, 30);
  pdf.text(`Date: ${new Date(item.date).toLocaleString()}`, 14, 38);
  pdf.text(`Product: ${item.productName}`, 14, 46);
  pdf.text(`Type: ${item.mode.toUpperCase()}`, 14, 54);
  pdf.text(`Quantity: ${item.qty}`, 14, 62);
  pdf.text(`Unit Price: ${formatCurrency(item.unitPrice)}`, 14, 70);
  pdf.text(`Total: ${formatCurrency(item.total)}`, 14, 78);
  pdf.save(`invoice-${item.id.slice(0, 8)}.pdf`);
}

function deleteCustomer(id) {
  appData.customers = appData.customers.filter((c) => c.id !== id);
  persist();
  renderCustomers();
}

function deleteVendor(id) {
  appData.vendors = appData.vendors.filter((v) => v.id !== id);
  persist();
  renderVendors();
  showToast("Vendor removed.");
}

function editProduct(id) {
  const p = appData.products.find((x) => x.id === id);
  if (!p) return;
  document.getElementById("productId").value = p.id;
  document.getElementById("productName").value = p.name;
  document.getElementById("productType").value = p.type;
  document.getElementById("productPrice").value = p.price;
  document.getElementById("productCost").value = p.costPrice || Math.round(p.price * 0.75);
  document.getElementById("productQty").value = p.quantity;
}

function deleteProduct(id) {
  appData.products = appData.products.filter((p) => p.id !== id);
  appData.sales = appData.sales.filter((s) => s.productId !== id);
  appData.stockAdjustments = (appData.stockAdjustments || []).filter((a) => a.productId !== id);
  persist();
  refreshAll();
  showToast("Product deleted.");
}

window.editProduct = editProduct;
window.deleteProduct = deleteProduct;
window.deleteReport = deleteReport;
window.editReport = editReport;
window.printInvoice = printInvoice;
window.deleteCustomer = deleteCustomer;
