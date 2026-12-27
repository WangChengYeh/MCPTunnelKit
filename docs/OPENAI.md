# OpenAI 的通道

使用者用自己的 OpenAI 帳戶開一條 [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)，App 裡的 Go 程式主動連到 OpenAI。中間沒有我們的 relay，也不用電腦。只有 OpenAI 的產品能用。

```text
ChatGPT / Codex → OpenAI 的通道 → App 裡的 Go（只放行同意過的工具）→ App 原本的 MCP
```

官方說明沒有寫價錢；ChatGPT 的說明只列出公司和學校方案可以加自己的 MCP（2026-12-27 查的）。所以 App 裡要寫「需要你的方案支援」，不要保證可以用。

## 使用者要做的

1. 在 OpenAI 的平台開一條通道，拿到通道代號（`tunnel_` 開頭）和它的 runtime key。
2. 在 App 選「OpenAI 的通道」，把兩個都貼上，勾選開放哪些工具。
3. 在 ChatGPT 或 Codex 選那條通道。

App 上沒有登入碼：誰能用由 OpenAI 那邊決定。

## App 要接的

JavaScript 那一端跟另外兩種一樣，用 `relay/client/ways.mjs`：

```js
import { createWays, createOpenAIWay } from './relay/client/ways.mjs';
import { MCPTunnelKit } from './javascript/mcp-tunnel.mjs';

const ways = createWays({
  picked: settings.way, keep: (name) => settings.save('way', name), onState: draw,
  make: {
    cloudflare: () => hostedClient(),
    own: () => ownClient(),
    openai: () => createOpenAIWay({ kit: MCPTunnelKit, profile: 'mine', authorized: () => settings.aiMayWork, onState: draw }),
  },
});
await ways.pick('openai');   // 先把前一種關掉，再換
await ways.on();
```

`problem` 會是 `app`（App 的 MCP 沒有回答，或勾選的工具不在了）、`settings`（代號或 key 的格式不對）、`refused-or-offline`（25 秒內 OpenAI 沒有接受：key 不對、通道不在，或沒有網路）、`offline`、`restart-app`。

### iPhone

1. `scripts/build-ios.sh` 做出 `MCPTunnelKit.xcframework`（靜態，只連結，不要 embed），加上 `native/MKTunnelBridge.h`、`.m`。
2. `initWithProfileResolver:trustCheck:localDispatcher:`，用 `WKScriptMessageHandlerWithReply` 註冊成 `mcpTunnel`。
   - resolver：從 Keychain 拿 `tunnelID`、`runtimeKey`、`allowedTools`。**key 不交給網頁**。
   - trustCheck：主 frame、App 自己的頁面。
   - localDispatcher：在主執行緒，每次先看使用者有沒有開放、App 在不在前景，再呼叫原本的 `window.__yoga2Remote.handle(request)`（用 `callAsyncJavaScript` 的 `arguments`，不要把內容接進程式字串）。
3. 離開前景、收回同意、頁面換掉時 `stop`。

### Android

`scripts/build-android.sh` 做出 `mcptunnelkit.aar`（還沒有試過）。`Client.startWithHandler(...)` 和 `statusJSON()` 跟 iPhone 一樣；用 `WebMessageListener` 做出 `start`、`status`、`stop` 三個動作，形狀照 `javascript/mcp-tunnel.mjs`。

## 工具要勾選

Go 那一層只公布 `allowedTools` 裡的工具，其他的 AI 連名字都看不到。會再執行別的指令的工具（例如 `do_steps`），App 要自己檢查裡面每一步。
