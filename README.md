# MCPTunnelKit

**跨平台 MCP Tunnel / Relay Client SDK｜Yoga2 優先｜既有 AI 訂閱優先**

MCPTunnelKit 是供 iOS、Android、Windows、macOS、Web 使用的跨平台 MCP 連線 SDK（iOS 優先驗收）。第一個整合對象為 [Yoga2](https://github.com/WangChengYeh/Yoga2)（JavaScript 為核心），之後其他具有 Local MCP Server 的 App 也可使用。

使用者在 ChatGPT、Claude、Gemini、Grok 原廠 App 中登入自己的帳戶、使用自己的訂閱額度及原廠語音服務，透過原廠 MCP Connector 控制同一支手機上的 Local MCP Server。不需另外安裝本專案的 App，也不需 Mac／PC 在日常使用時常駐。此目標尚需原廠 Connector、語音與實機驗收；開發建置仍需要 Xcode。

**目前進度：OpenAI Go Adapter、Local MCP 工具轉送、JavaScript／iOS 原生 Bridge 與 Yoga2 程序內 MCP callback 初版；Go 本機模擬測試已通過，尚未完成 XCFramework 實際建置或任何一家實體 iPhone 端到端驗證。FrontendMCP 1.0.5 已完成 npm 瀏覽器 bundle 及本機 WebSocket MCP 測試，尚未接入 Yoga2。Android／Windows／macOS／Web 尚在規格階段。** Yoga2 宿主整合尚待完成。

## 1. 正式架構

```text
同一支 iPhone
┌──────────────────────────────────────┐
│ ChatGPT / Claude / Gemini / Grok App  │
│ 原廠語音、訂閱登入、Cloud Session      │
└─────────────────┬────────────────────┘
                  │ 原廠 AI 雲端 MCP Connector
                  ▼
        官方 Tunnel 或通用 HTTPS Tunnel
                  ▲
                  │ 手機端主動建立出站安全連線
┌─────────────────┴────────────────────┐
│ Yoga2（第一個整合對象）或其他 iOS App   │
│ JavaScript → Native Bridge             │
│ MCPTunnelKit Go Library / XCFramework │
│           ↕ 程序內 callback 或 loopback     │
│             App 內的 Local MCP dispatcher  │
└──────────────────────────────────────┘
```

原廠 MCP Connector 是 MCP Client；MCPTunnelKit 是手機上的 Tunnel Client。AI 雲端透過隧道送出 MCP tools/list、tools/call，手機函式庫轉送到現有 Local MCP Server，並回傳結果。原廠 Connector 通常無法直接存取 iPhone 的 localhost。

隧道只處理 MCP 通訊。模型推論、語音、帳戶登入與對話 Session 均由 AI 原廠 App 負責。


## 2. 五平台共用 JavaScript Relay：FrontendMCP 評估

研究日期：2026-12-27。**建議優先驗證 JavaScript Relay 路徑，Go Native Tunnel 保留作選配；目前不是已發佈的五平台功能。**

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
| Cloudflare Workers + Durable Objects | 可作為自建 Relay 候選（Bun/Rust reference server 不是可直接部署的 Worker，需改寫 adapter）。SQLite-backed Durable Objects 支援免費方案，每日 Workers / DO 各有 100,000 request 額度及其他運算/儲存限制；付費方案帳戶每月 US$5 起。實際負載須估算、不得自動開通付費方案 |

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
| ChatGPT | 自訂 MCP 建立在 Web；官方完整自訂 MCP 支援列 Business、Enterprise/Edu 與 workspace 權限。最新 Live 1.2 說明可使用帳戶可用的 plugins，亦可背景對話 | HTTPS transport 相符，但 bare Bearer 不是文件確認的 ChatGPT 自訂 MCP OAuth 方式；需 OAuth 2.1 gateway。個人訂閱及 Mobile/Live 使用自訂 plugin 尚未驗證；不宣稱個人已可用 |
| Claude | 原廠自訂遠端 MCP 支援 Free（1 個）、Pro、Max、Ultra、Team、Enterprise；原廠文件支援固定 Bearer request header 或 OAuth | **優先候選**：Bearer 認證方式相符，仍須修正 Relay 安全性及驗證原廠連線、同一行動語音 Session |
| Gemini | 自訂 Connected Apps 可在 Web 新增、Web/手機使用標準 MCP；目前限美國、18+、個人帳戶、英文、History on | 台灣個人帳戶官方區域限制未解除；傳輸相容不代表有使用資格。不承諾可用，不用付費 API 取代 |
| Grok | Web 可新增 Custom MCP URL，依服務授權完成 OAuth 或其他受支援認證 | 網路層候選，需檢查 Bearer 或 OAuth 實際設定，原訂閱方案、行動主 App、Voice 和 Grok Bot 分別驗證 |

OpenAI 舊 Apps FAQ 曾說 Voice 不支援 apps；最新 [ChatGPT Voice/Live](https://help.openai.com/en/articles/20001274-chatgpt-voice) 指出 Live 可用帳戶已授權 plugins，需以最新 Live 行為與實際自訂 plugin 驗證為準。這不等於所有個人方案能建立自訂 MCP。原廠文件：[ChatGPT 自訂 MCP](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)、[ChatGPT OAuth](https://developers.openai.com/plugins/build/auth)、[Claude Connectors](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities)、[Gemini Connected Apps](https://support.google.com/gemini/answer/17209137)、[Grok Connectors](https://docs.grok.com/grok/connectors)、[Grok Tunnel](https://docs.grok.com/grok/connectors/custom-mcp-tunneling)。

### 下一步

先實作安全的 JS Relay Adapter + 本機 mock（WebSocket/HTTP MCP），確認復用 Yoga2 的 dispatcher。正式方案需決定自建 Relay 或可驗證的受信任服務（不預設託管免費）；補齊 OAuth/授權後，優先實測 Claude 原訂閱與 ChatGPT 有資格的 Live。Yoga2 端由 iOS 負責人配合，先保留 Go SDK 選項，五平台完成驗證後再決定是否縮減原生依賴。

## 3. 原廠與通用 Native Tunnel（選配）

研究日期：2026-12-27。下列是文件確認結果，**不是 iOS 實測成功清單**。

| AI | 原廠／通用隧道 | 手機端整合可行性 | 既有個人訂閱限制 |
|---|---|---|---|
| ChatGPT | OpenAI Secure MCP Tunnel；官方開源 Go SDK | **最適合優先研究官方 SDK 嵌入**；無正式 iOS 發行版，需編譯、封裝、驗證。現有 HTTP MCP 需 Go transport／adapter | 需 Platform 與 ChatGPT workspace 關聯及 Tunnel 權限；完整自訂 MCP 官方列 Business/Enterprise/Edu，建立僅 Web。Live 支援帳戶可用 plugins，但 iOS 自訂 plugin 及個人訂閱資格仍未驗證 |
| Claude | Claude Enterprise MCP Tunnel（cloudflared + Anthropic Gateway/Proxy）；一般自訂遠端 MCP Connector | 官方 Enterprise 部署為容器／企業網路，不能視為手機版 Library。一般使用者優先評估通用 HTTPS Tunnel | Claude Enterprise 私有隧道非一般 Pro／Max 功能；但一般遠端 MCP Connector 支援個人方案（含 Free 一個），可用 HTTPS Relay。Claude Platform 模型 API 路徑不採用 |
| Gemini | Gemini Apps 自訂 Connected Apps（MCP URL）；另有 Antigravity 的遠端 MCP | 尚未找到 Gemini 個人 App 官方可嵌入 iOS 的 Tunnel Client；通用 HTTPS Tunnel 是候選 | 官方 Gemini 自訂 App 文件目前限制美國、18 歲以上、個人帳戶、History 開啟及英文；需在 Web 新增，再於手機使用。台灣使用者目前不能宣稱可用。Antigravity 另行評估，不混同 Gemini App |
| Grok | Grok 自訂 MCP Connector 官方教學建議 ngrok／Cloudflare Tunnel；Grok Bot 支援遠端 MCP | **ngrok Go SDK** 可作共用候選；需 iOS 實測。未發現原廠個人 iOS 嵌入型專用 Tunnel SDK。企業私網方案另有 Cloudflare／Tailscale | 符合方案及地區才可使用原廠 Connector。Grok Bot 與 Grok 主 App 的資格、工具與語音須分開確認；企業 Cloud Agent 私網功能不等於個人訂閱功能 |

### ChatGPT：OpenAI Secure MCP Tunnel

- [openai/tunnel-client](https://github.com/openai/tunnel-client) 為 Apache-2.0 開源 Go 專案，官方提供可嵌入同一個 Go process 的 SDK，而不只是 CLI。
- 官方 SDK 使用 tunnelclient.New(Config, mcp.Transport)；官方範例以 MCP Go SDK 的 NewInMemoryTransports 連接 Go MCP Server。已實作原生 callback transport，將 MCP JSON 交給 Yoga2 現有 dispatcher；其他宿主可用原有 loopback HTTP MCP endpoint。
- Secure MCP Tunnel 由手機端向 OpenAI 發出 HTTPS 輪詢，無需公開手機入站連接埠。官方目前發行桌面／伺服器平台，尚無正式 iOS 版本。
- 官方隧道需有效 Tunnel ID 與受限的 runtime API key（Tunnels Read + Use）、組織／workspace 關聯；建立者需管理權限。這是隧道授權，**不是模型推論 API key 的使用方式**。不得要求使用者把模型金鑰交給 Library，不透過 Responses API 呼叫模型；若帳戶／權限或成本不符要求就停用。
- Secure MCP Tunnel 用於私有連線／測試，不支援公開外掛提交與分發；公開外掛需要穩定公開 HTTPS MCP endpoint。先驗證 Yoga2 私有整合，不宣稱可公開發佈給所有 ChatGPT 使用者。

### Claude：企業官方 Tunnel 與一般訂閱不同

- [Claude Enterprise MCP tunnels](https://platform.claude.com/docs/en/agents-and-tools/mcp-tunnels/claude-enterprise/overview) 需 Enterprise 及原廠開通；由 cloudflared、Anthropic 路由／TLS 元件組合，並不是一個現成 iOS Library。
- [Claude Platform MCP tunnels](https://platform.claude.com/docs/en/agents-and-tools/mcp-tunnels/claude-platform/overview) 屬另一路研究預覽，面向 Messages API、Managed Agents；不作個人訂閱方案的替代。
- [Claude 自訂遠端 MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) 由 Anthropic 雲端連線，適合經受控 HTTPS Tunnel 到手機 Local MCP，需完成 OAuth／原廠 Connector 設定。

### Gemini：Connected Apps

- [Gemini 自訂 Connected Apps](https://support.google.com/gemini/answer/17209137) 支援標準 MCP URL，但目前仍有美國、英文等限制，不承諾台灣個人方案能接入。
- [Antigravity MCP](https://antigravity.google/docs/mcp/) 支援遠端 Streamable HTTP MCP；這是另一個原廠使用介面。先確認符合使用者現有訂閱，再測手機端語音及 Connector，不能用另外付費的 SDK API 代替。

### Grok：通用 HTTPS Tunnel

- [Grok Custom MCP server tunneling](https://docs.grok.com/grok/connectors/custom-mcp-tunneling) 明確說明 Grok 不直接連 localhost／私有 IP，建議 ngrok 或 Cloudflare Tunnel 將本機 MCP 透過 HTTPS 暴露給受權 Connector。
- [Grok Bot MCP](https://docs.grok.com/grok-bot/mcp) 支援 Streamable HTTP 等傳輸與 OAuth／靜態 Bearer Header；Bot 個人方案及語音模式是否能使用該外掛，需獨立驗證。
- [Grok Bot 私有網路](https://docs.grok.com/grok-bot/private-networks) 與 [Cloud Agent 私網隧道](https://docs.grok.com/build/agents-window/cloud-agent/private-connectivity) 是不同產品／部署情境，不當成個人 Grok iPhone App 的原生 Tunnel Client。

## 4. 語言與 SDK 決策：JavaScript API + Relay / Go Tunnel Core

Yoga2 是 JavaScript 核心（其 package.json 為 ES module，使用 Three.js 等 JS 套件）。**Yoga2 不需要更改程式語言**，也不要求在手機安裝 Node.js。

| 層級 | 選擇 | 理由 |
|---|---|---|
| Yoga2／使用者介面 | JavaScript 或 TypeScript | 延續 Yoga2 的既有工作流程，提供簡單 Promise 式 start/stop/status API |
| Web / 共用 Relay Client（研究） | JavaScript / TypeScript | 評估 FrontendMCP；五平台共用 WSS，需 Relay 與授權 |
| Native Tunnel Core（選配） | Go | OpenAI 官方 tunnel-client Go SDK；同一語言可使用 ngrok-go，降低自行重寫協定的成本 |
| iOS Native Library 發佈 | gomobile bind → XCFramework | 將 Go 以原生 Library 編譯進宿主 App；需 Xcode 開發環境，但終端使用者不需 Mac |
| iOS Native Bridge | Swift 或 Objective-C | 對接 Yoga2 的 WKWebView 既有 JavaScript dispatcher |

SDK 與平台依賴：

- OpenAI [wire protocol](https://github.com/openai/tunnel-client/blob/master/docs/protocol.md) 是公開 HTTP 協定；本專案採用官方 Go SDK。
- [ngrok JavaScript SDK](https://ngrok.com/docs/getting-started/javascript) 是 Node.js 套件（有原生二進位依賴），不是能直接匯入一般 WKWebView 的純 JS 客戶端。ngrok 的管理 API 也不等於可建立本機資料通道的 agent。
- [ngrok-go](https://github.com/ngrok/ngrok-go) 是 MIT 開源嵌入式 Go Library；[cloudflared](https://github.com/cloudflare/cloudflared) 是 Apache-2.0 開源 Go CLI，但不存在已確認可直接嵌入 iOS 的官方 SDK。優先驗證 ngrok-go 共用路徑，不硬移植雲端 daemon。
- [gomobile bind](https://pkg.go.dev/golang.org/x/mobile/cmd/gomobile) 支援生成 iOS XCFramework；但這只證明工具鏈有此能力，不表示上述 SDK 已成功在 iOS 編譯或可背景常駐。需檢查依賴、iOS build tags、SDK 版本、license notices 及實機。

### Yoga2 JavaScript 呼叫介面（初版）

```js
// host 端授權、選定 provider 和 Local MCP 後才啟動。
const result = await MCPTunnelKit.start('user-selected-profile');
const status = await MCPTunnelKit.status();
await MCPTunnelKit.stop();
```

初版提供 Promise 式 start／status／stop，以及可注入的 transport（createMCPTunnelKit）；其他平台沿用相同訊息格式。start 只是接受啟動請求；ready 表示首次 Tunnel poll 成功，不代表即時健康狀態。事件及可公開 connector URL 待實作。憑證存在原生 Keychain 或受保護的宿主儲存，不把明文 token 傳入網頁 JS、模型輸入或工具結果。Yoga2 iOS 已確認為 WKWebView，直接透過原生 callback 連接既有 dispatcher，不使用 Wi-Fi HTTPS port。整合方式見 [Yoga2 iOS 對接](docs/YOGA2_IOS.md)。

### Tunnel Adapter

1. OpenAI adapter（初版）：使用官方 Go SDK，依公開協定與權限連線，Local MCP 仍由宿主執行。
2. Generic HTTPS adapter（待實作）：使用 ngrok-go 將唯一授權的 Local MCP endpoint 透過受控 HTTPS 通道公開，供符合資格的 Claude／Gemini／Grok（以及可用的 OpenAI 公開 Connector）使用。不得將手機上其他服務或通用 HTTP proxy 暴露出去。隧道帳戶、配額、網域費／流量費可能另計，須使用者明確選擇。
3. Cloudflare Tunnel adapter（備選，待研究）：先確認受支援的嵌入能力及授權方式，不把 CLI 常駐等同於手機 SDK。

通用 adapter 本質是第三方網路通道，不是各家 AI 的原生隧道；只能依各家 Connector 的認證規範建立連線。若不需額外中繼且現有安全 Tunnel 已可存取 Local MCP，可直接註冊該 endpoint，無須多做一層伺服器。

## 5. 跨平台 SDK：Yoga2 共用介面

**同一套 JavaScript API；優先驗證五平台共用 JavaScript Relay，保留一套 Go Core 供原生 Tunnel 使用。** 不為各 OS 重寫 Tunnel Client，也不要求 Yoga2 的 JavaScript 核心改用其他語言。Tunnel provider 與平台是兩個獨立維度。

```text
Yoga2 / 其他宿主的 JavaScript （同一套 API）
   ↓ start(profile) / status() / stop()
Platform Bridge（宿主提供 transport）
   ├─ iOS      → Objective-C / Swift → XCFramework
   ├─ Android  → Kotlin / Java       → AAR + JNI
   ├─ Windows  → 宿主原生 bridge     → Go DLL（C ABI）
   └─ macOS    → Objective-C / Swift → XCFramework 或 dylib
   ↓
共用 Go Tunnel Core → OpenAI / ngrok / Cloudflare Adapter
   ↕
宿主既有 Local MCP Server（程序內 callback / loopback）
```

| 平台 | 預定交付 | JavaScript 對接 | 狀態 |
|---|---|---|---|
| iOS | XCFramework（arm64 device、simulator） | WebKit message handler 或宿主原生 bridge | 優先；原生 bridge 初版，未完成 Xcode 建置／實機 |
| Android | AAR（gomobile bind、JNI，優先 arm64，另驗證 x86_64 emulator） | 宿主的 JS-to-Kotlin/Java bridge | 規劃 |
| Windows | DLL + C header（Go c-shared；先 x64，再 ARM64） | 宿主的 JS-to-native bridge | 規劃 |
| macOS | XCFramework 或 dylib（arm64 / x86_64） | WebKit 或宿主原生 bridge | 規劃 |
| Web | JavaScript Relay Client（候選） | WebSocket / HTTPS | npm bundle + 本機 fixture 已驗證；宿主整合未完成 |

Yoga2 皆使用共用 Web 程式但容器不同。各平台優先以同一 JS Relay 介面驗證；原生 Tunnel 選配以其 native bridge 對接。先驗證各 OS 的 Yoga2 實際 host，再提供對應整合層。Go 核心不依賴 WebKit、Android 或 Windows UI；不把平台專屬 API 放入 MCP 轉送邏輯。各平台憑證分別交由宿主管理（如 Keychain、Android Keystore、Windows Credential Manager），JS 只能使用授權的 profile ID；不提供明文密鑰給 JS。

Android 背景執行須符合系統 foreground service 與使用者可見的限制；Windows / macOS 僅在宿主程序仍執行時維持連線，睡眠、登出及網路切換仍須測試。跨平台不等於已驗證可長期背景運行。

## 6. iOS 生命週期：最大技術風險

Go Library 或 JS WebSocket 在宿主中執行，**無法繞過 iOS App 的背景暫停機制**：當使用者切到原廠 AI App 時，Yoga2 可能被暫停，以致 Tunnel 與 Local MCP 都不再回應。一般背景完成任務時間有限，不是長期 daemon；禁止濫用背景音訊、VoIP、定位等模式維持程序。

優先測試反向操作：原廠 App 開啟合法支援的背景語音，再切到 Yoga2 前景，讓本機 MCP 與 Tunnel 持續運行。ChatGPT 有 Background conversations，Gemini Live 有背景聊天，但能否在該語音模式中同時使用自訂 MCP Connector、Claude／Grok 是否支援相同場景，**必須逐家實機測試**。若不可行，明確標示不支援，不宣稱四家皆可持續語音控制。

參考：[Apple 背景執行](https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time)、[App Store Review Guidelines 2.5.4](https://developer.apple.com/app-store/review/guidelines/)、[ChatGPT Voice](https://help.openai.com/en/articles/20001274-chatgpt-voice)、[Gemini Live iOS](https://support.google.com/gemini/answer/15274899?co=GENIE.Platform%3DiOS)、[Claude Voice](https://support.claude.com/en/articles/11101966-use-voice-mode)、[Grok Bot Mobile](https://docs.grok.com/grok-bot/mobile)。

## 7. 安全與額度

- 只使用使用者原廠 App 已授權／已包含的 AI 訂閱能力；不呼叫另行付費的模型、Realtime、Live 或 Voice API，不提供 BYOK 推論備援。不使用其他使用者的憑證、私有 API 或未授權 OAuth client。
- Tunnel 本身的受限授權與 AI 推論計費不同；不承諾所有方案免費或無額外網路成本。若需購買付費 AI 用量或方案不符，停用。
- 使用者選擇單一／明確允許的 Local MCP 服務，工具最小權限，具副作用的操作由宿主與原廠確認；不得僅因 Tunnel 已認證而無條件公開資料或允許任意工具執行。
- HTTPS/TLS：使用正常驗證的 HTTPS，禁止繞過憑證驗證。憑證以 Keychain／受保護儲存隔離，提供撤銷、停止、逾時及重新連線；日誌不記錄 token、個人內容。
- 不宣稱 MCP Session ID 等於 AI 對話 Session ID。AI 對話由原廠保管；只驗證在同一原廠對話內連續語音操作本機 MCP，不由 Library 建立 AI Agent。

## 8. 下一步與驗收

1. 並行保留已實作 OpenAI Go Adapter；優先研究 FrontendMCP 方式的安全 JS Relay adapter，先在本機以 Yoga2 dispatcher 模擬、auth、工具 allowlist、逾時、撤銷與重連測試。
2. 在 macOS/Xcode 執行 gomobile bind 生成 iOS XCFramework，驗證 arm64 device 與 simulator；記錄 framework 大小、常駐記憶體及耗電。現階段沒有可信大小數據。
3. 優先與 Yoga2 整合其 JavaScript → 原生 bridge；不改它的 JS 核心、不新增獨立操作 App。已完成 SDK 端 callback 及對接文件；宿主 App 整合及實機按 Yoga2 AGENTS.md 交由 Agent 1 完成。
4. 選擇符合資格的 ChatGPT 帳戶，建立私有 Connector，驗證 iPhone 上原廠對話 → Tunnel → Yoga2 Local MCP → 結果回傳。測試背景語音且 Yoga2 前景，以及反過來的暫停／恢復。
5. 實作及驗證 ngrok-go adapter，依 Claude、Gemini、Grok 的原廠資格與 Connector 設定逐家測試。若沒有官方個人方案可行路徑或區域限制，記錄阻擋原因，不以付費 API 假裝成功。
6. 每家至少三次同一原廠 Cloud Session 的語音 MCP 工具操作，確認使用原訂閱額度、沒有另外模型 API 帳單、沒有 Mac／PC 常駐、MCP 仍在 iPhone。記錄連線／語音／計費三項各自結果。
7. 以相同 JavaScript API 驗證 Android、Windows、macOS 與 Web 的 Relay Client；若有需要，再擴充 Android AAR、Windows DLL、macOS Library 原生 Tunnel 選項。各平台先通過本地 MCP 測試，再驗證與 Yoga2 宿主整合及實際 Connector。

### 初版原始碼與建置

- `mobile/`：平台無關的 Go Client、OpenAI adapter 與 callback transport（package 名稱為 gomobile 綁定用途；不是 iOS 專屬）。
- `javascript/mcp-tunnel.mjs`：共用 Promise API；預設 transport 為 WebKit，可由宿主注入其他平台 transport。
- `native/MKTunnelBridge.h/.m`：iOS WebKit bridge 初版；宿主提供使用者授權、可信 origin 檢查、profile resolver。
- `scripts/build-ios.sh`：macOS/Xcode 產生 iOS XCFramework。
- `.github/workflows/ios.yml`：Go／JS 測試與 macOS/Xcode 建置流程。

```sh
go test -race ./mobile
node --test javascript/mcp-tunnel.test.mjs
# macOS + Xcode；Go 1.27.5
bash scripts/build-ios.sh
```

本機模擬驗證包含生命週期、loopback 與工具 allowlist 限制、程序內 callback MCP、Local MCP 認證、三次同一 MCP 連線工具呼叫，以及官方 SDK 初始化；沒有使用真實帳戶或付費模型 API。Linux 開發環境不能驗證 Xcode 編譯；CI 產物及 iPhone 實機結果須另行確認。現階段沒有任何一家完成上述雲端語音／原訂閱額度端到端驗收。
