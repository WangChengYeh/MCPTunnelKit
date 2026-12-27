# Yoga 3D City 要接的

這份給改 Yoga2 的人。這裡的程式已經合併；Yoga2 那邊一步一步接，**每一步都能單獨上**。

2026-12-27 的決定：Yoga2 的 #2808 做完才送審，所以**三種都進這次的送審版**，iPhone 和 Android 都要。iPhone 和共用的程式一邊、Android 一邊，可以同時做。放上 Cloudflare 的順序在 [CLOUDFLARE.md](CLOUDFLARE.md)；還沒有網址時，照最下面「在自己的電腦上試」先接。

## 選單

「AI 模式」只有三個，三選一（2026-12-27 決定）：

| 中文 | English |
|---|---|
| 手機上的 AI | AI on the phone |
| Wi-Fi AI | Wi-Fi AI |
| 雲端 AI | Cloud AI |

選了哪一個，另外兩個就真的關掉，不再各有自己的開關。這裡的三種路都**收在「雲端 AI」裡面**，叫「連線方式」（Connection），不是另外的 AI 選項。預設是 Cloudflare，選了「雲端 AI」就直接用它；要換的人才打開「連線方式」：

| 連線方式 | 使用者看到的一句話 | 打開前的同意畫面要寫 |
|---|---|---|
| 雲端中轉站（預設）<br>Cloud relay (default) | 不用電腦，打開就能用<br>No computer needed. Turn it on and use it | 內容會經過開發者在 Cloudflare 的中轉站，不會存；再交給你選的 AI<br>What you share passes through the developer’s relay on Cloudflare, which does not keep it, and goes to the AI you choose |
| 個人中轉站<br>Personal relay | 在自己的電腦裝，內容不經過開發者<br>Runs on your own computer. Nothing passes through the developer | 架這個網址的人看得到相機畫面和你說的話，也能操作這個 App。只填你自己電腦上看到的網址<br>Whoever runs this address can see the camera picture and what you say, and can operate this app. Only enter the address that your own computer shows |
| OpenAI 的通道（這個 App 不放，見第 4 節）<br>OpenAI’s tunnel (not in this app) | 用自己的 OpenAI 帳戶，只能接 ChatGPT 和 Codex，要方案支援<br>Uses your own OpenAI account. ChatGPT and Codex only, if your plan has it | 內容交給 OpenAI<br>What you share goes to OpenAI |

relay 的登入頁照瀏覽器的語言顯示中文或英文，裡面叫使用者按的鈕是「登入碼」和 “Sign-in code”，App 裡的鈕要一樣。AI 聽到的原因兩種語言都有。

換一種連線方式之前，前一種要真的關掉；換到「手機上的 AI」或「Wi-Fi AI」時，雲端的線也一樣要掛斷。規則在 `relay/client/ways.mjs`，測試在 `relay/test/ways.test.mjs`。

## 1. 先改現在的線（跟哪一種都有關）

`ios/Yoga2/CloudLink.swift` 和 `android/app/src/debug/java/.../CloudLink.java`，兩邊一樣：

- 收到 `{ "refused": "moved" }` 就關掉，不要重連。現在沒有看這一句，兩支手機用同一把 key 時會一直互搶。
- 收到 `{ "refused": "key" }` 就丟掉 key，跟 401 一樣。
- 不准、太忙、頁面沒有 MCP 時，回 MCP 形狀的原因（`docs/PROTOCOL.md` 第 3 節）。現在一律回 503，AI 聽到的是「正在載入」，會一直重試。
- 做到時間到了還沒做完，就不要再回答，讓 relay 說「事情可能已經做了」。回「出錯了」，AI 會再做一次。
- 現在的 `CloudLink` 對每個錯都只說「主機連不到」：`404` 是網址不對，`429` 是試太多次，分開說。
- 收到新 key，存好後送 `{ "do": "has-key" }`。舊主機會不理它，沒有壞處。

**Android 的商店版現在是空的**：`src/release` 的 `CloudLink` 什麼都不做。要把 `src/debug` 那一份搬到 `src/main`，兩個版本用同一份；測試用的本機網址只留在 debug。key 放在 App 自己的資料夾，並且不進備份（`allowBackup` 或備份規則）。App 離開畫面就掛斷，所以不需要前景服務，Google 也不會多問。

`src/flow/remote-events.js` 的 `NEXT_MS = 3000`：經過 relay 時改成 15000 以上。三秒一次、三種事件，一小時是 3,600 次；ngrok 免費方案一個月 20,000 次，不到六小時就用完，Cloudflare 也是照次數算錢。

## 2. Cloudflare

- 網址寫死在 App 裡，iPhone 的 `CloudLink.base`、Android 的 `CloudLink.HOST`，現在指著 ChengYeh 的 ngrok，要換掉；測試時指到這台電腦上的（下面）。網址**還沒有定**：放上去並檢查過才寫進來，在那之前用一個空的常數，空的就不顯示「Cloudflare」這一種連線方式。
- 使用者打開並同意之後，沒有 key 才 `POST /api/remote/enrol`，`{ "name": "iPhone" }` 或 `{ "name": "Android" }`，存下 `key`。不用配對碼。還沒公開時多帶 `"invite"`，邀請碼從本機的設定讀，不放進 repo。
- 其他跟現在的 `/api/remote/phone` 一樣。
- 選單加「刪掉這個連線」：送 `{ "do": "forget" }`，再丟掉 key。兩家商店都要求能刪。

## 3. 個人中轉站（自己裝的 relay）

- **「掃 QR code」一顆鈕，掃一次做到底**：掃到就檢查網址、配對、接線、說 `asks`，中間不再按別的（`docs/PROTOCOL.md` 第 5 節，有對錯的例子）。輸入框留著，可以貼上「網址 配對碼」整串。不接受外面的連結。同意畫面放在打開相機掃描之前。
- **登入不用打字**：AI 登入時跳出「允許 Claude 操作？」和三個數字，按跟登入頁一樣的（第 4 節）。App 回到前景、線接上後會再收到還在等的。「登入碼」留著，舊的中轉站要用。
- 連上後給一顆「加到 Claude」和一顆「複製網址」（第 6 節）。
- 檢查網址、配對的四步，照 `docs/PROTOCOL.md` 第 1 節，那裡有固定的答案可以對。**不可以把配對碼送出去。**
- 每個網址一把 key。換網址就重新配對。
- 第一次連上時，相機畫面和麥克風預設不給，另外打開。

網頁版可以直接用 `relay/client/mcp-relay.mjs`，不用自己寫：`readInvitation` 讀 QR，`onAsks` 收到要問的，`allow(id, number)` 和 `refuse(id)` 回答，`addToClaude(name, mcp)` 做連結。

## 4. OpenAI 的通道

2026-12-27 ChengYeh 決定 Yoga 3D City 不放這一種。程式留在這個 repo 給別的 App 用，照 `docs/OPENAI.md`。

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
5. 換一種連線方式，或換到「手機上的 AI」「Wi-Fi AI」：前一種的 AI 馬上聽到「App 現在連不到」。
6. 手機設成英文：三個 AI、三種連線方式、同意畫面、每一種失敗的原因都是英文。
7. 按「刪掉這個連線」：AI 馬上要重新登入，再打開時是新的 key。
8. 個人中轉站：掃一次 QR 就連上；AI 登入時按對數字進得去，按錯和「不是我」進不去。同一支手機登入：App 在背景時打開登入頁，再回到 App，會問。
9. 新的 App 接舊的中轉站（0.3.0）和雲端中轉站：不會問，登入碼照樣能用。
10. iPhone 模擬器和 Android 的**商店版**各走一次 1 到 9，不是只試開發版。
