# MCPTunnelKit

**多 App、多 MCP Server 的通用 Relay｜跨平台 JavaScript Client｜OAuth｜既有 AI 訂閱優先**

MCPTunnelKit 將 Yoga2 既有的成熟 MCP Relay 抽成獨立服務。Yoga2 是第一個整合對象，不是唯一 App。一個 Relay 可同時服務多個獨立 MCP endpoint；同一 ChatGPT 帳戶在原廠方案及 workspace 權限允許時可新增多個 Connector。不同 AI 也可同時授權同一 MCP endpoint（同一裝置只需一條 WSS；各自持有 OAuth token）。

## 1. 完整架構（在哪裡跑）

```text
手機或其他裝置的 AI 原廠 App
ChatGPT / Claude / Gemini / Grok
原廠登入、原有訂閱、語音與 Cloud Session
                      ↕
               AI 原廠雲端 MCP Clients
          ↙ 個別 HTTPS MCP / OAuth  ↘
      ┌─────────────────────────────────────┐
      │ MCPTunnelKit Relay Server           │
      │ 從 Yoga2 抽出的 Python OAuth 核心   │
      │ 可部署自家主機、Docker、VPS        │
      │ Cloudflare Tunnel / ngrok / 其他 TLS │
      │   /r/yoga2/web/mcp                  │
      │   /r/notes/web/mcp                  │
      │   /r/calendar/web/mcp               │
      └──────┬───────────┬───────────┬──────┘
            WSS          WSS          WSS
              ↕            ↕            ↕
        Yoga2 App       Notes App     Calendar App
         共用 JS          共用 JS        共用 JS
              ↕            ↕            ↕
           Local MCP    Local MCP     Local MCP
```

- **AI 原廠 App / Cloud**：使用者在原廠 App 登入、使用原有訂閱配額與麥克風；模型推論、語音和對話由原廠服務完成。
- **Relay Server**：在開發者選擇的 HTTPS 伺服器／雲端主機部署一次，無需依賴使用者家裡 Mac 常駐；只處理授權與 MCP 轉送，不是 AI 模型服務。
- **MCPTunnelKit JavaScript Client**：直接嵌入各 App（iOS、Android、Windows、macOS、Web），裝置主動建立 WSS，把經授權的 MCP 請求交給本機 dispatcher。現有 App 的 MCP 工具和授權仍由宿主實作。
- **Local MCP Server**：在對應 App 裡真正執行工具。每個 App 可控制一個或多個 MCP instance，一個 Client 物件對一個 instance。不同 App 可以在同一裝置或不同裝置。
- 目標不需要額外 AI App、模型 API key、原生 Tunnel CLI 或 Mac 常駐。伺服器仍需部署，iPhone 背景限制仍適用。

## 2. 多 MCP Server，不將不同 App 混成一個 Connector

一個公開 HTTPS 網域即可（以下是假想例子）：

| MCP instance | Connector MCP URL | OAuth issuer |
|---|---|---|
| Yoga2 | `https://relay.example/r/yoga2/web/mcp` | `https://relay.example/r/yoga2` |
| Notes | `https://relay.example/r/notes/web/mcp` | `https://relay.example/r/notes` |
| Calendar | `https://relay.example/r/calendar/web/mcp` | `https://relay.example/r/calendar` |

ChatGPT 可以在符合帳戶與組織權限時同一對話使用多個獨立 App Connector，甚至同一個 prompt 選擇多個 App（[OpenAI 官方文件](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)）。原廠 Live/Voice、自訂 MCP 的使用資格及個人方案仍要驗證。Claude Free 方案限制一個自訂 Connector，其他方案依原廠權限。

每個 instance 有獨立的 registry ID、配對、OAuth issuer、access/refresh token、裝置 WebSocket、資料目錄、工具 metadata 和撤銷。Yoga2 的 token 不能用於 Notes，也不會因 Notes 關閉而中斷 Yoga2。完整 MCP tool schema、method、header 和結果由相應 App 決定，不把不同 App 的工具合併覆寫。

**ChatGPT 與 Claude 同時登入：**兩家各自完成一次 OAuth 授權，持有不同 access/refresh token，經同一條 App WebSocket 送出請求。HTTPS/WSS 整合測試已驗證模擬兩家同時呼叫同一個 MCP 的工具，無需切換或登出。Relay 不會登入 AI 帳戶，也不串接兩家的聊天 Session。App 若允許兩者寫入同一資料，宿主須處理並行工具及使用者確認；目前換配對 key 會撤銷該 instance 兩家所有授權，不提供單一 AI 的伺服器端撤銷 UI。原廠真實帳戶同時使用、語音與方案仍待驗收。

目前一個 instance 的 JS 路徑服務一個已配對裝置；相同 App 可建立多個不同 instance。原本 Yoga2 Native 路徑（`/r/<id>/mcp`）另行相容、與 JS 的 `/web/mcp` 隔離。不將 registry 管理入口公開；目前最多 64 個管理端靜態 instance、單服務 process，非已完成的多租戶自助 SaaS。使用者或裝置之間須各自配置獨立 instance，不共用憑證。

## 3. 為什麼沿用 Yoga2 原有 Relay

保留原有 `cloud_remote.py` 的功能，不重新發明授權或限制成只有 get_state：

| 項目 | 新架構 |
|---|---|
| OAuth 2.1／PKCE S256 | 沿用，含授權碼、登入碼、access/refresh token 更新與撤銷 |
| MCP 完整轉送 | 沿用既有 legacy 與 newer header（含 server/discover）；原樣交由宿主 dispatcher |
| 手機與 Web 獨立配對 | 沿用原有兩路；新增多 instance 隔離 |
| 離線探索 | 沿用原有 setup metadata 記憶體 cache；不假裝執行離線工具 |
| SDK | 共用 JavaScript Client：配對、登入碼、換 key、期限／重播防護、宿主授權、生命週期 |
| 部署 | 獨立 Python server、Docker，不依賴 Yoga2 report-server、GitHub token、Google Drive 或特定 Mac |

原始來源為 [Yoga2 report-server/cloud_remote.py](https://github.com/WangChengYeh/Yoga2/blob/95c8c34c057e161a3d73ed46f9a1dc708434ac0f/report-server/cloud_remote.py)（MIT 授權）。保留原本 28 項回歸測試；額外加入部署、安全與多 instance 測試。新 Client 保留每次宿主授權及過期／重播檢查，原生相容介面不需改寫 MCP 工具。多路徑 OAuth issuer 的實際 Claude/ChatGPT 相容性仍待真實驗收。新網址需要重新配對及授權，不搬移現役使用者 token。

## 4. 雲端選項：不限於 Cloudflare

| 部署方案 | 現況 |
|---|---|
| Linux / VPS / 自家主機 | Python 標準函式庫服務，可執行 |
| Docker | 提供 Dockerfile，映像尚未在此環境實際建置 |
| ngrok | 可作任意主機 HTTPS/WSS 入口；同網域多 instance 路徑，未公開實測 |
| Cloudflare Tunnel | 可作任意主機 HTTPS/WSS 入口；需固定網域，未公開實測 |
| Caddy/Nginx 或其他反向代理 | 可替換入口，需保留 Host 和 WebSocket，未逐家驗證 |
| OpenAI Secure MCP Tunnel | 原廠選配，實際與共用 Relay 對接仍待驗證；不替代通用 Relay |
| Cloudflare Workers | Python threaded socket server 無法直接部署為 Worker；若需要必須另做 runtime adapter 並完整回歸 OAuth/MCP，不能當成已支援 |

免費方案使用額度、網域、運算及維運成本與 AI 訂閱分開；[ngrok 免費方案](https://ngrok.com/docs/pricing-limits/free-plan-limits)。不自動升級付費方案。

[獨立部署、registry、JavaScript SDK、OAuth 配對說明](relay-oauth/README.md)

## 5. 四大 AI 原訂閱

| AI | 文件確認／目前限制 |
|---|---|
| ChatGPT | 多 App Connector 同一對話可用須符合方案/workspace；完整自訂 MCP 個人訂閱及 iPhone Live 尚未實測 |
| Claude | 自訂遠端 MCP 原廠支援 Free（1 個）、Pro、Max、Ultra、Team、Enterprise；使用 OAuth 沿用既有 Relay，不另呼叫 Anthropic 模型 API；真實帳戶未驗證 |
| Gemini | 自訂 MCP Connected Apps 有方案與區域限制，台灣個人帳戶不宣稱可用 |
| Grok | 自訂 MCP Connector 有 HTTPS 路徑；原廠 OAuth client/redirect、訂閱和行動語音須分別確認；目前抽出核心的 OAuth allowlist 沿用 Claude/ChatGPT/Codex，Gemini/Grok 尚未加入 |

參考：[ChatGPT custom MCP](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)、[Claude custom MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)、[Gemini Connected Apps](https://support.google.com/gemini/answer/17209137)、[Grok Connectors](https://docs.grok.com/grok/connectors)。不呼叫模型 API；原訂閱不可用即直接標示，不另計費補位。

### iPhone 背景

延續原本 Yoga2 使用方式：**ChatGPT 背景語音 + Yoga2 前景操作**。Apple iOS 暫停 App 後，通用 WebSocket 不保證執行；多個 App MCP 不代表同一支 iPhone 的全部 App 都可以同時背景執行。各 endpoint 的裝置是否在線與是否可執行，由宿主生命週期決定。APNs 暫不做。不透過假音訊、位置或 VoIP 保活。Claude 背景語音及原廠自訂 MCP 未驗證；先測真實文字 Connector，再測原廠語音。

## 6. 程式碼與目前進度

| 主要路徑 | 功能 |
|---|---|
| `relay-oauth/cloud_remote.py` | 既有 OAuth/MCP 核心（兼容擴充） |
| `relay-oauth/server.py` / `router.py` | 獨立部署與多 instance 路由 |
| `relay-oauth/client/mcp-relay.mjs` | 五平台共用 JavaScript Client |
| `relay-oauth/manage.py` / `registry.example.json` | 管理端配對與不同 App 設定 |
| `relay-oauth/Dockerfile` | 容器部署 |
| `relay-oauth/test_*.py` / `client/*.test.mjs` | 原有回歸、部署、多 MCP 隔離及 JS Client 測試 |

```sh
cd relay-oauth
python -m unittest discover -s . -p 'test_*.py'
npm ci
npm test
```

現行：本機移植與整合測試通過（35 個 Python 測試含原有 28 項；4 個 JavaScript 測試，含 1 個真實 HTTPS/WSS 端到端測試）。端到端測試使用 Python Relay、正式 JavaScript Client、MCP TypeScript SDK、兩個合成 App 和模擬 Claude/ChatGPT OAuth 身分，驗證同一 ChatGPT 身分連兩個獨立 MCP、Claude 和 ChatGPT 並行呼叫 Yoga2 fixture、PKCE、跨 instance 隔離、token refresh、換 key 撤銷及離線拒絕。測試使用本機自簽憑證並限定測試程序信任，沒有停用 TLS 驗證。**尚未部署、未接入 Yoga2 現役 App、未在真實 Claude 或 ChatGPT 帳戶驗證多 Connector／原訂閱／語音。** 原有 Yoga2 服務不變。先用合成資料驗證，不暴露真實工具資料。舊 `relay/` FrontendMCP Bearer 原型保留作實驗基準，並非取代既有完整 OAuth 的正式路徑。
