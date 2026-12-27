# MCPTunnelKit JavaScript Relay

同一組瀏覽器 JavaScript Client 和具 FrontendMCP wire 相容性的 Relay 核心，提供 Cloudflare 與 Node.js 兩個可替換後端。ngrok 可作 Node.js 的 HTTPS/WSS 入口，而非必須的依賴；OpenAI 官方 Secure MCP Tunnel 是另一個選配入口（與共用 Relay 的實際對接仍待驗證）。

## 本機測試

需要 Node.js 24。於本目錄執行：

```sh
npm ci
npm test
npx wrangler deploy --dry-run --outdir .wrangler/dry
```

測試使用 fixture 資料，不呼叫任何模型 API。正式部署、AI 訂閱及手機實機尚未驗收。

## 部署方式（擇一）

設定 `ADMIN_TOKEN` 為自產且保密的 64 字元小寫十六進位隨機值（例如 openssl rand -hex 32），`PUBLIC_ORIGIN` 為實際公開 HTTPS origin（無尾端斜線）。不提交憑證、不開啟 HTTP body / Authorization 日誌。

### Cloudflare Workers 免費方案

使用 SQLite-backed Durable Objects，每一裝置隔離。確認 Free 方案及額度，不自動升級。需先有自己的 Cloudflare 帳戶及部署權限。

```sh
npx wrangler login
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put PUBLIC_ORIGIN
npm run deploy
```

若 workers.dev 網址尚未確定，先部署未配置（拒絕所有連線）的 Worker，再設定 secrets 為實際網址。不要先接入真實裝置。

### Node.js / Docker / 自有 VPS

同一 Relay 核心，SQLite 只存憑證 hash 和設定。單一 process，未支援多副本；確保持久磁碟、備份、存取權限與 HTTPS 反向代理。預設綁 127.0.0.1:8080：

```sh
# 透過安全的環境變數配置 ADMIN_TOKEN、PUBLIC_ORIGIN
npm start
# 或打包單一 container
docker build -t mcptunnelkit-relay .
```

Docker 以 node（非 root）使用者執行，需要可寫入的 /app/data 持久磁碟；公開 TLS 由 Caddy、Nginx、ngrok 或其他受信任入口處理，必須支援 WebSocket Upgrade。不可直接公開未加密 HTTP。可部署於任何支援長時間 WebSocket 和持久儲存的主機，未逐一驗證各家雲端。

### ngrok（選用 HTTPS 入口）

於 Relay 所在主機設定自己的 ngrok 帳戶及 agent 憑證，再執行 `ngrok http 8080 --inspect=false`。將 Relay 的 PUBLIC_ORIGIN 設為帳戶分配的 HTTPS dev domain。AI 使用該網域的 /mcp/{deviceId}，Yoga2 使用該網域的 WSS /mcp/ws/{deviceId}。關閉 ngrok 流量檢查與 payload 記錄，保留 Relay 本身的全部授權。確認免費網頁提示不會干擾 AI Connector／WebSocket；不能要求原廠客戶端自行加跳過提示 header。

[ngrok 免費方案](https://ngrok.com/docs/pricing-limits/free-plan-limits)：一個固定 dev domain、最多 3 個在線 endpoints、每月 20,000 HTTP requests、1 GB 傳輸量。使用限制及免費提示以官方最新文件為準。尚未透過公開 ngrok 實測。此方式需 Relay 主機常駐；不需要 Yoga2 使用者的 Mac 常駐。

## 裝置與 Connector 配對（驗證環境）

由可信管理端呼叫 `POST /admin/devices/{UUID}`（Authorization: Bearer 管理憑證、JSON body），UUID 不是秘密：

```json
{"provider":"claude","origin":"https://example.com","ttlHours":24,"allowedTools":["get_state"]}
```

origin 為 Yoga2 WebView / Web 實際的 Origin（不是 Relay 網域），每個裝置／Connector 配對使用不同 UUID。回傳一次性顯示的 deviceToken 與 connectorToken（Claude）；將前者交給已授權裝置，後者只設定在 Claude Connector 的固定 Authorization: Bearer header，不交給 Yoga2 JS。憑證有效期 1–168 小時，重新配對會撤銷原憑證；`DELETE /admin/devices/{UUID}` 撤銷且中斷 socket。管理端尚未實作產品級登入與配對 UI。

ChatGPT 使用 provider: chatgpt、oauthSubject 對應可信 OAuth 帳戶。額外配置 OAUTH_ISSUER、OAUTH_JWKS_URL；Relay 驗證簽章、issuer、audience（完整 MCP resource URL）、subject、mcp:tools scope 與短期 expiry，並提供 OAuth Protected Resource Metadata。外部授權伺服器須另行完成相容 ChatGPT 的 OAuth 探索、PKCE、client registration、資源及使用者授權，不能用固定 token 冒充 OAuth，不可用未完成 OAuth 的環境公開真實資料。此處只實作 resource server，未提供完整 OAuth 登入伺服器。

## Yoga2 JavaScript 對接

沿用既有 MCP dispatcher，不複製工具實作。以下為宿主整合規格，非 Yoga2 已完成的功能：

```js
import {createFrontendRelay} from './client/frontend-relay.mjs';
const tunnel = createFrontendRelay({
  websocketUrl: profile.websocketUrl, // wss://<relay>/mcp/ws/<deviceId>
  deviceToken: profile.deviceToken,
  authorized: () => userExplicitlyEnabled && !document.hidden,
  dispatcher: request => window.__yoga2Remote.handle(request)
});
await tunnel.start(); // Relay 授權確認後才成功；回前景時由宿主確認授權再 start
// 使用者停用、登出、離開頁面或撤回授權
tunnel.stop();
```

Yoga2 宿主須安全地提供 profile、顯示連線狀態、綁定生命週期、驗證每次授權；Web 版須自行建立授權 dispatcher。不可自動重播逾時呼叫，不背景強制常駐。iOS 切換 AI App 後 WebView 可能暫停，因此同一手機的使用方式需要實測；不能保證一邊在原廠 App 語音一邊執行背景 Yoga2。

目前僅允許 legacy JSON MCP initialize、ping、tools/list、tools/call（get_state）、initialized notification；不支援 SSE-only、全套新版 MCP header、任意工具、背景保活或多個並行請求。即使唯讀 get_state 也可能含個人資料，需明確同意。Relay 可讀取 MCP 內容，沒有端到端加密宣稱；部署方及 TLS 入口須可信任，正式上線還需限流、憑證安全儲存、完整配對流程、資料保留與獨立安全審查。


## iPhone 背景驗收

### 已實作的協定與限制

- Client 透過第一個已驗證的 auth packet 宣告 leaseV1；每次 Relay 轉送要求前，用保留的 000 control frame 傳送一次性 nonce，由同一 WebSocket 的 JS 回覆。1.5 秒沒有有效回覆，關閉 socket，回傳 HTTP 503 / JSON-RPC -32001，不發送工具。
- 真正要求含內部 nonce，JS 檢查與上一個 challenge 相符、尚未使用、距本機收到 probe 不超過 2.5 秒；在 dispatcher 之前移除內部欄位。逾時、重播拒絕，終止連線。已送出的工具若中途掉線，仍只能回報結果未知，不自動重試。
- 頁面 visibilitychange 轉為 hidden 或 pagehide 即停止；重新出現不自動復活。iOS 宿主仍須在 scene/app 進入非 active 時同步撤銷 authorized，並在回前景、確認使用者同意後呼叫 start。這不是保持 WebView 存活的手段。
- 上游未實作 lease 的 npm Client 在正式環境拒絕；僅為既有 wire 相容測試同時設定 ALLOW_LEGACY_FIXTURE=1 與 provision allowLegacyFixture=true。正式環境不得開啟。
- 1.5 秒與 2.5 秒為本地原型安全門檻，需依真實手機網路量測再調整；可能因網路延遲或低電量誤判離線。不是即時性 SLA。

### 實機測試規格（Yoga2 宿主負責）

使用真實 iPhone、正式或 Release build，不連 Xcode debugger（避免影響 suspension）。只用唯讀 fixture/get_state，不用私人資料及敏感工具。

| 測試 | 觀察 |
|---|---|
| Yoga2 前景，測試 Connector 連續三次 | 取得三個新結果，確認實際 dispatcher 執行 |
| Yoga2 → ChatGPT / Claude 切換後，等待 5、30、60、180 秒再打 MCP | 記錄是否收到、probe 是否 ACK、是否回 503、JS 是否執行；預期被暫停時不執行，沒有背景成功承諾 |
| iPhone 鎖屏、低電量、切 Wi-Fi/行動網路、App 強制關閉 | 記錄離線或逾時結果；禁止舊命令補執行 |
| 返回 Yoga2，確認授權後重啟 WSS | 新請求可執行，舊請求不能重播；撤銷時所有憑證停用 |
| ChatGPT 開啟背景對話 → Live → 返回 Yoga2 前景 | 使用同一語音 Cloud Session，三次 get_state，驗證原廠訂閱、背景麥克風、原廠 MCP 呼叫與返回結果 |
| Claude 語音 → 返回 Yoga2 前景 | 先確認 Claude 語音／麥克風確實繼續；若停止，標記此方案不支援，再獨立驗證訂閱及 MCP |

Apple 官方：iOS 會暫停一般背景程序；[APNs 背景推播](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app) 是低優先權、交付不保證，可能被限流；即使成功喚醒，也只有有限時間，不代表 WKWebView 能執行。要研究 APNs 需由 Yoga2 宿主提供合法的 APNs capability、原生可執行的唯讀 handler 及部署憑證，實作授權、短期請求、撤銷和逾時，不在本次純 JavaScript 原型內。可使用使用者可見通知提示返回 Yoga2 後發出新請求，但不可把通知當作已執行 MCP。不得透過假音訊、定位或 VoIP 保活。

八組本機測試已通過，含真實 workerd、Node portable Relay、模擬 socket 不回 ACK、hidden/pagehide、2.5 秒過期與重播。尚未取得 iPhone、正式 Connector 或 APNs 的真實驗收結果。


## Claude 原訂閱實際驗收

原廠文件：[Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) 明確支援個人 Pro/Max 自訂 Connector 固定認證（API key → Authorization: Bearer），Free 可新增一個自訂 Connector；其他方案依帳戶實際權限。認證欄的 key 是我們 Relay 發出的獨立 connectorToken，**不是 Claude/Anthropic 的模型 API key**。

### 第一階段：只用合成資料

先選擇一個受信任的公開 Relay（Cloudflare、Node 自架、Node + ngrok 任一），確定 HTTPS/WSS 能與 Claude 雲端連線。管理端以 provider=claude 建立獨立一次性測試配對，allowedTools 只有 get_state、ttlHours 1，origin 使用測試值 https://fixture.example。不要使用真實 Yoga2 裝置或資料。

在受信任的測試主機執行（token 透過安全環境變數傳入，勿貼到聊天、命令歷史或 log）：

```sh
cd relay
npm ci
# MCP_FIXTURE_WSS = wss://<relay>/mcp/ws/<uuid>
# MCP_FIXTURE_ORIGIN = https://fixture.example
# MCP_FIXTURE_DEVICE_TOKEN = 配對回傳的 deviceToken
npm run fixture:claude
```

另開安全測試環境，使用相同 UUID 的 HTTPS MCP URL 與 connectorToken（非 deviceToken）：

```sh
# MCP_VERIFY_URL = https://<relay>/mcp/<uuid>
# MCP_VERIFY_TOKEN = 配對回傳的 connectorToken
npm run verify:connector -- --fixture-only
```

此 CLI 僅接受 HTTPS、固定格式的 MCP URL、Relay token，確認唯一 get_state 是 synthetic fixture，再驗證三次遞增結果；不印 token 或實際資料。不呼叫 Claude 模型 API。CLI 診斷只是遠端協定預檢，並非 Claude 原訂閱驗收。

### 第二階段：真實 Claude 原廠 Connector

1. 保持合成測試裝置 WSS 已連線。在已登入原訂閱帳戶的 Claude 連接器頁，選擇新增自訂 Web Connector，輸入完整 https://<relay>/mcp/<uuid>。
2. Sign-in method 選 API key，Send as 選 Authorization: Bearer，只在原廠安全欄位輸入該配對的 connectorToken。不要貼入裝置或管理 token。
3. 在同一原廠文字對話啟用 Connector 並要求呼叫 get_state 三次，每次等回覆再發出下一次。確認每次真的取得新 synthetic fixture counter，而非 Claude 推測。
4. 在同一原廠行動語音對話重複，記錄方案、App 版本、Connector 是否可選用、三次工具結果與是否使用該訂閱；沒有付費模型 API。
5. 完成即撤銷測試配對、關閉 fixture 及刪除測試 Connector。只記錄通過／失敗，不記錄憑證或私人對話。

### 第三階段：Yoga2 實機

由 Yoga2 宿主接入具 leaseV1 的 JavaScript Client，對有資格的 Claude Connector 重新配對。先驗證文字，再驗證語音；若要在同一手機同時操作，須確認 Claude 是否能像既有 ChatGPT 背景語音一樣在 Yoga2 前景期間持續聆聽和使用自訂 Connector。若做不到，明列不支援，不用 APNs 或付費 API 補位。Yoga2 真實 get_state 可能包含私人資料，僅在使用者明確同意才開放。

**目前：**官方 MCP SDK 1.32.3 本機通過 Bearer、2025-11-25 初始化、tool list、連續三次呼叫及撤銷；八組本機測試通過。新增 fixture 與 HTTPS 預檢腳本。尚無公開 Relay／真實 Claude Connectors／訂閱／語音測試結果。公開部署需要開發者帳戶與憑證，不應把模型 API key 當成替代方案。
