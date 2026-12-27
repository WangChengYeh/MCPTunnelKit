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
| `{ "state": { "now", "url", "ais", "ping", "drop", "asks" } }` | 接上了，或有 AI 登入。`now` 是 relay 的時間（毫秒），`ais` 是登入中的 AI，`asks: true` 是這個 relay 會問「允許嗎」（第 4 節） |
| `{ "ask": { … } }`、`{ "asked": { … } }` | 有 AI 要登入，請使用者選；那一次問完了。只有說過 `{ "do": "asks" }` 的 App 會收到（第 4 節） |
| `{ "id", "method": "POST", "path": "/mcp", "headers", "body", "expiresAt" }` | AI 問的一件事 |
| `{ "code", "lasts" }` | 登入碼，8 個字，`lasts` 秒內用一次 |
| `{ "key", "state" }` | 換好的新 key。先存好，再說 `{ "do": "has-key" }`，舊的才會失效；沒收到新 key 的話，舊的還能用 |
| `{ "refused": "key" }` | key 沒有用了：丟掉它，不要重連 |
| `{ "refused": "moved" }` | 另一個地方接手了：停下來，不要搶回來 |
| `{ "error": "too many" }` | 登入碼要太多次了 |

App 可以說：`{ "do": "code" }`、`{ "do": "state" }`、`{ "do": "new-key" }`（所有 AI 都登出）、`{ "do": "drop", "ai": "Claude" }`（只登出一家）、`{ "do": "forget" }`（relay 上這個裝置的東西全部刪掉），還有第 4 節的 `asks`、`allow`、`refuse`。

不認得的話，兩邊都當作沒收到，不要斷線。

## 3. 回答

`{ "id", "status", "type", "body" }`，整個不超過 4 MB。`body` 是 App 的 MCP 回答原文。

- 同一個 `id` 只做一次。
- 期限用 relay 的時間算：收到 `state` 時記下 `now` 和手機的「開機後經過時間」，不要用手機的時鐘。過期的不做。
- 每一件都先看使用者現在有沒有開放。**不開放、太忙、過期都由 App 自己回答**，`status` 用 200，`tools/call` 用 `{"result":{"content":[{"type":"text","text":"原因"}],"isError":true}}`，其他用 `{"error":{"code":-32000,"message":"原因"}}`。AI 才會跟使用者說真的原因，不會叫他一直重試。
- 頁面還在載入時回 `503`，內容不要有 `jsonrpc`，relay 會告訴 AI 等幾秒。

`code` 以外的回覆都可能晚到或沒到，App 不要等在那裡：十秒沒有就告訴使用者再試一次。

App 25 秒沒有回答，AI 會聽到「事情可能已經做了，先看現在的狀態」。

## 4. 登入不用打字：手機問，按一下

AI 的登入頁打開時，頁面上有一個兩位數的數字。手機跳出「允許 Claude 操作？」和三個數字，使用者按跟登入頁一樣的那一個，就登入了。登入碼還在，手機沒跳出來時用它。

只有個人中轉站會這樣問：它知道配對過哪幾支手機。雲端中轉站大家同一個網址，沒有代碼就不知道該問誰，所以仍然用登入碼。

### 誰先說什麼

1. 每次接上，App 收到 `state`。裡面有 `"asks": true`，才送 `{ "do": "asks" }`。沒有這一格的是舊的 relay，或雲端中轉站：什麼都不送，照舊顯示登入碼。
2. relay 記住這支手機會問，把**還在等的**每一個馬上送來，之後有新的也送來。App 在背景時線是斷的，所以**每次接上都要再說一次 `asks`**，等著的那一個就會出現。
3. App 顯示，使用者按了，App 送 `allow` 或 `refuse`。
4. relay 回 `asked`，App 關掉那個畫面。

relay 送：

```json
{ "ask": { "id": "AAAAAAAAAAAAAAAAAAAAAA", "ai": "Claude", "local": false, "back": "claude.ai", "numbers": [27, 64, 81], "lasts": 300 } }
```

| 欄位 | 意思 |
|---|---|
| `id` | 這一次的代號，22 個字，回答時原樣送回 |
| `ai` | 哪一個 AI，最多 40 個字。當純文字顯示 |
| `local` | `true` 是電腦上的程式（Codex、Claude Code）：名字是它自己說的，多顯示一句「名字是那個程式自己說的，確認是你剛剛開始的登入」 |
| `back` | 登入後回到哪裡，例如 `claude.ai`，要顯示 |
| `numbers` | 三個不一樣的數字，10 到 99，順序照收到的。relay 不會說哪一個對 |
| `lasts` | 還有幾秒，到了就自己關掉 |

App 送：

```json
{ "do": "allow", "id": "AAAAAAAAAAAAAAAAAAAAAA", "number": 64 }
{ "do": "refuse", "id": "AAAAAAAAAAAAAAAAAAAAAA" }
```

relay 回：

```json
{ "asked": { "id": "AAAAAAAAAAAAAAAAAAAAAA", "said": "yes" } }
```

| `said` | 意思 | App 顯示 |
|---|---|---|
| `yes` | 登入了，AI 會操作**按的這一支**手機 | 「好了，回到登入頁就行」 |
| `no` | 使用者說不要 | 關掉 |
| `wrong` | 數字不對，這一次作廢 | 「數字不對，在登入頁再按一次」 |
| `over` | 過期了、登入頁重開了，或別支手機回答了 | 關掉，不用說什麼 |

### App 的畫面

- 標題「允許 Claude 操作？」（Let Claude operate this app?），下面三樣：會回到哪個網址、AI 拿得到什麼（跟打開「雲端 AI」時的同意畫面同一份話）、「選登入頁上的數字」（Choose the number on the sign-in page）。
- 三個數字各一顆大的按鈕，加一顆「不是我」（This wasn’t me），送 `refuse`。**不要有不用看數字就能同意的按鈕**，也不要把按過的記住。
- 一次只顯示一個，先來的先問。別的留著，回答完再顯示下一個。收到 `asked` 就拿掉那一個，不管是不是正在顯示。
- 線斷了就關掉畫面，丟掉手上全部的 `ask`；接回來 relay 會再送還在等的。同一個 `id` 收到兩次，用後面那一個。
- 使用者關掉「雲端 AI」時，線本來就是斷的，不會問。
- 同一支手機登入：登入頁會叫使用者記住數字、打開 App、選好再回去。頁面自己會等，App 不用做別的。

### 規則

- 等 5 分鐘；按了 `yes` 以後登入頁至少還有 2 分鐘來拿。只能從開始登入的那個瀏覽器完成。
- 數字只能選一次，選錯就作廢，要在登入頁重新開始。
- 同時最多 3 個在等。同一個地方一小時 20 次，全部加起來 60 次。
- 有人按「不是我」，10 分鐘內不再問，登入碼照樣能用。
- 換新 key、登出那一家 AI 或刪掉裝置，已經按了 `yes` 還沒完成的也作廢。

## 5. 掃一次 QR 就連上

電腦上「顯示配對碼」的 QR 圖裡是一行字：網址、一個空白、配對碼。

| QR 裡的字 | 結果 |
|---|---|
| `https://quick-fox.ngrok-free.app ABCD-EFGH-JKMN` | 網址 `https://quick-fox.ngrok-free.app`，配對碼 `ABCDEFGHJKMN` |
| `https://a.app:8443  abcd-efgh-jkmn` | 網址 `https://a.app:8443`，配對碼 `ABCDEFGHJKMN` |
| `https://quick-fox.ngrok-free.app` | 沒有配對碼：不連，說「這個 QR 沒有配對碼，在電腦上按『顯示配對碼』」 |
| `https://a.app/pair ABCD-EFGH-JKMN` | 網址不對：不連 |
| `http://a.app ABCD-EFGH-JKMN` | 不是 https：不連 |

掃到後照第 1 節檢查網址、配對、馬上接線，再照第 4 節說 `asks`，中間不用再按。只收 App 自己的掃描畫面掃到的，或使用者自己貼上的。

## 6. 「加到 Claude」的連結

App 或電腦上都可以放這顆鈕。`connectorUrl` 是 relay 的 `/mcp` 網址，整個用 percent-encoding 編過：

```text
relay    https://quick-fox.ngrok-free.app
名字     Yoga 3D City
連結     https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Yoga%203D%20City&connectorUrl=https%3A%2F%2Fquick-fox.ngrok-free.app%2Fmcp
```

一定是 `https://<名字>/mcp`，不是 `/web/mcp`。打開後使用者自己按新增和連接，程式不替他按。旁邊放「複製網址」給 ChatGPT 和其他 AI 用。
