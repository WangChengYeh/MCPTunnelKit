# MCPTunnelKit OAuth Relay：獨立部署和多 MCP

從 Yoga2 的既有 OAuth／MCP Relay 抽出而來，保留原始標準函式庫 Python 核心、限流、配對、OAuth、轉送與回歸測試。MIT 授權見 LICENSE-Yoga2。來源：[Yoga2 cloud_remote.py](https://github.com/WangChengYeh/Yoga2/blob/95c8c34c057e161a3d73ed46f9a1dc708434ac0f/report-server/cloud_remote.py)（原始 blob 3e2bab585fdee4941e782fcf8bb9c4e37184da44）、limits.py、server.py 的 Host 連線防護及 test_cloud_remote.py。沒有移植 Yoga2 的報告、Google Drive、GitHub token、Mac LaunchAgent 或衣服／建築服務。原本 Yoga2 主機現役服務不變。

## 測試

需要 Python 3.12、Node.js 24.24 或更新的 24.x 及 OpenSSL CLI（測試時產生一次性 TLS 憑證）。伺服器不需要 npm 或第三方 Python 套件。

```sh
cd relay-oauth
python -m unittest discover -s . -p 'test_*.py'
npm ci
npm test
```

35 個 Python 回歸／安全測試與 4 個 JavaScript 測試通過。整合測試使用真正 HTTPS/WSS、正式 JS Client、MCP SDK 及兩個合成 App，不連原廠帳戶。驗證 ChatGPT 身分同時授權兩個 MCP、ChatGPT/Claude 身分同時授權並並行呼叫同一個 MCP、OAuth PKCE、跨 instance 隔離、refresh、離線與換 key。重新配對後，舊 access token 以及舊 socket 不得轉送到新裝置；已送達宿主的工具無法事後撤銷。

## 同一 Relay、多個 MCP

registry.example.json 是管理端登錄檔範例。每個 instance 有唯一 id、App 名稱、明確資料授權說明和允許的 WebView / Web Origins。id 只是路由，**不是授權憑證**。一個 instance 對應一個配對的 JS 裝置（以及可獨立配對的原本 Native 路徑）；同 App 若有多個 MCP server，可各自配置不同 instance。多人使用須給各人獨立 instance 或獨立部署，不是已完成的自助 SaaS。

設定環境變數：MCPTUNNEL_PUBLIC_ORIGIN 為固定 HTTPS origin，例如 https://relay.example；MCPTUNNEL_DATA_DIR 為只允許服務使用者讀寫的持久目錄；MCPTUNNEL_REGISTRY 為管理端設定檔的路徑。範例不是實際服務網址。使用自己的 registry，不把憑證置於其中。

```sh
export MCPTUNNEL_PUBLIC_ORIGIN=https://relay.example
export MCPTUNNEL_DATA_DIR="$HOME/.mcptunnelkit"
export MCPTUNNEL_REGISTRY="$PWD/registry.example.json"
python server.py                         # 127.0.0.1:8080，待 HTTPS ingress
# 另一個安全管理 shell（同樣的環境變數，與服務同一使用者）
python manage.py --instance yoga2 on
python manage.py --instance yoga2 pair
python manage.py --instance my-notes on
python manage.py --instance my-notes pair
```

- Yoga2：`https://relay.example/r/yoga2/web/mcp`
- My Notes：`https://relay.example/r/my-notes/web/mcp`

兩個 URL 分別註冊到 ChatGPT（或 Claude）為兩個 Connector。ChatGPT 與 Claude 也可以分別授權同一 URL：每家取得自己的 OAuth token，App 只需一條 WebSocket。換配對 key 撤銷此 instance 的所有 AI 授權；不會撤銷另一路徑。一個 App 也可在同一 Relay 使用多個 MCP instance。每個 URL 對應獨立授權、配對碼、OAuth issuer、access/refresh token、工具 metadata、WebSocket 及撤銷。支援標準路徑形式的 OAuth resource/issuer discovery；真正原廠 Connector 對 path-scoped issuer 的相容性仍需實測。注意原廠方案的 Connector 數量及 workspace 政策（Claude Free 僅一個自訂 Connector）。

原先 Yoga2 Native 協定對應 `/r/<id>/mcp` 與 `/r/<id>/api/remote/phone`，以 `--side native` 管理；此前端仍需修改原固定 host 才可接入。原來根路徑模式可省略 registry 並使用 `python cloud_remote.py on/pair`（JS 路徑用 web-on/web-pair，明確配置 MCPTUNNEL_WEB_ORIGINS）。不要同時把同一個 MCP 公開成兩個無關授權入口。

## JavaScript Client：宿主內執行，不需要 Python/Node.js 在手機

```js
import {createMcpRelayClient} from './client/mcp-relay.mjs';
const client = createMcpRelayClient({
  relayBase: 'https://relay.example/r/yoga2',
  authorized: () => appUserEnabled && document.visibilityState === 'visible',
  // 必須由宿主判斷每次 MCP method/tool 及敏感資料權限；不使用一律 true。
  authorizeRequest: request => existingAppPermissionCheck(request),
  dispatcher: request => window.__yoga2Remote.handle(request)
});
// 以下由明確的使用者操作驅動；key 由宿主安全儲存，依 instance 隔離
const key = await client.pair(userEnteredPairingCode);
await client.start(key);
const {code, lasts} = await client.requestLoginCode(); // 僅顯示給使用者
// 使用者登入原廠 Connector 的 OAuth 授權頁面，輸入該 code。
// 使用者撤銷、宿主非 active、換頁或登出：
client.stop();
```

每個 MCP endpoint 建立一個 Client 物件，不能共用配對 key。既有 Yoga2 dispatcher、工具 schema 與資料授權邏輯由 Yoga2 宿主負責，本函式庫不改寫其工具。Client 轉送原 MCP headers，檢查一次性 request ID、期限與宿主授權，拒絕過期／重播，不自動執行。新 JavaScript Client 已用真正 Python Relay、HTTPS/WSS 和 MCP SDK 通過本機端到端測試，尚未接入 Yoga2 或五平台真實 WebView。前一個 FrontendMCP 原型的額外逐請求存活 challenge 未移植至現有線路，這版使用 deadline 與生命週期停用；不可將兩版的測試混稱。

## 雲端部署：不綁服務商

同一套 Python 服務可部署在 Linux VM、支援常駐 WebSocket 及持久磁碟的容器平台，或自架主機。ngrok、Cloudflare Tunnel、Caddy、Nginx 都只是 HTTPS 入口。**Cloudflare Workers 不能直接執行這個使用 socket/thread/filesystem 的 Python HTTP Server**；如需 Worker 專用 runtime，需獨立移植並通過所有 OAuth 回歸測試。本次不宣稱已實現。

容器例：

```sh
docker build -t mcptunnelkit-oauth .
docker volume create mcptunnelkit-data
docker run -d --name mcptunnelkit -p 127.0.0.1:8080:8080 \
  -e MCPTUNNEL_PUBLIC_ORIGIN=https://relay.example \
  -e MCPTUNNEL_REGISTRY=/config/registry.json \
  -v mcptunnelkit-data:/data \
  -v "$PWD/registry.example.json:/config/registry.json:ro" \
  mcptunnelkit-oauth
docker exec mcptunnelkit python manage.py --instance yoga2 on
docker exec mcptunnelkit python manage.py --instance yoga2 pair
```

在主機上部署ngrok 或 Cloudflare Tunnel，將固定 HTTPS origin 指向 127.0.0.1:8080；反向代理需保留原 Host 和 WebSocket Upgrade，關閉 OAuth query、header、body 及 MCP payload 記錄。ngrok 免費 dev domain 可透過不同 URL path 提供多個 MCP，不需要每個 App 一個網域，但原廠 Connector／free interstitial、流量與帳戶限制須實測。不使用不穩定的臨時 URL 作為 OAuth issuer。

預設忽略所有 forwarded IP header，僅使用 peer 做限流。若入口具備覆寫相應 header 的可信 proxy，可顯式配置 MCPTUNNEL_PROXY_MODE（ngrok、cloudflare、forwarded）與 MCPTUNNEL_PROXY_PEERS（信任的反代 IP/CIDR，例如只在本機 agent 專用的 127.0.0.1/32）；不要信任所有來源，不要把內部 HTTP port 對外公開。手動 CLI 只在可信管理端執行，持久 volume 權限及備份要保護。

此版本每個服務單 process、每個 registry 上限 64 個 instance／每個路徑一個裝置，未支援橫向多副本、動態 SaaS 註冊、共用 OAuth session 儲存或全域跨程序限流。registry 不可公開、App 身分和資料授權設定須由部署者維護。

## 原廠實際驗收清單（尚未完成）

1. 以合成只讀 MCP 部署到已授權的固定公開 HTTPS 網域，確認原廠 Connector 能讀到 OAuth discovery。
2. 在同一 ChatGPT 帳戶登錄 Yoga 與 Notes 兩個 Connector，分別 OAuth 登入、列出並呼叫各自工具。
3. Claude 登錄相同 Yoga MCP URL，完成獨立 OAuth；兩個原廠帳戶同時呼叫該 MCP，確認無須切換登入、無串 App。
4. 使用者自行確認各原廠訂閱方案與語音模式可用，沒有額外模型 API 帳單。
5. 經安全驗收後才接 Yoga2 真實資料；iPhone 實測 Yoga2 前景、原廠語音與切換 App 後的行為。

## iOS 與原有訂閱

- 維持原來 Yoga2 前景 + ChatGPT 背景語音的方式；APNs 暫不實作，iOS 暫停後不能保證 MCP 即時執行。
- 只連原廠 AI 的 MCP Connector，不呼叫付費模型 API；原訂閱不允許的能力明列不支援。即使多個 MCP 可以註冊到同個 ChatGPT，Live 及個人訂閱資格需驗證。
- 不把原本的私人配對、access 或 refresh token 複製到新 URL；每個新 issuer 必須重新配對、登入。不要切換正在工作的 Yoga2 直到原廠端完整驗收。
- Relay 能讀到轉送的 MCP 內容；正式上線需要可信部署、明確同意與工具約束、獨立安全審查及用合成資料測試。不要直接公開真實 Yoga2 資料。
