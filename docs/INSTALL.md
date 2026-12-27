# 個人中轉站：安裝說明

[English](#personal-relay-how-to-install)

個人中轉站是裝在你自己電腦上的小程式。Claude 或 ChatGPT 要操作你手機上的 App 時，先問它，它再轉給手機。裝好以後，電腦開著、你登入了，它就在。

不想裝東西的話，App 裡選「雲端中轉站」就好，不用這份說明。

**要準備：** Mac（macOS 13 以上）、Windows 10 或 11，或一般的 Linux 電腦；一個 [ngrok](https://ngrok.com) 帳戶，免費方案就可以。不用裝 Node、Python 或 ngrok 的程式，也不用系統管理員的密碼。

## 1. 下載

到 [下載頁](https://github.com/WangChengYeh/MCPTunnelKit/releases/latest)，選你的電腦那一個：

| 電腦 | 檔案 |
| --- | --- |
| Mac，Apple 晶片（M1 以後） | `yoga-3d-city-relay-版本-mac-arm64.zip` |
| Mac，Intel | `yoga-3d-city-relay-版本-mac-x64.zip` |
| Windows | `yoga-3d-city-relay-版本-windows-x64.exe` |
| Linux，一般電腦 | `yoga-3d-city-relay-版本-linux-x64.tar.gz` |
| Linux，ARM（例如樹莓派的 64 位元系統） | `yoga-3d-city-relay-版本-linux-arm64.tar.gz` |

## 2. 打開

每一種都一樣：打開一次，它會把自己放好、設成登入後自動啟動，再用瀏覽器打開設定頁。

### Mac

不知道是哪一種 Mac：按左上角的蘋果選單 >「關於這台 Mac」。寫「晶片 Apple M…」的拿 mac-arm64，寫「處理器 … Intel」的拿 mac-x64。

1. 點兩下下載的 zip，旁邊會多一個「Yoga 3D City Relay」。
2. 點兩下「Yoga 3D City Relay」。Mac 問「是從網際網路下載的 App，確定要打開嗎？」時，按「打開」。這個程式有 Apple 的公證，不會說「無法驗證開發者」；說了的話，不要打開，檔案可能不是從上面那個下載頁來的。
3. 設定頁會自己打開。它會把自己放到你自己的「應用程式」檔案夾（`~/Applications`），之後在那裡點兩下就能再打開它。下載的 zip 和解開的那一個可以丟掉。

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
3. 按「掃 QR code」，對著設定頁上的圖。掃一次就連上，不用打字。

App 裡沒有「掃 QR code」的話，是比較舊的版本：把設定頁上的網址和配對碼整串填進去，按「連上」。

配對只要做一次。配對碼只給你自己的手機，別人叫你傳給他，不要給。

## 5. 讓 AI 連上

1. 在設定頁第 3 格按「加到 Claude」。Claude 的新增畫面會打開，名字和網址都填好了，看過再按新增和連接。用 ChatGPT 或別的 AI 時，按「複製網址」，自己新增連接器貼上，最後面有 `/mcp`。
2. AI 會打開登入頁。用 ngrok 的免費網址時，會先看到 ngrok 的提醒頁，按「Visit Site」。
3. 登入頁上有一個數字，手機的 App 會問「允許 Claude 操作？」，按一樣的數字就好。登入頁自己會繼續。

用同一支手機登入時：記住登入頁上的數字，打開 App 按它，再回到登入頁。手機沒有問的話，在登入頁按「改用登入碼」，再把 App 的「登入碼」輸入進去。

不是你開始的登入，按「不是我」。

登入頁說「連接器的網址不對」時，是 AI 裡存著舊的網址：把那個連接器刪掉，再按一次「加到 Claude」。

App 要留在畫面上，AI 才連得到。電腦睡著或關機時也連不到。

## 換新版

下載新的那一個，照第 2 步打開一次就好。網址、配對過的手機和登入過的 AI 都會留著，不用再掃一次。版本寫在下載的檔名裡。

## 移除

打開設定頁，最下面按「從這台電腦移除」，再按「移除」。程式、設定、登入和自動啟動都會一起刪掉。

- Mac 也可以把 `~/Applications` 裡的「Yoga 3D City Relay」丟到垃圾桶，但設定和自動啟動會留著，用設定頁比較乾淨。
- Windows 也可以在「設定」>「應用程式」>「已安裝的應用程式」找到它，按「解除安裝」。
- Linux 也可以執行 `~/.local/share/yoga-3d-city-relay/yoga-3d-city-relay remove`。

Claude 或 ChatGPT 裡的連接器要自己刪。ngrok 的帳戶不受影響。

## 哪些試過，哪些還沒有

0.4.0 版：

- **2026-12-28 在一台 Apple 晶片的 Mac 上試過：** 從 0.2.0 換成新版，用真的 iPhone 掃 QR 配對，真的 Claude 登入並操作 App，都成功。
- **Intel 的 Mac：** 只檢查過 Apple 的簽章和公證，還沒有在 Intel 的 Mac 上打開過。
- **2026-12-27 試過：** 在 GitHub 的 Windows 和 Linux（一般和 ARM）電腦上，用真的下載檔走過打開、自動啟動的設定、當掉後自己再開、換新版、移除，最後什麼都沒留下。貼一個假的 authtoken，ngrok 有回答不認得。
- **上一版（0.3.0）在一台 Mac 上試過：** 真的 ngrok 網址，跟真的 Android 手機配對，真的 Claude 用登入碼登入並操作 App。
- **還沒試過：** 在手機上按數字登入、「加到 Claude」這個按鈕；在 Windows 和 Linux 上用真的 ngrok 帳戶；系統跳出來的警告畫面；真的重新登入電腦。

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

## 2. Open it

It works the same on all of them: open it once. It puts itself in place, starts by itself after you log in from now on, and opens its settings page in your browser.

### Mac

Not sure which Mac you have? Choose Apple menu > “About This Mac”. If it says “Chip Apple M…”, take mac-arm64; if it says “Processor … Intel”, take mac-x64.

1. Double-click the downloaded zip. A “Yoga 3D City Relay” appears next to it.
2. Double-click “Yoga 3D City Relay”. When the Mac asks whether you are sure you want to open an app downloaded from the internet, click “Open”. The program is notarized by Apple, so the Mac does not say that it cannot verify the developer. If it does say that, don’t open it: the file may not be from the download page above.
3. The settings page opens by itself. The program moves itself into your own Applications folder (`~/Applications`); double-click it there to open it again later. You can throw away the zip and the copy next to it.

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
3. Tap “Scan QR code” and point the phone at the picture on the settings page. One scan connects it, with nothing to type.

If the app has no “Scan QR code”, it is an older version: enter the address and the pairing code from the settings page together, and tap “Connect”.

You pair only once. The pairing code is only for your own phone. Don’t give it to anybody who asks for it.

## 5. Connect the AI

1. In part 3 of the settings page, click “Add to Claude”. Claude’s form opens with the name and the address filled in. Look at it, then add and connect it there. With ChatGPT or another AI, click “Copy the address”, add a connector there yourself and paste it. It ends in `/mcp`.
2. The AI opens a sign-in page. With a free ngrok address you see ngrok’s own notice first: click “Visit Site”.
3. The sign-in page shows a number, and the app on your phone asks whether to let Claude operate it. Tap the same number. The sign-in page goes on by itself.

If you are signing in on that same phone: remember the number on the sign-in page, open the app, tap it, and go back to the sign-in page. If the phone does not ask, choose “Use a sign-in code instead” on the sign-in page and type the “Sign-in code” from the app.

If you did not start the sign-in, tap “This wasn’t me”.

If the sign-in page says that the connector’s address is wrong, the AI still has an old address: remove that connector and click “Add to Claude” again.

The app has to stay on the screen for the AI to reach it. It cannot be reached while the computer sleeps or is off.

## Get a newer version

Download the new one and open it once, as in step 2. The address, the phones you paired and the AIs that signed in all stay, so there is nothing to scan again. The version is in the name of the download.

## Remove it

Open the settings page, click “Remove from this computer” at the bottom, then “Remove”. The program, its settings, the sign-ins and the automatic start are all deleted.

- On a Mac you can also drag “Yoga 3D City Relay” from `~/Applications` to the Trash, but its settings and the automatic start stay behind, so the settings page is cleaner.
- On Windows you can also find it under Settings > Apps > Installed apps and choose “Uninstall”.
- On Linux you can also run `~/.local/share/yoga-3d-city-relay/yoga-3d-city-relay remove`.

Delete the connector in Claude or ChatGPT yourself. Your ngrok account is not touched.

## What has been tried, and what has not

Version 0.4.0:

- **Tried on a Mac with Apple silicon, on December 28, 2026:** going from 0.2.0 to the new version, pairing a real iPhone by scanning the QR code, and the real Claude signing in and operating the app. All worked.
- **Macs with Intel:** only Apple’s signature and notarization were checked. It has not been opened on an Intel Mac yet.
- **Tried on December 27, 2026:** with the real download files, on GitHub’s Windows and Linux (ordinary and ARM) computers: opening it, the setting for the automatic start, coming back after a crash, a newer version over it, and removing it, with nothing left behind. With a made-up authtoken, ngrok answered that it does not know it.
- **Tried with the version before (0.3.0) on a Mac:** a real ngrok address, pairing with a real Android phone, and the real Claude signing in by a sign-in code and operating the app.
- **Not tried yet:** signing in by tapping the number on the phone, and the “Add to Claude” button; a real ngrok account on Windows and Linux; the warnings that the systems show; and logging in to the computer again.
