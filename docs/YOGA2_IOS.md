# Yoga2 iOS 對接規格

SDK 端初版已提供程序內 callback；尚未合入 Yoga2，也未完成 Xcode 或真機驗證。

## 已確認的 Yoga2 現有實作

- [PracticeView.swift](https://github.com/WangChengYeh/Yoga2/blob/main/ios/Yoga2/PracticeView.swift)：WKWebView、現有 message handler 與本機頁面 origin。
- [RemoteServer.swift](https://github.com/WangChengYeh/Yoga2/blob/main/ios/Yoga2/RemoteServer.swift)：iPhone Wi-Fi TLS listener，port 47200–47203，進背景停止。這不是 loopback MCP，不能直接用 http://127.0.0.1:47200/mcp。
- [CloudLink.swift](https://github.com/WangChengYeh/Yoga2/blob/main/ios/Yoga2/CloudLink.swift)：舊的 Mac 主機 WebSocket relay 路徑，同樣呼叫現有 JS dispatcher。
- [remote-http.js](https://github.com/WangChengYeh/Yoga2/blob/main/src/flow/remote-http.js)：既有 stateless JSON MCP POST dispatcher（包含相容版本），工具邏輯不重寫。

新路徑：

```text
AI Connector → OpenAI Tunnel → Go MCP bridge（工具 allowlist）
  → LocalHandler → WKWebView.callAsyncJavaScript
  → window.__yoga2Remote.handle(request)
```

不開新 listener，不將 Wi-Fi TLS 憑證信任放寬，也不需要 Mac relay。其他宿主可使用 SDK 原先的固定 loopback HTTP 模式。

## Agent 1 宿主對接

1. 在 Mac 執行 SDK 的 scripts/build-ios.sh，將 MCPTunnelKit.xcframework（靜態 library）加入 Yoga2 target 的 link，將 native/MKTunnelBridge.h/.m 加到 target，header 加入既有 bridging header。不可將 framework 當動態 framework embed。
2. 於 PracticeView Coordinator 保留 MKTunnelBridge，建立時傳 native profile resolver、信任檢查與 localDispatcher。把它以 WKScriptMessageHandlerWithReply 註冊到 .page，name 為 mcpTunnel；WKWebView 拆除時 unregister、stop。使用同一個 practiceURL，檢查主 frame、協定、host、port，以及當前頁面 URL；未打包的外部頁面不授權。不要使用廣泛 origin allowlist。
3. native profile 由使用者在「讓 AI 操作」明確選擇並授權，Keychain 保存 Tunnel ID、runtime key、organization ID 及選擇的 allowedTools；不交給 JS、不硬編、不使用模型金鑰。先選 get_state（唯讀）作驗收；不預設開放相機、麥克風、畫面、對話、do_steps 或其他具副作用的工具。SDK 不會替宿主做 nested tool 的權限判斷，未逐一管控前不要開放可再派送指令的工具。
4. localDispatcher 在主執行緒執行。每次檢查目前使用者授權、app 前景、頁面 origin、WebView 存活；通過才用與現有 CloudLink 相同的方式：

```swift
// 示意：request 是 SDK 傳入的字典，completion 為回呼。
// page、practiceURL、目前授權狀態由 Coordinator 持有並先檢查。
page.callAsyncJavaScript(
    "return window.__yoga2Remote ? await window.__yoga2Remote.handle(request) : null",
    arguments: ["request": request], in: nil, in: .page
) { result in
    guard case .success(let value) = result,
          let answer = value as? [String: Any] else {
        completion(nil); return
    }
    completion(answer)
}
```

不要把 request.body 插值成 JS。Callback 只轉送 POST /mcp、沒有 Authorization header；原生授權在每次呼叫前檢查，Go 再限制工具。Go callback 是同步介面但原生實作從 worker 等主執行緒非同步結果，最多 10 秒；逾時停用 callback，工具結果可能未知，不可自動重送。宿主應停止 tunnel 並提示使用者。
5. JavaScript 使用 SDK 的 javascript/mcp-tunnel.mjs：start(profile)、status()、stop()。成功接受 start 不代表已連線。使用者取消授權、進背景、頁面離開可信 origin 或裝置鎖定時立即 stop；回前景重新確認後啟動。不要使用不合規背景模式。
6. 真機驗證：先唯讀，原廠帳戶 Connector + 連續三次 get_state、確認未啟用 Mac relay；離開 Yoga2 後停止，再回前景。另測原廠背景語音（若該 Connector 支援），不承諾 AI App 在前景時 Yoga2 可背景常駐。記錄框架大小與耗電，以及原廠訂閱資格、是否另收模型 API 費。此處測試為靜音。

依 Yoga2 AGENTS.md、docs/RULES.md，宿主 App 修改及實機驗證由 Agent 1 處理；SDK repo 內不改 Yoga2 主程式。
