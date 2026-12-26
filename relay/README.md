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
await tunnel.start(); // Relay 授權確認後才成功
// 使用者停用、登出、離開頁面或撤回授權
tunnel.stop();
```

Yoga2 宿主須安全地提供 profile、顯示連線狀態、綁定生命週期、驗證每次授權；Web 版須自行建立授權 dispatcher。不可自動重播逾時呼叫，不背景強制常駐。iOS 切換 AI App 後 WebView 可能暫停，因此同一手機的使用方式需要實測；不能保證一邊在原廠 App 語音一邊執行背景 Yoga2。

目前僅允許 legacy JSON MCP initialize、ping、tools/list、tools/call（get_state）、initialized notification；不支援 SSE-only、全套新版 MCP header、任意工具、背景保活或多個並行請求。即使唯讀 get_state 也可能含個人資料，需明確同意。Relay 可讀取 MCP 內容，沒有端到端加密宣稱；部署方及 TLS 入口須可信任，正式上線還需限流、憑證安全儲存、完整配對流程、資料保留與獨立安全審查。
