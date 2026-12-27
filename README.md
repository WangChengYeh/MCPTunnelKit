# MCPTunnelKit

讓使用者用自己的 Claude、ChatGPT、Codex，操作自己手機上的 App。

手機不能讓外面的人直接連進來，所以中間要有一個中轉站（relay）：App 自己打電話出去、留在線上；AI 問 relay，relay 轉給 App，再把回答帶回去。**模型和語音都是原廠的，用使用者原本的帳戶；這裡不呼叫任何模型，也不需要模型的 API key。**

```text
Claude / ChatGPT / Codex  ──https /mcp──▶  relay  ◀──WebSocket──  App 裡的 MCP
                                登入：App 上看到的 8 個字登入碼；自己裝的 relay 也可以在手機上按一下
```

## 三種，使用者自己選

| | 雲端中轉站（Cloudflare） | 個人中轉站（自己裝） | OpenAI 的通道 |
|---|---|---|---|
| 誰架 | App 的開發者 | 使用者，裝在自己的電腦 | OpenAI，用使用者自己的帳戶 |
| 使用者要做什麼 | 打開就好 | 點兩下安裝、給它一個網址、配對一次 | 開通道、填 key |
| 能接哪些 AI | Claude、ChatGPT、Codex、Claude Code、Gemini CLI、VS Code、Cursor | 一樣 | 只有 OpenAI 的 |
| 電腦要開著 | 不用 | 要 | 不用 |
| 內容經過誰 | 開發者的 Cloudflare | 自己的電腦，和給網址的那一家（例如 ngrok） | OpenAI |
| 程式 | `relay/cloudflare/` | `relay/self/` | `mobile/`、`native/`、`javascript/` |

前兩種是**同一個核心**：`relay/core.mjs`，只用網頁標準，登入、轉送、期限都在裡面。大家同一個網址，登入碼決定是哪一支手機。

## 放了什麼

| 路徑 | |
|---|---|
| `relay/core.mjs` | 核心 |
| `relay/cloudflare/` | 在 Cloudflare 上的家：一支手機一個 Durable Object，沒人問的時候睡著，不算錢 |
| `relay/self/` | 在自己電腦上的家：個人中轉站：一個檔案，附設定頁；Mac、Windows、Linux 登入後自動啟動，能一鍵移除 |
| `relay/client/mcp-relay.mjs` | App 的那一端（網頁、WebView）：配對、重連、期限、每件事先問 App 准不准 |
| `relay/client/ways.mjs` | 三種放在一起：使用者選一種，前一種先關掉 |
| `mobile/`、`native/`、`javascript/` | OpenAI 通道的那一種，`docs/OPENAI.md` 寫怎麼接 |
| `docs/PROTOCOL.md` | 要用 Swift、Kotlin 自己寫那一端的人看這份 |
| `docs/SAFETY.md` | 網址是別人給的會怎樣，兩家商店怎麼規定 |
| `relay/products/` | 每個 App 的名字和同意畫面的字 |
| `experiments/in-app/` | 實驗：relay 放進手機 App 裡。結論是不放進產品，原因寫在裡面 |
| `docs/YOGA_3D_CITY.md` | Yoga 3D City 那一邊要接的 |
| `docs/INSTALL.md` | 個人中轉站的安裝說明，給一般人看，中文和英文 |
| `docs/RELEASE.md` | 發布下載包的順序，Mac 的簽名和公證 |
| `docs/CLOUDFLARE.md` | 放上 Cloudflare 的順序、檢查和費用 |
| `relay-oauth/` | 原本的 Python 版，Yoga 3D City 的主機還在用同一份。新的功能不加在這裡 |

一個 relay 服務一個 App（很多支手機）；另一個 App 就再放一個。要一個主機服務很多個 App，`relay-oauth/` 有登記表的做法。

## 自己試

要 Node 22.19 以上，都在 `relay/` 裡執行。

```sh
cd relay
npm ci
npm test                          # 對兩個家問同一批問題，全部是假資料
npm run relay                     # 打開它印出來的設定頁，整串網址都要（只有這台電腦打得開）
```

不用設定頁，前面自己有 https 網址：

```sh
node self/main.mjs run --at https://relay.example.com --pair
```

包成別人下載就能打開的一個檔案，不用裝 Node 或 ngrok：

```sh
node scripts/pack.mjs --product products/yoga-3d-city.json                          # 這台電腦用的
node scripts/pack.mjs --product products/yoga-3d-city.json --os linux --arch arm64  # mac、windows、linux；arm64、x64
node scripts/try.mjs 包好的程式 --product products/yoga-3d-city.json                 # 在這台電腦上裝、弄倒、再開、換新、移除，不留東西
```

哪一台電腦都包得出來，但 Windows 的圖示要在 Windows 上包，Mac 的簽名要在 Mac 上做；Mac 給別人用的還要 Apple 開發者帳戶，再跑 `scripts/notarize-mac.sh`。給一般人看的安裝說明在 [docs/INSTALL.md](docs/INSTALL.md)，下載在 [這裡](https://github.com/WangChengYeh/MCPTunnelKit/releases/latest)（Windows 和 Linux；Mac 之後補上）。

放上 Cloudflare：

```sh
node scripts/cloud-config.mjs products/yoga-3d-city.json --enrol open
# 它會印出要執行的那一行；那一行才會真的放上去
```

`--enrol closed` 時，只有知道邀請碼的 App 拿得到 key，先給自己人試用這個。設定邀請碼的那一行也會印出來。放好之後用 `node scripts/check-live.mjs https://網址` 檢查，從外面走完一整趟，全部是假資料。帳戶、順序、哪些會花錢在 `docs/CLOUDFLARE.md`。

## App 怎麼接

```js
import { createRelayClient, readInvitation } from './relay/client/mcp-relay.mjs';

const line = createRelayClient({
  at: 'https://relay.example.com',              // 自己裝的：readInvitation(貼上的字).origin
  key: await safe.get('relay.example.com'),     // 一個網址一把
  keep: (key) => safe.set('relay.example.com', key),
  authorized: () => settings.aiMayWork,         // 使用者現在有沒有打開
  authorizeRequest: ({ rpc }) => rpc.params?.name !== 'camera_picture' || settings.camera || '使用者沒有開放相機畫面。',
  dispatcher: (request) => app.mcp(request),    // App 原本的 MCP
  onState: draw,
});
if (!line.state().paired) await line.enrol();   // 只有第一次。自己裝的用 line.pair(配對碼)
await line.on();
const { code } = await line.code();             // 給使用者看，讓他輸入到登入頁
```

網頁當 App 的那一端時，relay 要先認得那個網頁的來源，不然瀏覽器連不進去：寫在 `products/` 裡的 `webOrigins`；自己試的時候用環境變數 `MCP_RELAY_WEB_ORIGINS=http://localhost:5173`。原生 App 不用。

`authorizeRequest` 回傳一句話，AI 就會照那一句告訴使用者為什麼不行。

## 已經試過什麼

假資料、在這裡的測試機上：兩個家的登入、轉送、重連、睡著再醒、連續五千次提問、網址打錯、陌生人猜碼，和 MCP 官方的 client 自己走完登入。包好的程式在 Linux 上問過同一批問題。OpenAI 的通道用它自己的程式庫，對著這台機器上的假雲端走完一趟。

個人中轉站的下載包，在 GitHub 的 Windows、Linux、Mac 電腦上真的裝、弄倒、換新、移除過，不留東西；真的 Claude 帳戶經過 Cloudflare 的中轉站操作過一支 iPhone。

還沒試過：真的 ChatGPT 帳戶、真的 ngrok 帳戶、OpenAI 真的通道、真的 Android 手機。

## 知道的限制

- iPhone 的 App 離開畫面，線就斷；回來會自己接上，AI 不用重新登入。
- ngrok 免費方案每月 20,000 次、1 GB，第一次打開登入頁會先看到 ngrok 的提醒頁（2026-12-27 查的）。一直問「有沒有新的」的 AI 會用得很快。
- 個人中轉站，電腦睡著時連不到。
- 登入頁和設定頁照瀏覽器的語言，只有中文和英文。
