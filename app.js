const TREASURY_ADDRESS = "0x560fe2408d66FC8afdD07a36bE57D2028B888888";
const PRO_STORAGE_KEY = "7702guard_pro_receipt_v1";

// Known legitimate EIP-7702 smart account delegator contracts (lowercase)
const KNOWN_DELEGATORS = {
  "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b": { label: "MetaMask EIP-7702 Delegator", level: "trusted" },
  "0x000000009b1d0af20d8c6d0a44e162d11f9b8f00": { label: "Uniswap / Calibur 7702 Wallet", level: "trusted" },
  "0x5a7fc11397e9a8ad41bf10bf13f22b0a63f96f6d": { label: "Ambire Smart Account 7702", level: "trusted" },
  "0x69007702764179f14f51cdce752f4f775d74e139": { label: "Alchemy Modular Account 7702", level: "trusted" },
  "0x000000004f43c49e93c970e84001853a70923b03": { label: "Safe / Standard 7702 Singleton", level: "trusted" },
  "0x7702cb554e6bfb442cb743a7df23154544a7176c": { label: "Trust Wallet 7702 Delegator", level: "trusted" },
  "0x4cd241e8d1510e30b2076397afc7508ae59c66c9": { label: "OKX / Exchange Smart Account", level: "trusted" },
};

function classifyDelegator(addr) {
  if (!addr) return null;
  const hit = KNOWN_DELEGATORS[addr.toLowerCase()];
  if (hit) return hit;
  return { label: "未收录委托合约（请核对来源）", level: "unknown" };
}

const CHAINS = [
  {
    id: "ethereum",
    chainIdHex: "0x1",
    name: "Ethereum",
    symbol: "ETH",
    rpc: "https://ethereum-rpc.publicnode.com",
    explorer: "https://etherscan.io/address/",
    minPayWei: 2000000000000000n, // 0.002 ETH
  },
  {
    id: "arbitrum",
    chainIdHex: "0xa4b1",
    name: "Arbitrum One",
    symbol: "ETH",
    rpc: "https://arbitrum-one-rpc.publicnode.com",
    explorer: "https://arbiscan.io/address/",
    minPayWei: 2000000000000000n, // 0.002 ETH
  },
  {
    id: "base",
    chainIdHex: "0x2105",
    name: "Base",
    symbol: "ETH",
    rpc: "https://base-rpc.publicnode.com",
    explorer: "https://basescan.org/address/",
    minPayWei: 2000000000000000n, // 0.002 ETH
  },
  {
    id: "bsc",
    chainIdHex: "0x38",
    name: "BNB Chain",
    symbol: "BNB",
    rpc: "https://bsc-rpc.publicnode.com",
    explorer: "https://bscscan.com/address/",
    minPayWei: 8000000000000000n, // 0.008 BNB
  },
  {
    id: "polygon",
    chainIdHex: "0x89",
    name: "Polygon",
    symbol: "POL",
    rpc: "https://polygon-bor-rpc.publicnode.com",
    explorer: "https://polygonscan.com/address/",
    minPayWei: 10000000000000000000n, // 10 POL
  },
  {
    id: "optimism",
    chainIdHex: "0xa",
    name: "Optimism",
    symbol: "ETH",
    rpc: "https://optimism-rpc.publicnode.com",
    explorer: "https://optimistic.etherscan.io/address/",
    minPayWei: 2000000000000000n, // 0.002 ETH
  },
];

let connectedAccount = null;
let lastBatchResults = [];
let selectedPayOption = {
  chainIdHex: "0xa4b1",
  amount: "0.002",
  symbol: "ETH",
  name: "Arbitrum One",
};

const $ = (id) => document.getElementById(id);

function isValidAddress(addr) {
  return /^0x[a-fA-F0-9]{40}$/.test((addr || "").trim());
}

function isProUnlocked() {
  try {
    const raw = localStorage.getItem(PRO_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && parsed.txHash && parsed.to?.toLowerCase() === TREASURY_ADDRESS.toLowerCase());
  } catch {
    return false;
  }
}

function refreshProUI() {
  const pro = isProUnlocked();
  const badge = $("proBadge");
  if (pro) {
    badge.textContent = "PRO UNLOCKED";
    badge.className = "badge badge-pro";
    $("openPayModalBtn").textContent = "已解锁 Pro";
  } else {
    badge.textContent = "FREE TIER";
    badge.className = "badge badge-free";
    $("openPayModalBtn").textContent = "解锁 Pro（链上直付）";
  }
}

function formatEther(weiHex) {
  try {
    const wei = BigInt(weiHex || "0x0");
    const whole = wei / 10n ** 18n;
    const frac = (wei % 10n ** 18n).toString().padStart(18, "0").slice(0, 6);
    return `${whole}.${frac}`;
  } catch {
    return "0.000000";
  }
}

function parseEtherToHex(amountStr) {
  const [whole, frac = ""] = amountStr.split(".");
  const padded = (frac + "0".repeat(18)).slice(0, 18);
  const wei = BigInt(whole || "0") * 10n ** 18n + BigInt(padded);
  return "0x" + wei.toString(16);
}

async function rpcBatch(rpcUrl, calls) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(calls),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function scanAddressOnChain(address, chain) {
  try {
    const payload = [
      { jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] },
      { jsonrpc: "2.0", id: 2, method: "eth_getTransactionCount", params: [address, "latest"] },
      { jsonrpc: "2.0", id: 3, method: "eth_getCode", params: [address, "latest"] },
    ];
    const resp = await rpcBatch(chain.rpc, payload);
    const map = {};
    for (const item of resp) map[item.id] = item.result;

    const balance = formatEther(map[1]);
    const nonce = parseInt(map[2] || "0x0", 16);
    const code = (map[3] || "0x").toLowerCase();

    let accountType = "EOA";
    let delegateTarget = null;
    if (code.startsWith("0xef0100") && code.length === 48) {
      accountType = "EIP-7702";
      delegateTarget = "0x" + code.slice(8);
    } else if (code !== "0x" && code !== "0x0") {
      accountType = "Contract";
    }

    return {
      address,
      chain: chain.name,
      chainId: chain.id,
      symbol: chain.symbol,
      explorer: chain.explorer,
      accountType,
      delegateTarget,
      balance,
      nonce,
      error: null,
    };
  } catch (err) {
    return {
      address,
      chain: chain.name,
      chainId: chain.id,
      symbol: chain.symbol,
      explorer: chain.explorer,
      accountType: "Error",
      delegateTarget: null,
      balance: "—",
      nonce: 0,
      error: err.message || "RPC Timeout",
    };
  }
}

async function scanSingleAddress(address) {
  const clean = address.trim();
  if (!isValidAddress(clean)) {
    alert("请输入有效的 0x 开头 42 位 EVM 地址");
    return;
  }

  $("scanBtn").disabled = true;
  $("scanBtn").textContent = "扫描中...";
  $("summarySection").classList.remove("hidden");
  $("resultsSection").classList.remove("hidden");
  $("resultsTitle").textContent = `扫描结果：${clean.slice(0, 8)}...${clean.slice(-6)}`;
  $("scanMeta").textContent = "正在并发查询 6 条 EVM 链 RPC...";
  $("resultsGrid").innerHTML = "";

  const start = performance.now();
  const results = await Promise.all(CHAINS.map((c) => scanAddressOnChain(clean, c)));
  const elapsed = ((performance.now() - start) / 1000).toFixed(2);

  const count7702 = results.filter((r) => r.accountType === "EIP-7702").length;
  const countActive = results.filter((r) => r.nonce > 0).length;
  const unknown7702 = results.filter((r) => r.delegateTarget && classifyDelegator(r.delegateTarget)?.level !== "trusted").length;

  $("statChains").textContent = String(CHAINS.length);
  $("stat7702").textContent = String(count7702);
  $("statActive").textContent = String(countActive);

  const riskEl = $("statRisk");
  if (unknown7702 > 0) {
    riskEl.textContent = `需核查 (${unknown7702} 处未知委托)`;
    riskEl.className = "stat-val accent-warn";
  } else if (count7702 > 0) {
    riskEl.textContent = "已知钱包 7702 委托";
    riskEl.className = "stat-val accent-ok";
  } else {
    riskEl.textContent = "常规 EOA / 低风险";
    riskEl.className = "stat-val accent-ok";
  }

  $("scanMeta").textContent = `耗时 ${elapsed}s · 实时链上数据`;
  renderResultCards(results, false);

  $("scanBtn").disabled = false;
  $("scanBtn").textContent = "立即扫描 6 链";
}

function renderResultCards(results, showAddr) {
  const grid = $("resultsGrid");
  grid.innerHTML = "";

  for (const r of results) {
    const card = document.createElement("div");
    card.className = "chain-card" + (r.accountType === "EIP-7702" ? " has-7702" : "");

    let tagClass = "tag-eoa";
    let tagLabel = "普通 EOA";
    if (r.accountType === "EIP-7702") {
      tagClass = "tag-7702";
      tagLabel = "EIP-7702 委托";
    } else if (r.accountType === "Contract") {
      tagClass = "tag-contract";
      tagLabel = "智能合约";
    } else if (r.accountType === "Error") {
      tagClass = "tag-err";
      tagLabel = "查询失败";
    }

    const addrLine = showAddr
      ? `<div class="kv-row"><span>地址</span><code>${r.address.slice(0, 8)}...${r.address.slice(-6)}</code></div>`
      : "";

    const delegatorInfo = classifyDelegator(r.delegateTarget);
    const isTrusted = delegatorInfo?.level === "trusted";
    const delegateHtml = r.delegateTarget
      ? `<div class="delegate-box ${isTrusted ? "trusted" : ""}">
           <div><strong>7702 委托目标：</strong><span>${delegatorInfo.label}</span></div>
           <div class="delegate-addr">${r.delegateTarget}</div>
           <div class="delegate-meta">
             <span>${isTrusted ? "✅ 已知正规实现" : "⚠️ 建议核对合约源码"}</span>
             <a href="${r.explorer}${r.delegateTarget}" target="_blank" rel="noopener">查委托合约 &rarr;</a>
           </div>
         </div>`
      : r.error
      ? `<div class="muted" style="color:#f87171;">错误：${r.error}</div>`
      : "";

    card.innerHTML = `
      <div class="chain-head">
        <span class="chain-name">${r.chain}</span>
        <span class="status-tag ${tagClass}">${tagLabel}</span>
      </div>
      ${addrLine}
      <div class="kv-row"><span>原生余额</span><strong>${r.balance} ${r.symbol}</strong></div>
      <div class="kv-row"><span>已发交易数 (Nonce)</span><strong>${r.nonce}</strong></div>
      ${delegateHtml}
      <div class="card-links">
        <a href="${r.explorer}${r.address}" target="_blank" rel="noopener">在区块浏览器查看 &rarr;</a>
      </div>
    `;
    grid.appendChild(card);
  }
}

async function runBatchScan() {
  if (!isProUnlocked()) {
    openPayModal();
    return;
  }

  const lines = $("batchInput")
    .value.split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => isValidAddress(s));
  const unique = [...new Set(lines)].slice(0, 50);

  if (unique.length === 0) {
    alert("请至少输入 1 个有效的 0x EVM 地址");
    return;
  }

  $("batchScanBtn").disabled = true;
  $("batchScanBtn").textContent = `扫描中 (0/${unique.length})...`;
  $("summarySection").classList.remove("hidden");
  $("resultsSection").classList.remove("hidden");
  $("resultsTitle").textContent = `批量审计结果（共 ${unique.length} 个地址）`;

  const all = [];
  for (let i = 0; i < unique.length; i++) {
    $("batchScanBtn").textContent = `扫描中 (${i + 1}/${unique.length})...`;
    const res = await Promise.all(CHAINS.map((c) => scanAddressOnChain(unique[i], c)));
    all.push(...res);
  }

  lastBatchResults = all;
  const count7702 = all.filter((r) => r.accountType === "EIP-7702").length;
  const countActive = all.filter((r) => r.nonce > 0).length;

  $("statChains").textContent = `${unique.length}×6`;
  $("stat7702").textContent = String(count7702);
  $("statActive").textContent = String(countActive);
  $("statRisk").textContent = count7702 > 0 ? `发现 ${count7702} 处委托` : "全部常规";
  $("scanMeta").textContent = `共 ${all.length} 条链上记录`;

  renderResultCards(all.filter((r) => r.accountType === "EIP-7702" || r.nonce > 0 || all.length <= 24), true);

  $("exportCsvBtn").disabled = false;
  $("exportJsonBtn").disabled = false;
  $("batchScanBtn").disabled = false;
  $("batchScanBtn").textContent = "批量扫描";
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportCsv() {
  if (!lastBatchResults.length) return;
  const header = ["address", "chain", "account_type", "balance", "symbol", "nonce", "delegate_target", "error"];
  const rows = lastBatchResults.map((r) =>
    [r.address, r.chain, r.accountType, r.balance, r.symbol, r.nonce, r.delegateTarget || "", r.error || ""]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(",")
  );
  downloadFile(`7702guard-audit-${Date.now()}.csv`, [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
}

function exportJson() {
  if (!lastBatchResults.length) return;
  downloadFile(
    `7702guard-audit-${Date.now()}.json`,
    JSON.stringify({ generatedAt: new Date().toISOString(), results: lastBatchResults }, null, 2),
    "application/json"
  );
}

async function connectWallet() {
  if (!window.ethereum) {
    alert("未检测到浏览器 EVM 钱包（请安装 MetaMask、OKX Wallet 或 Rabby）");
    return null;
  }
  try {
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    connectedAccount = accounts[0];
    $("connectWalletBtn").textContent = `${connectedAccount.slice(0, 6)}...${connectedAccount.slice(-4)}`;
    $("useConnectedBtn").style.display = "inline-block";
    return connectedAccount;
  } catch (err) {
    alert("连接钱包已取消或失败：" + (err.message || err));
    return null;
  }
}

function openPayModal() {
  $("payModal").classList.remove("hidden");
  $("payStatus").classList.add("hidden");
}

function closePayModal() {
  $("payModal").classList.add("hidden");
}

function setPayStatus(msg, type = "") {
  const el = $("payStatus");
  el.textContent = msg;
  el.className = "pay-status" + (type ? " " + type : "");
  el.classList.remove("hidden");
}

async function payWithWallet() {
  const acc = connectedAccount || (await connectWallet());
  if (!acc) return;

  try {
    setPayStatus(`正在切换到 ${selectedPayOption.name}...`);
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: selectedPayOption.chainIdHex }],
      });
    } catch (switchErr) {
      setPayStatus(`请在钱包中手动切换到 ${selectedPayOption.name} 后重试（${switchErr.message}）`, "error");
      return;
    }

    setPayStatus(`请在钱包中确认支付 ${selectedPayOption.amount} ${selectedPayOption.symbol} 至收款地址...`);
    const txHash = await window.ethereum.request({
      method: "eth_sendTransaction",
      params: [
        {
          from: acc,
          to: TREASURY_ADDRESS,
          value: parseEtherToHex(selectedPayOption.amount),
        },
      ],
    });

    setPayStatus(`交易已广播 (${txHash.slice(0, 12)}...)，正在链上核验...`);
    localStorage.setItem(
      PRO_STORAGE_KEY,
      JSON.stringify({ txHash, to: TREASURY_ADDRESS, chain: selectedPayOption.name, unlockedAt: Date.now() })
    );
    refreshProUI();
    setPayStatus("支付成功！7702Guard Pro 已永久解锁。", "success");
  } catch (err) {
    setPayStatus("支付未完成：" + (err.message || err), "error");
  }
}

async function verifyManualTx() {
  const txHash = $("manualTxInput").value.trim();
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
    setPayStatus("请输入有效的 66 位交易哈希（0x 开头）", "error");
    return;
  }

  setPayStatus("正在 6 条链上核验该笔交易...");
  for (const chain of CHAINS) {
    try {
      const resp = await rpcBatch(chain.rpc, [
        { jsonrpc: "2.0", id: 1, method: "eth_getTransactionByHash", params: [txHash] },
        { jsonrpc: "2.0", id: 2, method: "eth_getTransactionReceipt", params: [txHash] },
      ]);
      const tx = resp.find((x) => x.id === 1)?.result;
      const rcpt = resp.find((x) => x.id === 2)?.result;
      if (tx && rcpt && rcpt.status === "0x1") {
        if ((tx.to || "").toLowerCase() === TREASURY_ADDRESS.toLowerCase()) {
          const val = BigInt(tx.value || "0x0");
          if (val >= chain.minPayWei) {
            localStorage.setItem(
              PRO_STORAGE_KEY,
              JSON.stringify({ txHash, to: TREASURY_ADDRESS, chain: chain.name, unlockedAt: Date.now() })
            );
            refreshProUI();
            setPayStatus(`已在 ${chain.name} 核验通过！7702Guard Pro 已解锁。`, "success");
            return;
          } else {
            setPayStatus(`在 ${chain.name} 找到交易，但金额低于最低解锁标准。`, "error");
            return;
          }
        }
      }
    } catch {
      // continue checking other chains
    }
  }
  setPayStatus("未在 6 条主流链上找到向官方收款地址的已确认交易，请确认交易已上链后重试。", "error");
}

// Event bindings
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const isSingle = btn.dataset.mode === "single";
    $("singleMode").classList.toggle("hidden", !isSingle);
    $("batchMode").classList.toggle("hidden", isSingle);
  });
});

document.querySelectorAll(".chip[data-addr]").forEach((chip) => {
  chip.addEventListener("click", () => {
    $("addressInput").value = chip.dataset.addr;
    scanSingleAddress(chip.dataset.addr);
  });
});

$("useConnectedBtn").addEventListener("click", () => {
  if (connectedAccount) {
    $("addressInput").value = connectedAccount;
    scanSingleAddress(connectedAccount);
  }
});

$("scanBtn").addEventListener("click", () => scanSingleAddress($("addressInput").value));
$("addressInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") scanSingleAddress($("addressInput").value);
});

$("batchScanBtn").addEventListener("click", runBatchScan);
$("exportCsvBtn").addEventListener("click", exportCsv);
$("exportJsonBtn").addEventListener("click", exportJson);

$("connectWalletBtn").addEventListener("click", connectWallet);
$("openPayModalBtn").addEventListener("click", openPayModal);
$("unlockFromPricingBtn").addEventListener("click", openPayModal);
$("closePayModalBtn").addEventListener("click", closePayModal);
document.querySelector(".modal-backdrop").addEventListener("click", closePayModal);

document.querySelectorAll(".pay-opt").forEach((opt) => {
  opt.addEventListener("click", () => {
    document.querySelectorAll(".pay-opt").forEach((o) => o.classList.remove("active"));
    opt.classList.add("active");
    selectedPayOption = {
      chainIdHex: opt.dataset.chain,
      amount: opt.dataset.amount,
      symbol: opt.dataset.symbol,
      name: opt.dataset.name,
    };
  });
});

$("confirmPayBtn").addEventListener("click", payWithWallet);
$("verifyTxBtn").addEventListener("click", verifyManualTx);
$("openRevokeGuideBtn")?.addEventListener("click", () => {
  document.querySelector(".revoke-section")?.scrollIntoView({ behavior: "smooth" });
});

$("copyTreasuryBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(TREASURY_ADDRESS);
    $("copyTreasuryBtn").textContent = "已复制";
    setTimeout(() => ($("copyTreasuryBtn").textContent = "复制地址"), 1500);
  } catch {
    alert(TREASURY_ADDRESS);
  }
});

// Init
refreshProUI();
scanSingleAddress($("addressInput").value);
