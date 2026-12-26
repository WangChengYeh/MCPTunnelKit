# MCPTunnelKit

**跨平台 JavaScript MCP Relay SDK｜Yoga2 優先｜既有 AI 訂閱優先**

MCPTunnelKit 是供 iOS、Android、Windows、macOS、Web 使用的跨平台 MCP 連線 SDK（iOS 優先驗收）。第一個整合對象為 [Yoga2](https://github.com/WangChengYeh/Yoga2)（JavaScript 為核心），之後其他具有 Local MCP Server 的 App 也可使用。

使用者在 ChatGPT、Claude、Gemini、Grok 原廠 App 中登入自己的帳戶、使用自己的訂閱額度及原廠語音服務，透過原廠 MCP Connector 控制同一支手機上的 Local MCP Server。不需另外安裝本專案的 App，也不需 Mac／PC 在日常使用時常駐。此目標尚需原廠 Connector、語音與實機驗收。

**目前進度：已實作 FrontendMCP 相容 JavaScript Client、Cloudflare Worker / Durable Objects Relay、獨立 Node.js / SQLite Relay；三組本機測試通過（含實際 workerd、npm FrontendMCP、外部 OAuth JWT 驗證及 Node 轉送）；Cloudflare dry-run 打包成功。開放工具僅 get_state。尚未正式部署、接入 Yoga2 或完成四家實際訂閱／語音驗證。**

## 1. 正式架構：不綁定服務商

```text
ChatGPT / Claude / Gemini / Grok 原廠 App
  原廠登入、訂閱、語音、Cloud Session
                  ↕ 原廠 MCP Connector（HTTPS）
      ┌───────────────────────────────────────┐
      │ 自建 Relay：Cloudflare 或 Node.js     │
      │ Node.js 可搭配 ngrok / Caddy / VPS    │
      └──────────────────┬────────────────────┘
                         ↕ WSS（裝置主動連線）
             Yoga2 共用 JavaScript Client
                         ↕
                   Yoga2 MCP dispatcher
```

OpenAI 官方 Secure MCP Tunnel 亦納入可選服務：可由官方支援的部署環境連接 MCP endpoint，但不列為 Yoga2 的必要元件。官方 Tunnel 並非通用 WebSocket Relay，原廠權限與實際整合仍待驗證。

| 路徑 | 現況 | 費用 |
|---|---|---|
| Cloudflare Workers + SQLite DO | 已實作、本機通過 | 免費方案額度內，未部署 |
| Node.js / SQLite / Docker | 已實作、Node 本機通過 | 可自架；主機成本另計 |
| ngrok + Node.js Relay | 可選 HTTPS/WSS 入口，部署文件已寫，未公開實測 | 免費方案每月 20,000 HTTP requests、1 GB 傳輸、最多 3 endpoints；免費提示可能影響 Connector |
| OpenAI Secure MCP Tunnel | 官方選配路徑，待驗證與共用 Relay 對接 | 原廠權限及方案限制；未實際驗證 |

ngrok 免費限制：[官方文件](https://ngrok.com/docs/pricing-limits/free-plan-limits)。ngrok 是入口，並不取代對 WebSocket 裝置的 MCP Relay 轉送。無論選擇哪一個，均不另外使用付費模型 API。

[部署、安全配對、Yoga2 JavaScript 對接說明](relay/README.md)。目前只有共用 client/relay 與本機驗證；不宣稱 iPhone 切到 AI app 後 Yoga2 可背景持續執行，亦不宣稱任意個人訂閱皆可連線。

## 2. 五平台共用 JavaScript Relay：FrontendMCP 評估

研究日期：2026-12-27。**JavaScript Relay 路徑已實作本機原型，目前不是已發佈的五平台功能。**

```text
四家 AI 原廠 App（既有訂閱、Cloud Session、語音）
         ↕ HTTPS Streamable HTTP MCP / 原廠授權
     MCP Relay（可自行部署；多使用者隔離）
         ↕ WSS（客戶端主動連線）
Yoga2 五平台共用 JavaScript Relay Client
         ↕ 明確授權、工具 allowlist
Yoga2 既有 MCP dispatcher / commands
```

這條路徑不需要每個 OS 編譯原生 Tunnel Library，也不需要 Mac 常駐。MCP Relay 只轉送資料；模型推論、登入與語音由原廠 AI App 處理。

### FrontendMCP npm 套件

- [failip/frontendmcp](https://github.com/failip/frontendmcp/tree/788d108f98279e389bb978cea467d5f70c32d7a6)：原始碼與協定審查基準 commit，提供瀏覽器 / Web Worker 的 JavaScript MCP transport，以及 Bun/TypeScript 和 Rust self-host Relay。
- npm Registry 實際查得 `frontendmcp@1.0.5`；[npm 套件](https://www.npmjs.com/package/frontendmcp)。其封裝為 ESM，依賴官方 `@modelcontextprotocol/sdk`，使用 WebSocket、crypto.randomUUID 等 Web API，沒有需於手機執行的 Node.js CLI 或原生二進位。
- npm tarball 實測 8,809 bytes（解壓 27,509 bytes，不含依賴）。使用 esbuild 將該套件和其 server/transport 相依套件打包為瀏覽器 ESM，產物 minified 382,873 bytes、gzip 106,469 bytes；這是本次單獨 bundle 的大小，不是 Yoga2 增量或實際安裝大小。
- 本機測試：實際安裝 npm 1.0.5，使用 Node.js 24 的 WebSocket 與 loopback 測試 Relay，驗證非空 token、MCP initialize、initialized notification、tools/list，以及同一連線三次 fixture `get_state`。未使用真正 Yoga2 runtime、第三方託管 Relay 或原廠 AI 帳戶。

### 對接 Yoga2 五個平台

依 [Yoga2 ARCHITECTURE.md](https://github.com/WangChengYeh/Yoga2/blob/main/docs/ARCHITECTURE.md)、[remote.js](https://github.com/WangChengYeh/Yoga2/blob/main/src/flow/remote.js)、[app.js](https://github.com/WangChengYeh/Yoga2/blob/main/src/app.js) 與 [cloud-switch.js](https://github.com/WangChengYeh/Yoga2/blob/main/src/devices/platform/cloud-switch.js) 源碼核對：

| Yoga2 平台 | JS 容器 / origin | FrontendMCP 可行性 |
|---|---|---|
| iOS | WKWebView、本機 loopback HTTP | 可評估直接 WSS；需確認 crypto 安全 context、CSP、前景／暫停、商店權限與實機 |
| Android | Android WebView、https://appassets.androidplatform.net | 可評估直接 WSS；需驗證 WebView 網路政策、前景／背景、重載 |
| Windows | WebView2、https://app.yoga2.local | 可評估直接 WSS；需驗證視窗隱藏、睡眠、頁面重載 |
| macOS | WKWebView、本機 loopback HTTP | 可評估直接 WSS；需驗證 App sandbox 網路設定及視窗生命週期 |
| Web | HTTPS GitHub Pages（瀏覽器） | 可共用瀏覽器 WSS client；現行 app.js 只在存在原生 remote bridge 時載入 remote 模組，須由 Yoga2 啟用獨立的 Web 授權入口，才能提供 dispatcher |

五個容器具有前端 WebSocket 路徑，但不代表直接 npm install 就能對接完成。現有 `window.__yoga2Remote.handle({method,path,headers,body})` 與 `commands.list()/call()` 應沿用。可研究薄 adapter 將指定 tools/list、tools/call 交給既有 dispatcher，而非重新維護 Yoga2 全部工具。現有 JS dispatcher 將授權責任交給 native 層，若改走純 JS Relay，必須把每次呼叫的前置授權、最小工具權限、使用者暫停、撤銷與可見狀態接回既有「讓 AI 操作」功能；不能直接把整個 dispatcher 暴露。現有雲端開關在商店版有限制，是否開放及商店合規由 Yoga2 負責人確認。

FrontendMCP [PROTOCOL.md](https://github.com/failip/frontendmcp/blob/788d108f98279e389bb978cea467d5f70c32d7a6/PROTOCOL.md) 的 Relay 只有 JSON-RPC body 與 request correlation，未轉送完整 HTTP MCP headers。Yoga2 較新版 MCP 協定需要 protocolVersion、Mcp-Method、Mcp-Name 等 headers；正式 adapter 應驗證並支援相容舊版 initialize 或正確保留新版 metadata，不能宣稱透明轉送任何版本。頁面在換課時重載，必須先定義穩定裝置 ID 與短期會話憑證、連線 teardown、重新連線 backoff、重覆請求防護及逾時未知結果。SDK 的 connect() 表示 socket 開啟和 auth packet 已送出，非伺服器授權完成證明。不同 AI 的 JSON-RPC ID 需要隔離，不能把多個 Connector 未經驗證混在同一 request map。

### 免費？授權與 hosting 成本

| 項目 | 結論 |
|---|---|
| npm 程式碼 | 可免費取得；repo LICENSE 為 MIT，但 package.json 與 npm Registry metadata 標示 ISC，release 授權標示不一致，需在正式發佈前確認授權與保留 notices |
| 官方代管 Relay | 原始碼預設指向 mcp.frontendmcp.com，專案聲稱有代管服務；官方網站/registry 網頁在本次網頁檢索無法讀取，未驗證代管服務的可用性、價格、上限、SLA、資料保留或商用條款。**不能承諾免費或免費永久使用** |
| 自行部署 Relay | 開源程式不需模型 API，用戶不必另買 AI API key；運算、儲存、網域與維運依部署平台可能收費 |
| Cloudflare Workers + Durable Objects | 已實作獨立 Worker adapter（不直接使用上游 Bun/Rust reference server）。SQLite-backed Durable Objects 支援免費方案，每日 Workers / DO 各有 100,000 request 額度及其他運算/儲存限制；付費方案帳戶每月 US$5 起。實際負載須估算、不得自動開通付費方案 |

成本來源：[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) / [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)。AI 的訂閱能力是與 Relay hosting 分開的費用；僅在原本訂閱允許原廠 MCP Connector／語音時使用，不以模型 API 代替。

### 安全與正式部署門檻

原始碼審查基準：同一 commit 的 [frontendmcp-server.ts](https://github.com/failip/frontendmcp/blob/788d108f98279e389bb978cea467d5f70c32d7a6/src/frontendmcp-server.ts)、[frontendmcp-transport.ts](https://github.com/failip/frontendmcp/blob/788d108f98279e389bb978cea467d5f70c32d7a6/src/frontendmcp-transport.ts)、[TypeScript Relay](https://github.com/failip/frontendmcp/blob/788d108f98279e389bb978cea467d5f70c32d7a6/server/ts/index.ts) 與 [Rust Relay](https://github.com/failip/frontendmcp/blob/788d108f98279e389bb978cea467d5f70c32d7a6/server/rust/src/main.rs)。

- SDK 預設授權 token 為空；UUID 不可當作授權。要求登入或配對、非空憑證、有效期、撤銷、不同裝置與 Connector 隔離。TLS/WSS 必須驗證憑證。
- 兩個 reference Relay 的 DELETE session 處理未套用與 POST/GET 相同的 Bearer 驗證；WebSocket session 登記也需確認裝置身份。這是正式部署的阻擋項，不使用未修正的 server 承載任何真實 Yoga2 資料。託管版是否使用相同實作未驗證。
- Relay 預設是簡單 Bearer token 驗證，沒有已確認符合 MCP OAuth 2.1 探索、登入、resource audience、短期 access token 和使用者配對功能的完整流程。需補上這一層。避免將 token 放 URL/query、網頁 log 或工具內容。
- 不啟用上游 FunctionBridge 的任意 JS 執行，也不啟用 reference TypeScript server 中的 `/anthropic`、`/gemini` 等模型端點。只保留 MCP/WS 資料轉送。
- Relay 可能讀到工具參數及結果。正式環境需開發者可控的託管與資料保留規則，不記錄個人資料或 token；相機、麥克風、對話、可間接呼叫其他工具的指令預設不開，先驗證唯讀 `get_state`。
- 小規模測試可在 localhost 模擬，不把實際 Yoga2 私人資料送到公共 Relay。須透過真實 MCP Connector、每個平台與實機驗證後才能標為支援。

### 四家 AI 相容性：2026-12-27 文件確認

| AI | 原訂閱遠端 MCP 路徑 | FrontendMCP 目前結論 |
|---|---|---|
| ChatGPT | 自訂 MCP 建立在 Web；官方完整自訂 MCP 支援列 Business、Enterprise/Edu 與 workspace 權限。最新 Live 1.2 說明可使用帳戶可用的 plugins，亦可背景對話 | HTTPS transport 相符，但 bare Bearer 不是文件確認的 ChatGPT 自訂 MCP OAuth 方式；需完整 OAuth 2.1 授權伺服器；本專案 resource JWT 驗證已本機通過。個人訂閱及 Mobile/Live 使用自訂 plugin 尚未驗證；不宣稱個人已可用 |
| Claude | 原廠自訂遠端 MCP 支援 Free（1 個）、Pro、Max、Ultra、Team、Enterprise；原廠文件支援固定 Bearer request header 或 OAuth | **優先候選**：Bearer 認證方式相符，Relay 本機授權已修正，仍須正式安全審查及驗證原廠連線、同一行動語音 Session |
| Gemini | 自訂 Connected Apps 可在 Web 新增、Web/手機使用標準 MCP；目前限美國、18+、個人帳戶、英文、History on | 台灣個人帳戶官方區域限制未解除；傳輸相容不代表有使用資格。不承諾可用，不用付費 API 取代 |
| Grok | Web 可新增 Custom MCP URL，依服務授權完成 OAuth 或其他受支援認證 | 網路層候選，需檢查 Bearer 或 OAuth 實際設定，原訂閱方案、行動主 App、Voice 和 Grok Bot 分別驗證 |

OpenAI 舊 Apps FAQ 曾說 Voice 不支援 apps；最新 [ChatGPT Voice/Live](https://help.openai.com/en/articles/20001274-chatgpt-voice) 指出 Live 可用帳戶已授權 plugins，需以最新 Live 行為與實際自訂 plugin 驗證為準。這不等於所有個人方案能建立自訂 MCP。原廠文件：[ChatGPT 自訂 MCP](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)、[ChatGPT OAuth](https://developers.openai.com/plugins/build/auth)、[Claude Connectors](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities)、[Gemini Connected Apps](https://support.google.com/gemini/answer/17209137)、[Grok Connectors](https://docs.grok.com/grok/connectors)、[Grok Tunnel](https://docs.grok.com/grok/connectors/custom-mcp-tunneling)。

### 下一步

已完成安全 JS Relay Adapter、本機實際 Cloudflare runtime／Node.js／WebSocket MCP 測試，認證及工具 allowlist 兩端檢查，並驗證三次 get_state；尚未使用 Yoga2 真實資料。下一步：由部署方選擇 Cloudflare、Node.js + ngrok 或其他 HTTPS 入口，完成裝置配對 UI、正式限流、安全審查及外部 OAuth 授權伺服器，再實測 Claude 原訂閱與具資格的 ChatGPT Live。ChatGPT resource server 僅完成 JWT 驗證和 Protected Resource Metadata，不是完整 OAuth 登入。Yoga2 宿主配合五平台前景／背景及安全授權驗證。


## 3. 程式碼與驗證

| 路徑 | 功能 |
|---|---|
| `relay/client/frontend-relay.mjs` | 五平台共用 JavaScript Client，無 Node.js 或原生相依 |
| `relay/src/worker.mjs` | 共用安全 Relay 核心／Cloudflare adapter |
| `relay/src/node-server.mjs` | Node.js／SQLite 自架 adapter |
| `relay/src/security.mjs` | 憑證、Origin、OAuth resource 驗證 |
| `relay/test/` | 本機 Worker、Node、OAuth 與 FrontendMCP 相容測試 |
| `relay/Dockerfile`、`relay/wrangler.jsonc` | 自架或 Cloudflare 部署 |

```sh
cd relay
npm ci
npm test
npx wrangler deploy --dry-run --outdir .wrangler/dry
```

此次未部署公開服務，未使用任何模型 API，亦未驗證 Claude/ChatGPT 原訂閱語音 Session。完整外部 OAuth、實際配對、Yoga2 宿主整合和行動背景限制為下一階段驗收事項。
