# MCPTunnelKit

**跨平台 JavaScript MCP Relay SDK｜Yoga2 優先｜既有 AI 訂閱優先**

## 1. MCPTunnelKit 是什麼？跑在哪裡？

**MCPTunnelKit 是一套嵌入 Yoga2 等 App 的 JavaScript MCP Client Library，加上一套可自行部署的 MCP Relay Server。Client 在使用者的裝置上執行；Relay Server 在可被 AI 雲端連到的伺服器上執行。**

使用者仍然開啟 ChatGPT、Claude、Gemini 或 Grok 的原廠 App，使用原有帳戶、訂閱、麥克風與語音對話。MCPTunnelKit 只負責讓原廠 AI 可以透過 MCP 操作同一支手機上的 Yoga2；它不是另一個 AI App、Agent 或語音服務。

### 1.1 完整架構：以 iPhone 為例

```text
┌───────────────── 同一支 iPhone ───────────────────┐
│                                                   │
│  ChatGPT / Claude / Gemini / Grok 原廠 App           │
│  使用者自己的訂閱、麥克風、語音及對話介面          │
│           │                                       │
└───────────┼───────────────────────────────────────┘
            ↕ 原廠 App 與 AI 雲端連線
┌───────────┴───────── AI 原廠雲端 ─────────────────┐
│  LLM 推論、Cloud Session、MCP Connector（Client）  │
└───────────┬───────────────────────────────────────┘
            ↕ HTTPS / MCP（原廠授權）
┌───────────┴───────── Relay 部署端 ──────────────────┐
│  MCPTunnelKit Relay Server                         │
│  Cloudflare Worker 或自架 Node.js                  │
│  選配 ngrok / 其他 HTTPS 入口                       │
└───────────┬───────────────────────────────────────┘
            ↕ WSS（由 Yoga2 主動建立連線）
┌───────────┴─────── 同一支 iPhone ──────────────────┐
│  Yoga2 App                                        │
│    ┌─────────────────────────────────────────┐    │
│    │ MCPTunnelKit JavaScript Client Library   │    │
│    └───────────────────┬─────────────────────┘    │
│                        ↕ 程序內 callback          │
│             Yoga2 Local MCP dispatcher            │
│                        ↕                         │
│             Yoga2 的工具、狀態及操作              │
└───────────────────────────────────────────────────┘
```

上下兩個 iPhone 框是**同一台實體手機上的兩個 App**，不是兩台手機。原廠 MCP Connector 在 AI 服務端發出 MCP 呼叫；手機不需要直接對外開放 localhost 或監聽 port。

### 1.2 每個元件在哪裡執行？

| 元件 | 執行位置 | 負責事項 |
|---|---|---|
| AI 原廠 App | iPhone（或使用者其他裝置） | 原廠登入、訂閱、麥克風、語音及對話介面 |
| AI 原廠服務 / MCP Connector | AI 原廠雲端 | 推論、Cloud Session、MCP tools/list、tools/call |
| **MCPTunnelKit Client Library** | **手機 Yoga2 App 內的 JavaScript / WebView** | 主動建立 WSS、授權、將指令交給本機 dispatcher、回傳結果 |
| **MCPTunnelKit Relay Server** | **開發者部署的雲端或自架主機** | 公開 HTTPS MCP endpoint、WebSocket 連線、裝置隔離、認證與轉送 |
| Yoga2 Local MCP | 手機 Yoga2 App 內 | 真正執行 MCP 工具；沿用既有 dispatcher，不必新增 HTTP listener |

### 1.3 使用流程

1. 使用者在 Yoga2 明確啟用「讓 AI 操作」，完成裝置配對。
2. Yoga2 內的 MCPTunnelKit Client 主動連到 Relay Server 的 WSS endpoint。
3. 使用者在有資格的 AI 原廠帳戶中，設定並授權該裝置的 MCP Connector。
4. 使用者在原廠 App 開啟對話、以原廠麥克風和語音下指令。
5. AI 原廠雲端送出 MCP 呼叫，Relay 驗證授權並轉送給 Yoga2。
6. Yoga2 的 dispatcher 執行授權工具，結果沿原連線返回 AI 原廠雲端，AI 繼續原廠對話或語音回覆。

以上是目標流程；目前已驗證本機 Relay 通訊，尚未驗證原廠 App 語音及同一 Cloud Session 實際操作。

### 1.4 使用者需要什麼？不需要什麼？

- **需要**：Yoga2 及有 MCP Connector 使用資格的原廠 AI 帳戶、網路、已部署的 Relay。
- **不需要**：另一個 MCPTunnelKit App、使用者家中的 Mac／PC 常駐、手機上的 Node.js/CLI、原生 Tunnel Library、額外模型 API key。
- Client 共用一份 JavaScript，可對接 **iOS、Android、Windows、macOS、Web**。Relay 由開發者部署一次供裝置連接，不是每位使用者都要架一台伺服器。
- 麥克風及語音歸原廠 App 處理；MCPTunnelKit 不錄音、不轉送語音、不登入四家 AI 帳戶、不呼叫模型 API。原訂閱若不提供 MCP/語音能力，即明列不支援，不以付費模型 API 取代。
- **iPhone 重要限制**：切換到 AI 原廠 App 後，Yoga2 的 WebView 可能被 iOS 暫停，WSS 可能斷線。iOS 沒有通用網路請求喚醒機制；暫停後不能可靠即時執行 MCP。已實作存活驗證、過期指令拒絕與前景安全恢復。優先驗證反向安排：ChatGPT 背景語音、Yoga2 前景執行。不得把本機模擬測試當成 iPhone 背景成功。

**目前開發狀態：** FrontendMCP 相容 JavaScript Client、Cloudflare Worker / Durable Objects Relay、獨立 Node.js / SQLite Relay 已實作。八組本機測試及 Cloudflare dry-run 通過，工具僅允許 `get_state`；尚未正式部署、尚未接入 Yoga2、四家原廠訂閱／語音皆未完成驗證。ChatGPT 另需完整外部 OAuth 授權流程。

### 1.5 iPhone 切換 App：背景執行問題（優先驗收）

**結論：不能依賴 Yoga2 在 iOS 暫停後收到並執行即時 MCP。** Cloudflare、ngrok、OpenAI Tunnel 或替換語言皆不能改變 OS 暫停限制。[Apple 背景執行限制](https://developer.apple.com/forums/thread/717396)、[UIKit 背景執行時間](https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time)、[App Store Review 2.5.4](https://developer.apple.com/app-store/review/guidelines/)。

Yoga2 既有的操作方式（ChatGPT 官方支援背景語音，本專案 Relay 尚未完成原廠 MCP 實機驗證）：

```text
同一支 iPhone
  ChatGPT Live（背景：使用原有語音及麥克風）
       ↕ AI 原廠雲端 / MCP Connector
       ↕ MCP Relay Server
  Yoga2（前景：MCPTunnelKit JavaScript Client + Local MCP）
```

1. ChatGPT 設定 → 語音 → 開啟「背景對話」，啟動有權限的原廠 Live 對話。
2. 返回 Yoga2，明確啟用 MCP 並建立連線；Yoga2 保持前景。
3. 直接對仍在背景通話的 ChatGPT 說話，測同一對話的三次 get_state。
4. 驗證原有訂閱、原廠語音及自訂 Connector 權限；若需要畫面核准，依原廠提示處理。

[ChatGPT 官方背景語音說明](https://help.openai.com/en/articles/20001274-chatgpt-voice)；[Claude 官方語音說明](https://support.claude.com/en/articles/11101966-use-voice-mode) 確認支援原廠語音及部分已連接工具，但未明確保證切換 App 後語音持續，此路徑須獨立測試。

**本專案已實作：** 每次 MCP 呼叫前要求 Yoga2 JS 回覆一次性存活挑戰（1.5 秒內）；失敗即返回 503/-32001，不下送工具。呼叫附一次性 lease，Client 超過 2.5 秒或重播時拒絕執行。頁面 hidden/pagehide 立即停止；回前景由宿主明確確認授權後重新 start，不補執行先前指令。

尚待實機驗證：Yoga2 原生宿主前景事件、背景語音中的原廠自訂 MCP；若必須由 **Yoga2 在背景執行**，APNs 靜默推播僅可作最佳努力研究，不保證送達、更不能假設能恢復 WKWebView。普通推播可提示使用者返回 Yoga2；不可使用偽造音訊、VoIP 或定位保活。詳見 [背景驗收與替代方案](relay/README.md#iphone-背景驗收)。

### 1.6 Relay 部署選項（不綁定服務商）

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

這條路徑不需要每個 OS 編譯原生 Tunnel Library，也不需要 Mac 常駐。MCP Relay 只轉送資料；模型推論、登入與語音由原廠 AI App 處理。

### FrontendMCP npm 套件

- [failip/frontendmcp](https://github.com/failip/frontendmcp/tree/788d108f98279e389bb978cea467d5f70c32d7a6)：原始碼與協定審查基準 commit，提供瀏覽器 / Web Worker 的 JavaScript MCP transport，以及 Bun/TypeScript 和 Rust self-host Relay。
- npm Registry 實際查得 `frontendmcp@1.0.5`；[npm 套件](https://www.npmjs.com/package/frontendmcp)。其封裝為 ESM，依賴官方 `@modelcontextprotocol/sdk`，使用 WebSocket、crypto.randomUUID 等 Web API，沒有需於手機執行的 Node.js CLI 或原生二進位。
- npm tarball 實測 8,809 bytes（解壓 27,509 bytes，不含依賴）。使用 esbuild 將該套件和其 server/transport 相依套件打包為瀏覽器 ESM，產物 minified 382,873 bytes、gzip 106,469 bytes；這是本次單獨 bundle 的大小，不是 Yoga2 增量或實際安裝大小。
- 本機測試：實際安裝 npm 1.0.5，使用 Node.js 24 的 WebSocket 與 loopback 測試 Relay，驗證非空 token、MCP initialize、initialized notification、tools/list，以及同一連線三次 fixture `get_state`。新版亦驗證存活確認與過期／重播拒絕。未使用真正 Yoga2 runtime、第三方託管 Relay 或原廠 AI 帳戶。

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

FrontendMCP [PROTOCOL.md](https://github.com/failip/frontendmcp/blob/788d108f98279e389bb978cea467d5f70c32d7a6/PROTOCOL.md) 的 Relay 只有 JSON-RPC body 與 request correlation，未轉送完整 HTTP MCP headers。Yoga2 較新版 MCP 協定需要 protocolVersion、Mcp-Method、Mcp-Name 等 headers；正式 adapter 應驗證並支援相容舊版 initialize 或正確保留新版 metadata，不能宣稱透明轉送任何版本。頁面在換課時重載，必須先定義穩定裝置 ID 與短期會話憑證、連線 teardown、重新連線 backoff、重覆請求防護及逾時未知結果。上游 SDK 的 connect() 表示 socket 開啟和 auth packet 已送出，非伺服器授權完成證明；本專案 Client 會等待 Relay 明確授權回覆。不同 AI 的 JSON-RPC ID 需要隔離，不能把多個 Connector 未經驗證混在同一 request map。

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

- 上游 FrontendMCP SDK 預設授權 token 為空；本專案拒絕空 token，UUID 不可當作授權。要求登入或配對、非空憑證、有效期、撤銷、不同裝置與 Connector 隔離。TLS/WSS 必須驗證憑證。
- 兩個 reference Relay 的 DELETE session 處理未套用與 POST/GET 相同的 Bearer 驗證；WebSocket session 登記也需確認裝置身份。這是正式部署的阻擋項，不使用未修正的 server 承載任何真實 Yoga2 資料。託管版是否使用相同實作未驗證。
- 上游 reference Relay 預設是簡單 Bearer token 驗證，沒有已確認符合 MCP OAuth 2.1 探索、登入、resource audience、短期 access token 和使用者配對功能的完整流程。需補上這一層。避免將 token 放 URL/query、網頁 log 或工具內容。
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

### Claude 原訂閱驗證進度

- **官方資格確認**：Claude 自訂遠端 MCP Connector 適用 Free（1 個）、Pro、Max、Ultra、Team、Enterprise；個人 Pro/Max 文件明確支援固定 API key、Send as Authorization: Bearer。這裡輸入的是 Relay 配對生成的 connectorToken，**不是 Anthropic Platform API Key**；不另外呼叫模型 API。
- **協定實測通過**：官方 MCP JavaScript SDK 1.32.3，以 Streamable HTTP + Bearer 完成 initialize（2025-11-25）、tools/list、同一 SDK Client 的三次 get_state、撤銷後拒絕，使用合成 fixture。這不是 Claude 帳戶、語音或訂閱的實測。
- **新增公開驗收工具**：`npm run fixture:claude`（合成 WSS 裝置，不含真實 Yoga2 資料）、`npm run verify:connector -- --fixture-only`（HTTPS MCP 預檢）。可在任一受信任的測試主機運行，不是 Yoga2 使用者日常須常駐的電腦。
- **真正 Claude 驗收尚未執行**：目前沒有已授權的公開 Relay 部署憑證與可用的 Claude 帳戶操作環境。待開發者部署，再由符合資格的使用者從 Claude 原廠 App 啟用 Connector，實測同一文字／語音對話三次 get_state。合成 fixture 不需要暴露 Yoga2 真實資料。

[Claude 自訂 Connector 官方說明](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)｜[詳細驗收步驟](relay/README.md#claude-原訂閱實際驗收)

### 下一步

優先驗證 Claude 原訂閱 MCP Connector，維持 Yoga2 既有的 ChatGPT 背景 Live + Yoga2 前景操作方式。另測 Claude 切換 App 後語音行為；不可宣稱已解決 Yoga2 背景常駐。

已完成安全 JS Relay Adapter、本機實際 Cloudflare runtime／Node.js／WebSocket MCP 測試，認證及工具 allowlist 兩端檢查，並驗證三次 get_state；尚未使用 Yoga2 真實資料。下一步：由部署方選擇 Cloudflare、Node.js + ngrok 或其他 HTTPS 入口，完成裝置配對 UI、正式限流、安全審查及外部 OAuth 授權伺服器，再實測 Claude 原訂閱與具資格的 ChatGPT Live。ChatGPT resource server 僅完成 JWT 驗證和 Protected Resource Metadata，不是完整 OAuth 登入。Yoga2 宿主配合五平台前景／背景及安全授權驗證。


## 3. 程式碼與驗證

| 路徑 | 功能 |
|---|---|
| `relay/client/frontend-relay.mjs` | 五平台共用 JavaScript Client，無 Node.js 或原生相依 |
| `relay/src/worker.mjs` | 共用安全 Relay 核心／Cloudflare adapter |
| `relay/src/node-server.mjs` | Node.js／SQLite 自架 adapter |
| `relay/src/security.mjs` | 憑證、Origin、OAuth resource 驗證 |
| `relay/test/` | Worker、Node、OAuth、背景生命週期及官方 MCP SDK 測試 |
| `relay/scripts/` | 合成 Claude 測試裝置及 HTTPS MCP 預檢（不呼叫模型 API） |
| `relay/Dockerfile`、`relay/wrangler.jsonc` | 自架或 Cloudflare 部署 |

```sh
cd relay
npm ci
npm test
npx wrangler deploy --dry-run --outdir .wrangler/dry
```

此次未部署公開服務，未使用任何模型 API，亦未驗證 Claude/ChatGPT 原訂閱語音 Session。完整外部 OAuth、實際配對、Yoga2 宿主整合和行動背景限制為下一階段驗收事項。
