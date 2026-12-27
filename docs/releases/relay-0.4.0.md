裝在自己電腦上的中轉站：Claude 或 ChatGPT 經過它操作你手機上的 Yoga 3D City，內容不經過開發者。**先看[安裝說明](https://github.com/WangChengYeh/MCPTunnelKit/blob/relay-v0.4.0/docs/INSTALL.md)。**

| 電腦 | 檔案 |
| --- | --- |
| Mac，Apple 晶片（M1 以後） | `yoga-3d-city-relay-0.4.0-mac-arm64.zip` |
| Mac，Intel | `yoga-3d-city-relay-0.4.0-mac-x64.zip` |
| Windows 10、11 | `yoga-3d-city-relay-0.4.0-windows-x64.exe` |
| Linux，一般電腦 | `yoga-3d-city-relay-0.4.0-linux-x64.tar.gz` |
| Linux，ARM | `yoga-3d-city-relay-0.4.0-linux-arm64.tar.gz` |

掃一次 QR code 就跟手機配對，登入時在手機上按一下數字就好（App 要新版；舊版仍然可以用配對碼和登入碼）。設定頁多了「加到 Claude」。

Mac 的有 Apple 的公證。在一台 Apple 晶片的 Mac 上試過：從 0.2.0 換新版、用真的 iPhone 掃 QR 配對、真的 Claude 登入並操作 App。Intel 的 Mac 只檢查過簽章和公證，還沒打開過。還沒試過：在手機上按數字登入、「加到 Claude」、在 Windows 和 Linux 上用真的 ngrok 帳戶、系統跳出來的警告畫面。Windows 會說不認得這個程式，說明裡寫了怎麼辦。

---

A relay on your own computer: Claude or ChatGPT operates Yoga 3D City on your phone through it, and nothing passes through the developer. **Start with the [install guide](https://github.com/WangChengYeh/MCPTunnelKit/blob/relay-v0.4.0/docs/INSTALL.md#personal-relay-how-to-install)** (in Chinese, then English). One scan of a QR code pairs the phone, and signing in takes one tap on a number (this needs the new app; older ones still use the pairing code and the sign-in code). The settings page has an “Add to Claude” button.

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 and later) | `yoga-3d-city-relay-0.4.0-mac-arm64.zip` |
| Mac with Intel | `yoga-3d-city-relay-0.4.0-mac-x64.zip` |
| Windows 10, 11 | `yoga-3d-city-relay-0.4.0-windows-x64.exe` |
| Linux, ordinary computers | `yoga-3d-city-relay-0.4.0-linux-x64.tar.gz` |
| Linux on ARM | `yoga-3d-city-relay-0.4.0-linux-arm64.tar.gz` |

The Mac’s are notarized by Apple. Tried on a Mac with Apple silicon: going from 0.2.0 to this version, pairing a real iPhone by scanning the QR code, and the real Claude signing in and operating the app. The Intel one was only checked for its signature and notarization, and has not been opened yet. Not tried yet: signing in by tapping the number on the phone, “Add to Claude”, a real ngrok account on Windows and Linux, and the warnings that the systems show.
