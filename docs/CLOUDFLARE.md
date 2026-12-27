# 把中轉站放上 Cloudflare

給動手的人看的順序。**標「要先問」的，沒有 ChengYeh 當下的同意就不做。** 金鑰、密碼、邀請碼都不貼進對話、issue 或 PR。

**現在的狀況**：2026-12-27 14:22 放上關著的，16:40 ChengYeh 說打開，`https://relay.yoga3dcity.workers.dev` 對大家開著。第 6 步還沒做完，手機也還沒用它走過。要關回去，用第 4 步的指令再放一次；已經登記的裝置照樣能用，只是新的裝置拿不到 key。

## 帳戶開好之後

| | 做什麼 | 誰 |
|---|---|---|
| 1 | 收 Cloudflare 的信，按裡面的確認連結。用 Google 註冊的不用 | ChengYeh |
| 2 | 在 Cloudflare 的「Workers & Pages」把帳戶的網址名字設成 `yoga3dcity`，被用掉就 `yoga-3d-city`。Cloudflare 自己給的名字是從 email 來的，不要用。這個名字會寫進 App，之後不要改 | **要先問**，跟第 4 步一起問 |
| 3 | 在 Mac 上登入 Wrangler（下面的指令，只要三種權限）。它會給一個代碼和 Cloudflare 的頁面，5 分鐘內要按同意，所以等 ChengYeh 在電腦前再跑 | 指令是 agent，按同意的是 ChengYeh |
| 4 | 先放一個關著的：只有帶邀請碼的 App 拿得到 key | **要先問**：網址從這時起公開 |
| 5 | 檢查全部 `ok` 才往下（`put-up.sh` 放完會等網址穩定，再自己跑） | agent |
| 6 | 用假資料，讓真的 Claude 和 ChatGPT 各登入一次、叫三次 | 登入是 ChengYeh |
| 7 | 把網址寫進 App，跑 [YOGA_3D_CITY.md](YOGA_3D_CITY.md) 的驗收 | agent |
| 8 | 隱私權頁和兩家商店的表格照新的資料路線改好 | 頁面是 agent，表格和送出是 ChengYeh |
| 9 | 打開給大家：`--enrol open` 再放一次，再檢查一次 | **要先問** |
| 10 | 送審。審查的人要連得到，所以從送審起一直開著 | ChengYeh |

第 6 步以前，`4` 的那一個只有自己人能用，不好就 `npx wrangler delete -c build/cloudflare/wrangler.json` 拿掉。

## 指令

```sh
cd relay && npm ci

# 3. 登入，只要看帳戶和改 Workers 的權限
npx wrangler login --device --scopes account:read user:read workers_scripts:write

# 4 和 5. 放一個關著的，再從外面檢查。邀請碼自己產生，只放在這台 Mac 的 ~/.config/mcp-relay/
scripts/put-up.sh products/yoga-3d-city.json closed

# 6. 一支假手機留在線上，給真的 Claude 和 ChatGPT 登入、問問題；它會印出登入代碼
INVITE=$(cat ~/.config/mcp-relay/relay.invite) node scripts/made-up-phone.mjs https://relay.yoga3dcity.workers.dev 60

# 9. 打開給大家，再檢查一次
scripts/put-up.sh products/yoga-3d-city.json open

# 只檢查，不放東西
INVITE=$(cat ~/.config/mcp-relay/relay.invite) node scripts/check-live.mjs https://relay.yoga3dcity.workers.dev
```

檢查全部用假資料，做完會把自己登記的裝置刪掉。不用時 `npx wrangler logout` 收回這台 Mac 的權限。

放錯了，`npx wrangler rollback -c build/cloudflare/wrangler.json` 回到前一版；裝置和登入都還在。

## 會花錢的，都要先問

- **免費方案**一天 100,000 次要求。超過之後會開始出錯，大家都連不上，要等每天的額度重算（2026-12-27 讀官方價錢頁）。照我們的估算大約一天 1,600 人次。
- **Workers 付費方案**每月 5 美元起。上架後人多了才需要，但不要等到撞到上限。
- **自己的網域**一年約 11 美元。Cloudflare 建議正式的服務用自己的網域，不用 `workers.dev`。先用 `workers.dev` 也能上；之後加網域時，兩個網址會同時通，舊的 App 不會斷，但 AI 要用新網址重新登入一次。

## 存了什麼

每支裝置：它的名字（「iPhone」）、key 和登入的雜湊、放進來的 AI 的名字、App 有哪些工具。90 天沒用就刪掉，使用者按「刪掉這個連線」就馬上刪掉。相機畫面、說的話和 AI 問的內容只在記憶體裡經過，不存，也不寫進記錄（`observability` 是關的）。訪客的 IP 只用來數次數，存的是雜湊，兩小時內刪掉。
