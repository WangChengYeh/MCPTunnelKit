# 個人中轉站：安裝說明

[English](#personal-relay-how-to-install)

個人中轉站是裝在你自己電腦上的小程式。Claude 或 ChatGPT 要操作你手機上的 App 時，先問它，它再轉給手機。裝好以後，電腦開著、你登入了，它就在。

不想裝東西的話，App 裡選「雲端中轉站」就好，不用這份說明。

**要準備：** 一台 Mac（macOS 13 以上）、Windows 10 或 11，或一般的 Linux 電腦；一個 [ngrok](https://ngrok.com) 帳戶，免費方案就可以。不用裝 Node、Python 或 ngrok 的程式，也不用系統管理員的密碼。

## 1. 下載

到 [下載頁](https://github.com/WangChengYeh/MCPTunnelKit/releases/latest)，選你的電腦那一個：

| 電腦 | 檔案 |
| --- | --- |
| Mac，Apple 晶片（M1 之後） | `yoga-3d-city-relay-版本-mac-arm64.zip` |
| Mac，Intel | `yoga-3d-city-relay-版本-mac-x64.zip` |
| Windows | `yoga-3d-city-relay-版本-windows-x64.exe` |
| Linux，一般電腦 | `yoga-3d-city-relay-版本-linux-x64.tar.gz` |
| Linux，ARM（例如樹莓派的 64 位元系統） | `yoga-3d-city-relay-版本-linux-arm64.tar.gz` |

不知道 Mac 是哪一種：按左上角的蘋果圖示，選「關於這台 Mac」，看「晶片」還是「處理器」那一行寫 Apple 或 Intel。

## 2. 打開

三種都一樣：打開一次，它會把自己放好、設成登入後自動啟動，再用瀏覽器打開設定頁。

### Mac

1. 點兩下下載的 zip，會出現「Yoga 3D City Relay」。
2. 點兩下它。Mac 問「確定要打開嗎」時，按「打開」。
3. 它會放進你自己的「應用程式」檔案夾，設定頁跟著打開。第一次可能要等一分鐘。

如果 Mac 說「無法驗證開發者」或「無法檢查是否含有惡意軟體」：按「完成」，打開「系統設定」>「隱私權與安全性」，往下捲，按「強制打開」，再打開一次。只對你從上面那個下載頁拿到的檔案這樣做。

### Windows

1. 點兩下下載的 exe。
2. 出現藍色的「Windows 已保護您的電腦」時，按「其他資訊」，再按「仍要執行」。這個程式沒有買 Windows 的簽章，所以會出現。只對你從上面那個下載頁拿到的檔案這樣做。
3. 設定頁會自己打開。之後在「開始」選單找「Yoga 3D City Relay」就能再打開它。

電腦開著「智慧型應用程式控制」的話，Windows 會直接擋掉沒有簽章的程式，沒有「仍要執行」可以按。不要為了它關掉這個保護，改用 App 裡的「雲端中轉站」。

### Linux

1. 在下載的檔案夾打開終端機，執行（檔名照你下載的）：

   ```sh
   tar -xzf yoga-3d-city-relay-*-linux-x64.tar.gz
   ./yoga-3d-city-relay
   ```

2. 設定頁會自己打開；沒有的話，把終端機印出來的網址整串貼到這台電腦的瀏覽器。之後在應用程式選單找「Yoga 3D City Relay」就能再打開它。

Alpine 這一類用 musl 的 Linux 不能用。

## 3. 給它一個網址

手機和 AI 要找得到你的電腦，所以需要一個網址。ngrok 的免費帳戶會給你一個，不會變。

1. 在設定頁按「打開 ngrok 的 authtoken 那一頁」。沒有帳戶的話，先在那裡註冊。
2. 複製「Your Authtoken」那一串，貼回設定頁，按「連上」。
3. 看到「從外面連得到」就好了。

authtoken 像密碼一樣，只貼在這台電腦的設定頁，不要傳給別人。它只存在這台電腦。

一個免費帳戶只有一個網址。這個網址已經給別的程式用的話，設定頁會說「正在別的地方使用」，要先關掉那一個，或用另一個帳戶。

## 4. 跟手機配對

1. 在設定頁按「顯示配對碼」，10 分鐘內要用掉。
2. 手機打開 App，在選單的「AI 模式」選「雲端 AI」，再選「個人中轉站」。
3. 把設定頁上的網址和配對碼整串填進去，按「連上」。

配對只要做一次。配對碼只給你自己的手機，別人叫你傳給他，不要給。

## 5. 讓 AI 連上

1. 在 Claude 或 ChatGPT 新增自訂連接器，網址填設定頁第 3 格的那一個，最後面有 `/mcp`。
2. AI 會打開登入頁。用 ngrok 的免費網址時，會先看到 ngrok 的提醒頁，按「Visit Site」。
3. 在手機 App 按「登入碼」，把它輸入登入頁。

App 要留在畫面上，AI 才連得到。電腦睡著或關機時也連不到。

## 移除

打開設定頁，最下面按「從這台電腦移除」，再按「移除」。程式、設定、登入和自動啟動都會一起刪掉。

- Windows 也可以在「設定」>「應用程式」>「已安裝的應用程式」找到它，按「解除安裝」。
- Linux 也可以執行 `~/.local/share/yoga-3d-city-relay/yoga-3d-city-relay remove`。

Claude 或 ChatGPT 裡的連接器要自己刪。ngrok 的帳戶不受影響。

## 哪些試過，哪些還沒有

2026-12-27，0.3.0 版：

- **試過：** 在 GitHub 的 Windows、Linux（一般和 ARM）、Mac（Apple 晶片和 Intel）電腦上，用真的下載檔走過打開、自動啟動的設定、當掉後自己再開、換新版、移除，最後什麼都沒留下。貼一個假的 authtoken，ngrok 有回答不認得。
- **還沒試過：** 真的重新登入電腦、三種電腦跳出來的警告畫面、真的 ngrok 帳戶、跟真的手機配對、從下載頁下載。警告畫面怎麼按，是照 Apple 和 Microsoft 的說明寫的。

---

# Personal relay: how to install

[中文](#個人中轉站安裝說明)

The personal relay is a small program on your own computer. When Claude or ChatGPT wants to operate the app on your phone, it asks this program, and the program passes that on to the phone. Once installed, it is there whenever the computer is on and you are logged in.

If you would rather not install anything, choose “Cloud relay” in the app. You don’t need this page then.

**What you need:** a Mac (macOS 13 or later), Windows 10 or 11, or an ordinary Linux computer; and an [ngrok](https://ngrok.com) account, the free plan is enough. You don’t need to install Node, Python or ngrok’s own program, and no administrator password is asked.

## 1. Download

On the [download page](https://github.com/WangChengYeh/MCPTunnelKit/releases/latest), take the one for your computer:

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 and later) | `yoga-3d-city-relay-VERSION-mac-arm64.zip` |
| Mac with Intel | `yoga-3d-city-relay-VERSION-mac-x64.zip` |
| Windows | `yoga-3d-city-relay-VERSION-windows-x64.exe` |
| Linux, ordinary computers | `yoga-3d-city-relay-VERSION-linux-x64.tar.gz` |
| Linux on ARM (a Raspberry Pi with a 64-bit system, for example) | `yoga-3d-city-relay-VERSION-linux-arm64.tar.gz` |

Not sure which Mac you have? Open the Apple menu, choose “About This Mac”, and see whether the chip or processor line says Apple or Intel.

## 2. Open it

It works the same on all three: open it once. It puts itself in place, starts by itself after you log in from now on, and opens its settings page in your browser.

### Mac

1. Double-click the zip. “Yoga 3D City Relay” appears.
2. Double-click it. When the Mac asks whether you are sure, click “Open”.
3. It moves into your own Applications folder, and the settings page opens. The first time can take a minute.

If the Mac says that the developer cannot be verified, or that it cannot check the app for malicious software: click “Done”, open System Settings > Privacy & Security, scroll down, click “Open Anyway”, and open it once more. Do this only for the file from the download page above.

### Windows

1. Double-click the exe.
2. If a blue “Windows protected your PC” appears, click “More info”, then “Run anyway”. It appears because this program has no paid Windows signature. Do this only for the file from the download page above.
3. The settings page opens by itself. To open it again later, look for “Yoga 3D City Relay” in the Start menu.

With Smart App Control turned on, Windows blocks programs without a signature, and there is no “Run anyway”. Don’t turn that protection off for this. Use “Cloud relay” in the app instead.

### Linux

1. Open a terminal in the folder with the download and run (use the name of your file):

   ```sh
   tar -xzf yoga-3d-city-relay-*-linux-x64.tar.gz
   ./yoga-3d-city-relay
   ```

2. The settings page opens by itself. If it doesn’t, paste the whole address from the terminal into a browser on this computer. To open it again later, look for “Yoga 3D City Relay” in the menu of apps.

It does not run on Linux systems that use musl, such as Alpine.

## 3. Give it an address

Your phone and the AI need an address to find your computer. A free ngrok account gives you one that never changes.

1. On the settings page, click “Open ngrok’s authtoken page”. If you have no account, sign up there first.
2. Copy “Your Authtoken”, paste it on the settings page and click “Connect”.
3. When it says “It can be reached from outside”, you are done.

The authtoken is like a password. Paste it only on this computer’s settings page and don’t send it to anybody. It is kept on this computer only.

A free account has one address. If another program is using it, the settings page says that it is in use somewhere else. Stop that program first, or use another account.

## 4. Pair it with your phone

1. On the settings page, click “Show a pairing code”. Use it within 10 minutes.
2. Open the app on your phone. In the menu, under “AI mode”, choose the cloud AI, then “Personal relay”.
3. Enter the address and the pairing code from the settings page together, and tap “Connect”.

You pair only once. The pairing code is only for your own phone. Don’t give it to anybody who asks for it.

## 5. Connect the AI

1. In Claude or ChatGPT, add a custom connector with the address in part 3 of the settings page. It ends in `/mcp`.
2. The AI opens a sign-in page. With a free ngrok address you see ngrok’s own notice first: click “Visit Site”.
3. Tap “Sign-in code” in the app on your phone and type that code on the sign-in page.

The app has to stay on the screen for the AI to reach it. It cannot be reached while the computer sleeps or is off.

## Remove it

Open the settings page, click “Remove from this computer” at the bottom, then “Remove”. The program, its settings, the sign-ins and the automatic start are all deleted.

- On Windows you can also find it under Settings > Apps > Installed apps and choose “Uninstall”.
- On Linux you can also run `~/.local/share/yoga-3d-city-relay/yoga-3d-city-relay remove`.

Delete the connector in Claude or ChatGPT yourself. Your ngrok account is not touched.

## What has been tried, and what has not

Version 0.3.0, on December 27, 2026:

- **Tried:** with the real download files, on GitHub’s Windows, Linux (ordinary and ARM) and Mac (Apple silicon and Intel) computers: opening it, the setting for the automatic start, coming back after a crash, a newer version over it, and removing it, with nothing left behind. With a made-up authtoken, ngrok answered that it does not know it.
- **Not tried yet:** logging in to the computer again, the warnings that the three systems show, a real ngrok account, pairing with a real phone, and downloading from the download page. The steps for the warnings follow what Apple and Microsoft say.
