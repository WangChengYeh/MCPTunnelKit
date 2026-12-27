# 發布個人中轉站的下載包

公開是一個人的決定：先給他看過下載包和 [安裝說明](INSTALL.md)，他說可以才做第 3 步。

## 1. Mac 給別人用之前（帳戶的擁有者做，只做一次）

沒有這兩樣，別人的 Mac 會說「無法驗證開發者」。都包在 Apple Developer Program 的年費裡，不用另外付錢。

1. **憑證「Developer ID Application」**：在 Mac 上打開 Xcode >「Settings」>「Accounts」，選團隊，按「Manage Certificates」，按左下角的「+」，選「Developer ID Application」。只有帳戶的 Account Holder 看得到這一項；一個帳戶最多五張，不要多做。
2. **公證用的密碼**：在 [account.apple.com](https://account.apple.com) 的「登入與安全性」做一個「App 專用密碼」，再在 Mac 的終端機執行下面這一行。它會問密碼，自己貼上，存在這台 Mac 的鑰匙圈裡。不要貼到聊天或檔案裡。

   ```sh
   xcrun notarytool store-credentials mcp-relay --apple-id 你的AppleID --team-id 你的團隊ID
   ```

## 2. 打包

```sh
cd relay && npm ci && npm rebuild bun
for ARCH in arm64 x64; do   # 在 Mac 上，兩種 Mac
  MAC_SIGN_ID="Developer ID Application: 名字 (團隊ID)" node scripts/pack.mjs --product products/yoga-3d-city.json --os mac --arch $ARCH
  scripts/notarize-mac.sh "build/mac-$ARCH/Yoga 3D City Relay.app"
done
for ARCH in x64 arm64; do node scripts/pack.mjs --product products/yoga-3d-city.json --os linux --arch $ARCH; done   # 哪一台都可以
node scripts/pack.mjs --product products/yoga-3d-city.json --os windows                                             # 在 Windows 上才有圖示
```

公證完的 zip 才是要給人的那一個：`notarize-mac.sh` 會換掉打包時做的，並重算檢查碼。

## 3. 公開（要他說可以）

Windows 和 Linux 一行就好：`relay/scripts/release.sh publish`，從 main 打包、放上 GitHub 的 release、再下載回來比對（不加 `publish` 只打包給你看）。說明文字在 `docs/releases/`。Mac 的兩個 zip（mac-arm64、mac-x64）連它們的 `.sha256` 用 `gh release upload` 加進同一個 release，說明文字的下載表也要有這兩行。上傳前確認打包 Mac 用的 commit 跟發布的 commit 只差文件。放上去之後，從 [下載頁](https://github.com/WangChengYeh/MCPTunnelKit/releases/latest) 真的下載一次再打開，再把網址交給 App 的選單。

## 穩定版和隨時更新的版本

- 最後一碼是 0 的（0.4.0、0.5.0）是穩定版：正式的 release，設為 Latest。App 的連結 `releases/latest` 指到它。
- 最後一碼不是 0 的（0.4.1、0.4.2）是隨時更新的版本：一律標成 pre-release，不設為 Latest，App 的連結不會換過去。

`release.sh` 照版本的最後一碼自己決定。手動上傳時也照這個規則。

Windows 的簽章要另外買，現在不買：會出現「Windows 已保護您的電腦」，安裝說明裡寫了怎麼辦。
