# COMMIT-VERSE
AI-Powered Personal Universe

Ideas are committed. Knowledge evolves.

A universe shaped by human ideas, AI collaboration, and continuous evolution.

---

## 這是什麼

一個手機上也好用的個人筆記網站，用樹狀結構整理很多個專案的想法，並把不同 AI 給的方案放在一起比較。

**網址：https://v2s2b66byj-cpu.github.io/COMMIT-VERSE/**

- 這個 repo 只放網站程式（`index.html`），**不含任何人的筆記**。
- 每個人的筆記存在自己的私人 GitHub repo，網站用你自己的金鑰（Token）去讀寫。
- 所以大家可以共用同一個網址，各自看到的只有自己的內容。

## 先試玩

直接打開上面的網址，會看到三個範例專案。可以隨意點、新增、刪除，這些變更只存在你自己的瀏覽器，不會影響任何人。玩亂了，到右上角齒輪按「清空暫存」就會恢復原狀。

## 開始放自己的內容

只需要做一次，大約十分鐘。你需要一個 GitHub 帳號，免費的就可以。

下面的步驟請用瀏覽器開 github.com 操作，GitHub 的手機 App 做不了這些設定。

### 第一步：建一個私人 repo 放筆記

1. 登入 GitHub，按右上角的「+」→ New repository。
2. Repository name 填 `project-notes`，或任何你喜歡的英文名稱。
3. 選 **Private**。
4. 勾選 Add a README file。
5. 按 Create repository。

### 第二步：產生一組 Token

Token 是讓網站能讀寫你那個 repo 的金鑰。

1. 按右上角頭像 → Settings。
2. 左側選單拉到最下面，點 Developer settings。
3. 點 Personal access tokens → Fine-grained tokens → Generate new token。
4. Token name 隨意填，例如 `notes`。
5. Expiration 選一個期限。到期後要重新產生一組。
6. Repository access 選 **Only select repositories**，只勾第一步建的那個 repo。
7. Permissions → Repository permissions 裡找到 **Contents**，改成 **Read and write**。其他都不要動。
8. 按 Generate token。
9. 畫面上會出現 `github_pat_` 開頭的一長串，**馬上複製起來**。離開這一頁就再也看不到了。

如果沒複製到：回到這組 Token 的頁面按 Regenerate token，就會產生新的一串。

### 第三步：在網站上連線

1. 打開網站，點右上角的齒輪。
2. 填入四個欄位：
   - GitHub 帳號：你的 GitHub 使用者名稱
   - 倉庫名稱：第一步取的名字，例如 `project-notes`
   - 分支：`main`
   - Token：貼上剛才複製的那一串
3. 按「儲存並連線」。

看到「已連上 你的帳號/project-notes（私人）」就完成了。首頁會變成空的，按右下角的「+ 新增」建立第一個專案。

## 怎麼用

**結構**

- **專案**底下可以有**子議題**，子議題底下再放子議題或**方案**，層數不限。
- 每個節點底下可以掛**紀錄**：筆記、參數、研究、進度。
- 同一個節點可以同時掛在好幾個專案底下（在節點頁按「掛載現有」），改一處，各處同步。

**新增內容**

- 「+ 新增」→「手打筆記」：自己寫的內容，會標成「我寫的」。
- 「+ 新增」→「貼上 AI 產出」：把 AI 照格式寫好的內容貼進來，會標上是哪個 AI 寫的。

**管理**

- 點節點頁的狀態標籤可以改狀態（進行中、探索中、暫停），或刪除節點。
- 「設為本路徑採用」：標記在這個專案裡目前用的是哪個方案。同一個方案在別的專案可以不採用。
- 「釘選首頁」：把常用的節點放在首頁上方。

**連結**

- 筆記裡的網址可以直接點開。
- YouTube 連結會顯示縮圖，點一下在原地播放。
- X 和 Threads 的貼文連結會顯示一張卡片，點「載入預覽」才會把貼文內容載進來。

**找東西**

- 搜尋會找標題、內文和紀錄，結果會顯示符合的片段。
- 下方的「全部節點」可以切成「樹狀」，一次看完所有專案的結構。
- 節點頁的「子孫總數」可以預覽底下整棵樹。

**跟 AI 一起用**

- 節點頁的「複製遞迴 AI Context」會把這個節點和底下的內容整理成一份文字，貼給任何 AI 就能接著討論。裡面已經附了格式規則，AI 會照著回覆。
- AI 回覆後，把它的輸出貼到「+ 新增 → 貼上 AI 產出」。

## 常見問題

**換手機或換瀏覽器，筆記會不見嗎？**
不會。筆記在你的 GitHub 私人 repo 裡。只是新裝置要再做一次第三步，把帳號、repo 名稱和 Token 填進去。Token 如果沒有另外存下來，就重新產生一組。

**網站顯示「Token 無效或已過期」**
Token 到期了。照第二步重新產生一組，到齒輪頁貼上新的就好，筆記不受影響。

**網站顯示「找不到 repo」**
檢查齒輪頁的帳號和 repo 名稱有沒有打錯，以及產生 Token 時有沒有勾到那個 repo。

**網站顯示「這個 repo 是公開的」**
你的筆記 repo 被設成 Public 了，任何人都看得到。到 GitHub 上那個 repo 的 Settings，拉到最底部把它改成 Private。

**沒有網路的時候可以用嗎？**
可以看上次讀到的內容。離線時新增的東西會先存在瀏覽器裡，齒輪圖示上會出現數字；有網路後到齒輪頁按「全部推送到 GitHub」。

**刪錯了怎麼辦？**
每一次寫入和刪除都會留在 GitHub 的歷史紀錄裡，內容不會真的消失，但在 GitHub 網頁上要逐個檔案找回來，比較費工。所以刪除前網站會先列出會刪掉什麼，並要求輸入「刪除」確認。

**我的筆記安全嗎？**

- 筆記只存在你自己的私人 repo，別人看不到。
- Token 只存在你填寫的那個瀏覽器裡，不會傳到 GitHub 以外的地方。網站被設定成只能把資料送到 GitHub。
- YouTube、X、Threads 的預覽是放在隔離的框架裡顯示的，它們讀不到你的筆記和 Token。不過載入預覽時，那個平台會知道有人看了這則內容，所以 X 和 Threads 要你點了才載入。
- Token 只開了單一 repo 的讀寫權限。萬一外洩，影響範圍只有那個筆記 repo，到 GitHub 把那組 Token 刪掉就失效了。
- 要知道的一點：能修改這個網站程式的人，理論上可以改出一個會偷 Token 的版本。所以請只使用你信任的人維護的網址。不放心的話，可以把這個 repo 複製（Fork）一份到自己的帳號，開啟自己的 GitHub Pages。

**想讓 AI 直接把筆記寫進我的 repo**
可以，但每個 AI 都要各自連結你的 GitHub 帳號，並獲得那個筆記 repo 的授權。這樣寫入的內容不會經過網站的檢查，所以建議先把本 repo 裡 `NOTES-README-TEMPLATE.md` 的內容，貼到你自己筆記 repo 的 README。那份文件寫了給 AI 看的規則和檔案格式。

## 給維護者

- 更新網站：用新的 `index.html` 取代舊的，一兩分鐘後生效。
- 網站是單一檔案，不需要編譯，樣式和圖示都已經包在裡面。
- 筆記的檔案格式見 `NOTES-README-TEMPLATE.md`。
