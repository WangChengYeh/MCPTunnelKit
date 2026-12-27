# Yoga 3D City 要接的

這份給改 Yoga2 的人。這裡的程式已經合併；Yoga2 那邊一步一步接，**每一步都能單獨上**。送審的第一版不動，商店版裡沒有雲端這條路；下面的都給第二版。

## 選單

「AI 模式」→「讓 Claude 或 ChatGPT 操作（MCP）」→ 三選一：

| 名字 | 使用者看到的一句話 | 打開前的同意畫面要寫 |
|---|---|---|
| 雲端（預設） | 不用電腦，打開就能用 | 內容會經過開發者在 Cloudflare 的中轉站，不會存；再交給你選的 AI |
| 自己裝的 relay | 在自己的電腦裝，內容不經過開發者 | 架這個網址的人看得到相機畫面和你說的話，也能操作這個 App。只填你自己電腦上看到的網址 |
| OpenAI 的通道 | 用自己的 OpenAI 帳戶，只能接 ChatGPT 和 Codex，要方案支援 | 內容交給 OpenAI |

換一種之前，前一種要真的關掉。規則在 `relay/client/ways.mjs`，測試在 `relay/test/ways.test.mjs`。

## 1. 先改現在的線（跟哪一種都有關）

`ios/Yoga2/CloudLink.swift`：

- 收到 `{ "refused": "moved" }` 就關掉，不要重連。現在沒有看這一句，兩支手機用同一把 key 時會一直互搶。
- 收到 `{ "refused": "key" }` 就丟掉 key，跟 401 一樣。
- 不准、太忙、頁面沒有 MCP 時，回 MCP 形狀的原因（`docs/PROTOCOL.md` 第 3 節）。現在一律回 503，AI 聽到的是「正在載入」，會一直重試。
- 做到時間到了還沒做完，就不要再回答，讓 relay 說「事情可能已經做了」。回「出錯了」，AI 會再做一次。
- 收到新 key，存好後送 `{ "do": "has-key" }`。舊主機會不理它，沒有壞處。

`src/flow/remote-events.js` 的 `NEXT_MS = 3000`：經過 relay 時改成 15000 以上。三秒一次、三種事件，一小時是 3,600 次；ngrok 免費方案一個月 20,000 次，不到六小時就用完，Cloudflare 也是照次數算錢。

## 2. 雲端

- 網址寫死在 App 裡，跟現在的 `CloudLink.base` 一樣；測試時指到這台電腦上的（下面）。
- 沒有 key 時 `POST /api/remote/enrol`，`{ "name": "iPhone" }`，存下 `key`。不用配對碼。
- 其他跟現在的 `/api/remote/phone` 一樣。
- 選單加「刪掉這個連線」：送 `{ "do": "forget" }`，再丟掉 key。兩家商店都要求能刪。

## 3. 自己裝的 relay

- 一個輸入框，可以貼上「網址 配對碼」整串，或在 App 裡掃電腦上的 QR 圖。不接受外面的連結。
- 檢查網址、配對的四步，照 `docs/PROTOCOL.md` 第 1 節，那裡有固定的答案可以對。**不可以把配對碼送出去。**
- 每個網址一把 key。換網址就重新配對。
- 第一次連上時，相機畫面和麥克風預設不給，另外打開。

網頁版可以直接用 `relay/client/mcp-relay.mjs`，不用自己寫。

## 4. OpenAI 的通道

照 `docs/OPENAI.md`。排在前兩種之後。

## 在自己的電腦上試，不用任何帳戶

```sh
cd relay && npm ci
# 雲端那一種，假的 Cloudflare：
npx wrangler dev --port 8787 --var ENROL:open --var ORIGIN:http://127.0.0.1:8787
# 自己裝的那一種，會印出配對碼：
MCP_RELAY_TEST=1 MCP_RELAY_FOLDER=/tmp/relay node self/main.mjs run --port 47810 --at http://127.0.0.1:47810 --pair
```

測網頁版時，前面那一行加 `--var WEB_ORIGINS:http://localhost:5173`，後面那一行加 `MCP_RELAY_WEB_ORIGINS=http://localhost:5173`，換成你開網頁的那個來源。

模擬器連印出來的那個網址，要一個字都不差：relay 只收 `Host` 是自己網址的請求，配對的證明裡也有它。`http://127.0.0.1` 只有這樣測試時才行，App 給使用者填網址的地方仍然只收 `https`。

## 驗收

1. 模擬器配對、拿登入碼、假的 AI 走完登入、呼叫 `get_state`。
2. 關掉網路再打開：30 秒內自己接回來，AI 不用重新登入。
3. 使用者關掉相機開放，AI 要相機：聽到「使用者沒有開放相機畫面」。
4. 填錯一個字母的網址：停在「這不是你那台電腦」，什麼都沒送出去。
5. 換一種：前一種的 AI 馬上聽到「App 現在連不到」。
