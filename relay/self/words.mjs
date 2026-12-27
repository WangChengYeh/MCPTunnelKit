// What the program on a person's computer says, in both languages: the page shows the one its browser asks for, a dialog or a terminal shows both.
/** Something that went wrong, in words for the person. */
export class Said extends Error { constructor(zh, en) { super(`${zh}\n${en}`); this.zh = zh; this.en = en; } }
export const wordsOf = (error) => (error instanceof Said ? { zh: error.zh, en: error.en } : { zh: String(error?.message ?? error).slice(0, 300), en: String(error?.message ?? error).slice(0, 300) });

export const PAGE = {
  zh: { lang: 'zh-Hant', key: 'zh', what: '裝在這台電腦的個人中轉站：AI 問它，它轉給你的 App。', way: '1. 給它一個網址', ngrok: '用 ngrok 給你的固定網址，免費方案就有：', token: '在 ngrok 的網站開一個帳戶，複製「Your Authtoken」，貼在這裡。它只存在這台電腦。', tokenAt: '打開 ngrok 的 authtoken 那一頁',
    tokenBox: 'ngrok 的 authtoken', connect: '連上', other: '我自己有 https 網址', own: (port) => `把你的網址轉到這台電腦的 127.0.0.1:${port}，再填在這裡。`, ownBox: '你的 https 網址', use: '使用', look: '測試連線', change: '換網址',
    pair: '2. 讓 App 連上', pairHow: '按下去會出現配對碼，10 分鐘內在 App 裡用一次。', make: '顯示配對碼', scan: (app) => `在 ${app} 選「個人中轉站」，把網址和配對碼整串貼進去。這個圖裡是同一串字，手機能掃 QR 的話可以掃了再複製。`, qr: '網址和配對碼的 QR 圖', copyPair: '複製網址和配對碼', stop: '取消',
    care: '配對碼只給你自己的手機。別人叫你傳給他，不要給。', devices: '連上的裝置', ai: '3. 讓 AI 連上', aiHow: '在 Claude 或 ChatGPT 新增連接器，網址填：', copy: '複製', aiCode: '登入頁要登入碼時，在 App 按「登入碼」。', know: '知道一下',
    about: '電腦睡著或關機時，AI 連不到 App。這台電腦登入後它會自己啟動。經過它的內容不會存下來；用 ngrok 的網址時，內容會經過 ngrok。', licenses: '用到的程式和授權', remove: '從這台電腦移除', sure: '會停掉個人中轉站，刪掉它的設定和登入，AI 就連不到 App 了。', yes: '移除', no: '不要', bye: '已經移除，可以關掉這一頁。' },
  en: { lang: 'en', key: 'en', what: 'Your personal relay, on this computer: an AI asks it, and it passes that on to your app.', way: '1. Give it an address', ngrok: 'Use the fixed address that ngrok gives you. Its free plan has one:', token: 'Make an account on ngrok’s site, copy “Your Authtoken” and paste it here. It is kept on this computer only.', tokenAt: 'Open ngrok’s authtoken page',
    tokenBox: 'ngrok authtoken', connect: 'Connect', other: 'I have an https address of my own', own: (port) => `Forward your address to 127.0.0.1:${port} on this computer, then type it here.`, ownBox: 'Your https address', use: 'Use it', look: 'Test the connection', change: 'Change the address',
    pair: '2. Connect the app', pairHow: 'This shows a pairing code. Use it once in the app, within 10 minutes.', make: 'Show a pairing code', scan: (app) => `In ${app}, choose “Personal relay” and paste the address and the pairing code together. This picture holds the same text: if your phone can scan QR codes, scan it and copy the text.`, qr: 'QR code with the address and the pairing code', copyPair: 'Copy the address and code', stop: 'Cancel',
    care: 'The pairing code is only for your own phone. Do not give it to anybody who asks for it.', devices: 'Connected devices', ai: '3. Connect the AI', aiHow: 'Add a connector in Claude or ChatGPT with this address:', copy: 'Copy', aiCode: 'When the sign-in page asks for a sign-in code, tap “Sign-in code” in the app.', know: 'Good to know',
    about: 'While this computer sleeps or is off, an AI cannot reach the app. It starts by itself after you log in to this computer. What passes through it is not kept. With an ngrok address, it also passes through ngrok.', licenses: 'Software used and its licenses', remove: 'Remove from this computer', sure: 'This stops your personal relay and deletes its settings and sign-ins. AIs can no longer reach the app.', yes: 'Remove', no: 'Keep it', bye: 'It is removed. You can close this page.' },
};
/** The page's program says these as things change. */
export const LIVE = {
  zh: { old: '這一頁過期了，重新打開程式。', gone: '個人中轉站停了，重新打開程式。', reach: '從外面連得到。', far: '從外面連不到。', left: ['還有 ', ' 分鐘'], device: '裝置', here: '：連著', away: '：App 沒打開', ais: '可以操作它的 AI：', and: '、', none: '還沒有 AI 登入', forget: '不要這個裝置了' },
  en: { old: 'This page has expired. Open the program again.', gone: 'The relay has stopped. Open the program again.', reach: 'It can be reached from outside.', far: 'It cannot be reached from outside.', left: ['Minutes left: ', ''], device: 'Device', here: ': connected', away: ': the app is not open', ais: 'AIs that can operate it: ', and: ', ', none: 'No AI has signed in yet', forget: 'Forget this device' },
};
