# App 和 relay 之間怎麼說話

給要自己寫原生連線的 App（iPhone 的 URLSession、Android 的 OkHttp）。網頁或 WebView 直接用 `relay/client/mcp-relay.mjs`，它已經照這份做。
兩種 relay（Cloudflare 和自己裝的）說的完全一樣，`relay/test/rules.mjs` 對兩邊問同一批問題。

## 1. 拿到 key

key 的樣子是 `<22 個字>.<43 個字>`，前半是裝置的代號，後半是秘密。存在系統的保險箱（Keychain、Keystore），跟它的 relay 網址一起存；**一把 key 只送給給它的那個網址**。

### Cloudflare（網址寫死在 App 裡）

`POST /api/remote/enrol`，內容 `{ "name": "iPhone" }` → `{ "key", "url" }`。`url` 必須是 `<網址>/mcp`。關著時回 403，太常回 429。

### 自己裝的 relay（使用者填網址）

先檢查網址，再配對。配對碼 12 個字，**不可以送出去**，兩邊各自證明自己知道它，relay 先證明：

1. App 做一個 32 bytes 的亂數，base64url 編碼成 43 個字：`n1`。
2. `POST /api/remote/pair/hello`，`{ "nonce": n1 }` → `{ "nonce": n2, "proof" }`。409 是那台電腦上沒有按「顯示配對碼」。
3. App 自己算 `HMAC-SHA256(key = 配對碼, "relay\n<網址>\n<n1>\n<n2>")`，base64url，不補 `=`。**跟 `proof` 不一樣就停**，告訴使用者「這不是你那台電腦」，不要再送任何東西，也不要退回直接送配對碼的舊做法。
4. `POST /api/remote/pair`，`{ "nonce": n2, "proof": HMAC(配對碼, "device\n<網址>\n<n1>\n<n2>"), "name": "iPhone" }` → `{ "key", "url" }`。403 是配對碼不對或過期。

配對碼先去掉空白和 `-`、轉成大寫。`<網址>` 是 `https://名字[:port]`，後面沒有斜線。測試用的固定答案：

```text
配對碼   ABCDEFGHJKMN      網址   https://a.app
n1       43 個 n            n2     43 個 m
relay    T5nI9fggvu_mKDwrtMLCTKg71LXNKWeX8zHF6XAaoGo
device   G5hR1Qi_omjS0TPwLENEMtTI0RB3E56nkNt9X0k2vys
```

網址的規則（`checkAddress` 和 `relay/test/pairing.test.mjs` 有全部的例子）：只收 `https`；要是公開的名字，不收 IP、`localhost`、`.local`；不收帳號密碼、`?`、`#` 和 `/mcp` 以外的路徑；不跟著轉址走。畫面上顯示解析後的名字，不是使用者打的字；裡面有 `xn--` 就多問一次。只能由使用者自己輸入、貼上或在 App 裡掃描，**不要做成可以從外面的連結打開**。

## 2. 線

- 原生 App：`GET /api/remote/phone`，WebSocket，`Authorization: Bearer <key>`，不要帶 `Origin`。401 是 key 沒有用了，要重新配對，不要一直試。
- 網頁或 WebView：`/api/remote/web?device=<key 的前半>`，第一句話送 `{ "key": "<整把 key>" }`。只有 relay 認得的來源（`webOrigins`）進得來。

WebView 的那種（`/api/remote/web`）要在 10 秒內送出 key。斷線就等 1、2、5、10、30 秒再接；App 回到前景時馬上接。每 25 秒送文字 `ping`，會收到 `pong`；60 秒沒有聲音就當作斷了。離開前景就掛斷。

relay 會說：

| 收到 | 意思 |
|---|---|
| `{ "state": { "now", "url", "ais", "ping", "drop" } }` | 接上了，或有 AI 登入。`now` 是 relay 的時間（毫秒），`ais` 是登入中的 AI |
| `{ "id", "method": "POST", "path": "/mcp", "headers", "body", "expiresAt" }` | AI 問的一件事 |
| `{ "code", "lasts" }` | 登入碼，8 個字，`lasts` 秒內用一次 |
| `{ "key", "state" }` | 換好的新 key。先存好，再說 `{ "do": "has-key" }`，舊的才會失效；沒收到新 key 的話，舊的還能用 |
| `{ "refused": "key" }` | key 沒有用了：丟掉它，不要重連 |
| `{ "refused": "moved" }` | 另一個地方接手了：停下來，不要搶回來 |
| `{ "error": "too many" }` | 登入碼要太多次了 |

App 可以說：`{ "do": "code" }`、`{ "do": "state" }`、`{ "do": "new-key" }`（所有 AI 都登出）、`{ "do": "drop", "ai": "Claude" }`（只登出一家）、`{ "do": "forget" }`（relay 上這個裝置的東西全部刪掉）。

## 3. 回答

`{ "id", "status", "type", "body" }`，整個不超過 4 MB。`body` 是 App 的 MCP 回答原文。

- 同一個 `id` 只做一次。
- 期限用 relay 的時間算：收到 `state` 時記下 `now` 和手機的「開機後經過時間」，不要用手機的時鐘。過期的不做。
- 每一件都先看使用者現在有沒有開放。**不開放、太忙、過期都由 App 自己回答**，`status` 用 200，`tools/call` 用 `{"result":{"content":[{"type":"text","text":"原因"}],"isError":true}}`，其他用 `{"error":{"code":-32000,"message":"原因"}}`。AI 才會跟使用者說真的原因，不會叫他一直重試。
- 頁面還在載入時回 `503`，內容不要有 `jsonrpc`，relay 會告訴 AI 等幾秒。

`code` 以外的回覆都可能晚到或沒到，App 不要等在那裡：十秒沒有就告訴使用者再試一次。

App 25 秒沒有回答，AI 會聽到「事情可能已經做了，先看現在的狀態」。
