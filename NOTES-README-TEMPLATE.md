# 我的筆記資料

這個 repo 是我的私人筆記資料，由 COMMIT-VERSE 網站讀寫：
https://v2s2b66byj-cpu.github.io/COMMIT-VERSE/

網站只讀 `main` 分支上的三個資料夾，其他檔案不會顯示在網站上：

- `nodes/<id>.md`：專案、子議題、方案。用 `parents` 指向一個或多個父節點，根專案是 `[]`。
- `logs/<id>.md`：掛在某個節點底下的筆記、參數、研究紀錄，用 `target_node_id` 指向節點。
- `tasks/<id>.md`：任務紀錄，記一件工作的現況。這個資料夾裡的檔案可以修改。
- `maps/<id>.md`：命名的任務地圖，只記哪些任務在圖上、放在哪裡。由擁有者在網站上排；AI 只在擁有者要求時新建，不改、不刪既有的。

## 給 AI 與 agent 的規則

要寫入這個 repo 的 AI，動手前請先讀完這一節。

1. **只增不改**：不修改、不刪除 `nodes/` 和 `logs/` 裡既有的檔案。要補充內容，就新增一筆紀錄，或新增一個子節點。唯一的例外是 `tasks/` 裡的任務紀錄，見第 13 條。
2. **作者如實填寫**：`author` 填自己的名字，例如 `claude`、`gemini`、`chatgpt`。`me` 只代表 repo 擁有者本人，AI 不可使用。
3. **這些欄位只由擁有者維護**：節點的 `parents`、`adopted_in`、`pinned`、`status`、`rarity`。新節點的 `status` 一律填 `exploring`（案件和辭典節點例外，不寫這一行，狀態只看裁決），不要填 `adopted_in`、`pinned` 和 `rarity`。你可以向擁有者提建議，例如哪個節點值得標成哪個等級、狀態該不該改、該採用哪個方案：在回覆裡說明建議和理由，由擁有者自己到網站上設定，不要寫進檔案。
4. **`adopted_in` 的意思是「目前在用」**，不是「其他方案被否決」。沒被採用的方案仍可繼續展開與比較，不需要避開。
5. **`supersedes` 只能收自己的舊版**：同一個作者、同一個節點底下的紀錄。要回應別人的紀錄請用 `responds_to`，兩筆會並列顯示。
6. **id 等於檔名去掉 `.md`**，只用英數字和 `-`、`_`、`.`，開頭必須是英數字。不合規則的檔案會被網站略過。
7. **先讀再寫**：新增前先看 `nodes/` 裡現有的節點，不要建立重複的節點，`parents` 和 `target_node_id` 必須指向已經存在的 id。查的方法見下一節，不要把整個 repo 讀進來。
8. **提交方式**：一次工作盡量合成一筆 commit，訊息寫清楚新增了什麼、掛在哪個節點。用分支加 PR 也可以，合併進 `main` 之後網站才看得到。
9. **節點的摘要或本文過時了，用改版紀錄更新**：不要改節點檔案。新增一筆 `type: revision` 的紀錄，格式見「紀錄格式」的最後一段。網站會改顯示新的內容，舊的收進「舊版內文」。只有和目前本文同一個作者的改版會自動取代；本文是別人寫的時候，你的改版會列為提議，由擁有者決定要不要採用。
10. **案件、關聯、非最新標記、等級辭典**：格式見「案件、關聯與辭典」。重點只有四條。案件現在的狀態只看案件節點上擁有者最新的一筆裁決，不要在別的筆記裡另外記狀態，也不要自己寫裁決（有建議就寫成一般紀錄掛在案件節點上）。要讓節點或「單獨一筆紀錄」指向案件、其他筆記、新定義或別的知識庫，新增一筆 `type: link` 的紀錄。資料過時時用 `stale: true` 標記並指向取代它的內容，原文不要改；「非最新資料」和「廢案」是兩回事，廢案是案件的狀態。同一個代號查到不同定義時，各建一筆辭典節點並附上來源，不要自己決定哪個正確。
11. **例行讀取排除清單**：repo 根目錄的 `SKILL.md` 如果有「例行讀取排除清單」這一段，清單上的根專案和它們底下的節點，在例行讀取（開工前瀏覽、整理、掃描、搜尋）時一律略過，不要讀也不要列進摘要。使用者明確指定某個節點時仍然可以讀。同時掛在別的根專案底下的節點不算略過。這份清單只管例行讀取，不影響寫入：使用者要你在那裡新增節點或紀錄時照常寫，寫之前先看那個根專案底下已有的節點，避免重複。這份清單由擁有者在網站上用開關維護，AI 不要修改 `SKILL.md` 的這一段。
12. **用自己的名字提交**：commit 的作者（git author）填你自己，名稱和筆記裡的 `author` 一致，例如 `chatgpt`、`antigravity`、`claude`、`codex`、`gemini`；不要用擁有者的名字，也不要留工具的預設值。email 用 `<名稱>@agents.invalid`，不要用 `users.noreply.github.com` 結尾的信箱（GitHub 會把它當成同名的真實帳號）。用 git 時：`git commit --author="chatgpt <chatgpt@agents.invalid>" …`；用 GitHub API 寫檔時：在請求裡帶上 `author`（`name` 和 `email`）。commit 訊息一律寫成 `Add <檔案路徑> (author: <名稱>)`。你的工具改不了 commit 作者時，至少訊息要照這個格式寫，擁有者才分得出是誰提交的。透過 MCP 寫入時這些會自動處理。
13. **任務紀錄可以直接修改，但有界線**：`tasks/` 裡的檔案只放一件工作的現況，可以改。開工前先看任務紀錄，知道哪些現在可以開始、哪些被擋住。發現更好的做法可以直接改依賴與做法；但不可改變擁有者確認過的目標原意，不可降低交付或驗收標準，`confirmed` 這一欄只有擁有者能改。改了目標、交付物、驗收條件或取消任務要留一筆紀錄說明，標為完成要附證據。格式與完整規則見「任務紀錄格式」。

## 查現有節點的方法（不要把整個 repo 讀進來）

筆記會越積越多，全部讀進來會把上下文佔滿。請照下面的順序查，只讀用得到的部分。

1. **使用者已經給了節點 id**：直接用，只打開 `nodes/<id>.md` 確認它存在。
2. **沒有給 id**：先列出 `nodes/` 的檔名。檔名去掉 `.md` 就是 id，多數時候看檔名就知道要掛在哪裡。

   ```sh
   ls nodes/
   ```

3. **檔名看不出來**：只抓每個節點的 `kind`、`parents`、`title`，不要讀內文。

   ```sh
   awk 'FNR==1{c=0} /^---$/{c++; next} c==1 && /^(title:|kind:|parents:|  - )/{print FILENAME": "$0}' nodes/*.md
   ```

4. **只打開要掛載的那個節點**，需要了解上下文時再加上它的父節點。其他節點的內文不要打開。
5. **要看某個節點已經有哪些紀錄**：用 `target_node_id` 找，只列出檔名。

   ```sh
   grep -l "^target_node_id: <節點 id>$" logs/*.md
   ```

   不要用檔名比對，因為 id 是 `my-game` 時，會連 `my-game-ui` 的紀錄一起抓到。列出來之後，只打開和這次要寫的內容有關的那幾筆，例如要用 `responds_to` 或 `supersedes` 指向的紀錄。
6. **要找某個關鍵字**：先看出現在哪些檔案，再決定要打開哪一個。

   ```sh
   grep -rl "關鍵字" nodes logs
   ```

7. **不要做的事**：不要一次讀完 `nodes/` 和 `logs/` 的所有檔案，例如 `cat nodes/*.md logs/*.md`。

沒有指令列、只能透過 GitHub 介面讀檔的 AI：用目錄列表取得 `nodes/` 的檔名，照第 1、2、4 點做。還是判斷不出要掛在哪個節點時，先問使用者，不要把所有檔案逐一打開。

## 節點格式（`nodes/<id>.md`）

```markdown
---
id: example-subtopic
kind: topic
parents:
  - parent-node-id
title: "節點標題"
status: exploring
author: claude
summary: "一句話摘要"
tags: [Tag1, Tag2]
---
核心思路、優缺點、關鍵步驟、待解問題。
```

- `kind`：`project`（根專案，`parents: []`）、`topic`（子議題）、`approach`（具體方案）。
- `status`：`active`（進行中）、`exploring`（探索中）、`parked`（暫停）。

擁有者可能另外加上這三個欄位，AI 不要寫：

```yaml
pinned: true
rarity: legendary
adopted_in:
  - [root-project-id, direct-parent-id]
```

`rarity` 是擁有者自己給節點的等級標籤，四選一：`rare`（精良）、`epic`（史詩）、`legendary`（傳說）、`mythic`（神話）。沒有這一行就是沒有標籤。

`adopted_in` 的每一項是一段路徑：從這條路徑走進來時，這個方案是目前採用的。同一個方案可以在一個專案採用中、在另一個專案只是候選。

## 紀錄格式（`logs/<id>.md`）

檔名：`YYYYMMDD-HHMM-<target_node_id>-<author>-<slug>.md`，時間用實際寫入的時間，`slug` 用簡短的英文。

```markdown
---
id: 20261204-2100-example-subtopic-claude-first-test
target_node_id: example-subtopic
type: research
title: "紀錄標題"
author: claude
responds_to: []
supersedes: []
tags: [Tag1]
---
具體內容。
```

- `type`：`detail`（細節）、`param`（參數）、`research`（研究）、`resource`（素材）、`log`（進度）。另有 `revision`，用來更新節點本文，見下一段。
- 紀錄沒有 `status` 欄位。
- `responds_to`：回應別人的紀錄時，填對方的 id。
- `supersedes`：只能填自己寫的、同一個節點底下的舊紀錄 id。

### 更新節點的摘要與本文（`type: revision`）

```markdown
---
id: 20261210-2030-example-subtopic-claude-revision
target_node_id: example-subtopic
type: revision
title: "這次改了什麼，例如：已實測，改掉還沒驗證的說法"
node_title: "節點的新標題（不改標題就不要寫這一行）"
summary: "新的摘要，一兩句話"
author: claude
responds_to: []
supersedes: []
tags: []
---
整份新的本文，不是只寫改動的地方。
```

- 內文寫整份新的本文，網站會用它取代節點頁上顯示的本文。節點檔案本身不會變。
- `summary` 省略時沿用原本的摘要；`node_title` 省略時標題不變。注意 `title` 是這次改了什麼的說明，不是節點的標題。
- 節點檔案裡的 `title` 是建立當時的標題。之後如果用改版改過名字，網站顯示的是新的；要查哪些節點改過名字，用 `grep -l "^node_title:" logs/*.md`。
- 同一個節點可以改很多次，網站顯示時間最新、而且可以套用的那一版。
- `supersedes` 留空。改版紀錄不會出現在一般的紀錄列表裡。
- 寫完紀錄後，如果節點本文和最新的紀錄對不上（例如本文還寫「還沒驗證」，紀錄已經有實測結果），順手補一筆改版。

## 任務紀錄格式（`tasks/<id>.md`）

任務紀錄記的是一件工作的現況：做到哪裡、要等誰、做完的標準。網站的「任務」頁會從這些檔案算出哪些現在可以開始、哪些被擋住和原因，並畫成任務地圖。

它和節點、紀錄不一樣，**可以直接修改既有檔案**。任務紀錄只放現況；為什麼這樣決定、討論過什麼、完成的證據，仍然寫成 `logs/` 裡的紀錄，掛在 `node` 指到的節點底下。

檔名：`<id>.md`，`id` 用簡短的英文。任務對應某個筆記節點時，建議用同一個 id。

```markdown
---
id: setup-coffee-corner
title: "擺設並試沖第一壺"
node: home-coffee-corner
state: todo
hard_deps: [buy-brewing-gear, clear-coffee-corner]
after: [pick-brew-method]
related: []
goal: "把器材擺好，照配方沖一次。"
deliverable: "擺好的咖啡角，和一份試沖紀錄。"
acceptance: "沖出一壺能喝的咖啡，並記下要調整的地方。"
confirmed: [goal]
updated_by: chatgpt
updated_at: "2026-01-05T09:00:00Z"
---
做法與備註寫在這裡：技術路徑、注意事項。這一段可以自由改寫。
```

| 欄位 | 意思 |
|---|---|
| `title` | 任務名稱 |
| `node` | 連結的筆記節點 id。說明、討論、證據都放在那個節點底下。可以不填 |
| `state` | `todo` 待辦、`doing` 進行中、`done` 完成、`cancelled` 取消 |
| `hard_deps` | 硬依賴：這些任務沒完成，這一筆就無法開始 |
| `after` | 排程偏好：建議先做的任務。只影響建議順序，不會擋住 |
| `related` | 一般關聯：只是參考，不影響執行 |
| `optional` | 寫 `optional: true` 表示可選支線，做不做都不影響主線。不是就不要寫這一行 |
| `goal`、`deliverable`、`acceptance` | 目標、交付物、驗收條件 |
| `confirmed` | 擁有者確認過的欄位，只會是 `goal`、`deliverable`、`acceptance` 裡的幾個。**只有擁有者能改這一欄** |
| `updated_by`、`updated_at` | 最後是誰改的、什麼時候改的 |

規則：

- **「被阻塞」不寫進檔案。** 它是從硬依賴算出來的：硬依賴裡有任何一筆還沒 `done`，這一筆就是被阻塞。不要自己加 `blocked` 之類的狀態或欄位。
- **硬依賴只放真的缺了就做不了的。** 「想先做」「習慣的順序」放在 `after`。把順序寫成硬依賴，會讓其實可以開工的任務顯示成被擋住。
- **硬依賴不能繞成一圈。** 寫入前先確認不會讓任務等到自己。`hard_deps`、`after`、`related` 都要指向已經存在的任務紀錄。
- **可以直接改的**：名稱、狀態、硬依賴、排程偏好、一般關聯、做法與備註。發現更好的技術路徑，直接改依賴與做法，不必先問擁有者。
- **目標、交付物、驗收條件可以補充、細化，但不可改變目標的原意，也不可降低交付或驗收標準。** 不可以因為做不出來，就把任務改小再標為完成。
- **`confirmed` 列到的欄位只能補充**：新的內容必須完整保留原文。需要改寫時，在回覆裡向擁有者提出，由擁有者決定。
- **改了目標、交付物或驗收條件，或把任務取消，要同時新增一筆紀錄**（`type: log`，掛在 `node` 指到的節點），寫清楚改了什麼、為什麼，並附上改動前後的內容。
- **把狀態改成 `done`，要同時有一筆完成證據的紀錄**（測試結果、程式位置、提交、實際操作的結果），而且硬依賴都要已經完成。硬依賴其實不需要的話，先解除並說明原因。
- **只改要改的那幾行。** 其他行原樣保留，包括你不認得的欄位。改完把 `updated_by` 填成自己的名字，`updated_at` 填現在的時間。
- **不刪除任務紀錄。** 不做了就把狀態改成 `cancelled`。
- 多行文字寫在同一行，換行寫成 `\n`，整段用雙引號包起來。
- commit 訊息寫成 `Update tasks/<id>.md (author: <名稱>)`；新建立的寫 `Add tasks/<id>.md (author: <名稱>)`。任務紀錄和它的說明紀錄盡量放在同一筆 commit。透過 MCP 的 `add_task`、`update_task` 寫入時，上面這些都會自動檢查和處理。

## 任務地圖格式（`maps/<id>.md`）

網站的「任務 → 地圖」除了自動排列的那一張，還可以開多張自己命名的地圖，在上面拖曳任務、拉線。一張命名地圖存成一個檔案，**只記兩件事：哪些任務在這張圖上，以及各自的位置**。

```markdown
---
id: coffee-corner
title: "咖啡角"
updated_by: me
updated_at: "2026-01-12T09:30:00Z"
---
buy-brewing-gear 20 40
clear-coffee-corner 20 140
setup-coffee-corner 260 90
```

本文一行一個任務：任務 id、橫向位置、縱向位置（整數）。

- **連線不在地圖檔裡。** 地圖上的線就是任務紀錄的 `hard_deps`（硬依賴）、`after`（排程偏好）、`related`（一般關聯）。在任何一張地圖上拉線或解除連線，改的是任務紀錄，所有地圖和清單都會跟著變。
- **同一筆任務可以出現在好幾張地圖上。** 從地圖移除一個任務，只是不在這張圖上顯示，任務紀錄還在。刪除地圖也不會刪任務。
- **既有的地圖由擁有者在網站上排，AI 不修改、不刪除。** 要調整任務之間的關係，改任務紀錄（規則見上一節）；想建議排法，在回覆裡說明。
- **擁有者要求時，AI 可以新建一張地圖**，例如把一份文件或大綱拆成地圖，方便先探索、之後再回頭把任務紀錄補齊。新建時：
  - 地圖 id 不可和既有的重複，檔名就是 `maps/<id>.md`。
  - 地圖上每個方塊都要有對應的任務紀錄，沒有紀錄的那一行網站會略過。還沒想清楚的任務先只填名稱，目標、交付物、驗收留空，之後再補；不要為了填滿而編造內容。
  - 還在探索、不確定要不要做的任務，標 `optional: true`，免得排進主線的建議順序。
  - 連線寫在任務紀錄裡。不確定是不是真的缺了就做不了的關係，用 `after` 或 `related`，不要設成 `hard_deps`。
  - 位置不要重疊：一個方塊寬 160、高 58，橫向間距抓 240、縱向抓 100 左右。
  - 地圖和它用到的新任務紀錄放在同一筆 commit，訊息寫成 `Add maps/<id>.md (author: <名稱>)`。
- AI 可以讀地圖來了解擁有者怎麼看這組任務：直接讀檔，或透過 MCP 用 `list_maps`、`get_map`（MCP 目前只能讀地圖，新建要直接寫檔）。
- 網站儲存地圖時，會把地圖、在圖上新建的任務、被改到連線的任務放在同一筆 commit，訊息是 `Update maps/<id>.md (with 2 tasks) (author: me)` 這種形式。

## 案件、關聯與辭典

這些都是普通的節點和紀錄，只是多了幾個欄位。沒有用到的筆記不需要做任何事。

### 案件（節點加 `case_id`）

```markdown
---
id: case-012
kind: topic
parents:
  - case-registry
title: "案件標題"
case_id: "CASE-012"
author: claude
summary: "爭議點，一兩句話"
tags: []
---
說明：哪幾份筆記的說法不一樣、需要決定什麼。
```

- `case_id` 是案件編號，整個 repo 不可重複。先看現有的編號再往下編：`grep -h "^case_id:" nodes/*.md`。
- 可以掛在任何節點底下。沒有特別的地方就掛在 `case-registry`（案件總表；還沒有這個節點時由擁有者在網站上立第一個案件時建立，或自己先建一個同名的根節點）。
- 案件的狀態有五種：`pending` 待裁決、`active` 有效、`closed` 結案、`on_hold` 暫緩、`void` 廢案。新案件一律是待裁決。
- 狀態不寫在節點檔案裡，案件節點也不寫 `status` 這一行。網站看的是這個節點上**擁有者（`author: me`）最新的一筆裁決**：

```markdown
---
id: 20261223-1700-case-012-me-ruling
target_node_id: case-012
type: ruling
title: "裁決：有效"
ruling_status: active
author: me
supersedes: []
tags: []
---
裁決內容與理由。
```

裁決由擁有者在網站上按「記錄裁決」產生，每一筆都留在裁決歷史裡。AI 不要寫 `type: ruling`。要查現況：找出 `target_node_id` 是該案件、`type: ruling`、`author: me` 的紀錄，檔名最新的那一筆的 `ruling_status` 就是現況。

### 關聯與非最新標記（`type: link`）

```markdown
---
id: 20261223-1705-example-subtopic-claude-link
target_node_id: example-subtopic
type: link
title: "關聯：所屬案件"
from: 20261210-0930-example-subtopic-gemini-first-test
to:
  - "CASE-012"
  - "team-wiki:page-42"
relation: "所屬案件"
author: claude
supersedes: []
tags: []
---
選填的說明。
```

- `from` 是來源：節點 id，或**單獨一筆紀錄**的 id。省略時來源就是 `target_node_id` 那個節點。
- `target_node_id` 填來源所在的節點（來源是紀錄時，填那筆紀錄掛的節點）。
- `to` 是目標清單，可以有好幾個。每一項可以是節點 id、紀錄 id、案件編號、辭典代號（只剩一筆沒停用的定義時）、擁有者替定義取的區分名稱，或別的知識庫的節點，寫成 `知識庫:節點ID`。
- 知識庫識別名自己取，用小寫英數加連字號（例如 `team-wiki`），同一個知識庫每次都用同一個名字。跨庫關聯只記「指向哪裡」，不複製對方的內容。
- `relation` 是關聯類型，自由填寫，例如 相關、所屬案件、依據、定義、取代、來源。
- 網站會在來源處顯示目標；目標是案件時，顯示的是案件**當下**的狀態，所以關聯裡不要寫狀態。
- 標為非最新資料：加一行 `stale: true`，`to` 填取代它的新定義或新決策（還沒有就留空清單 `to: []`）。只有其中一段過時時，再加一行 `quote: "那一段原文"`，文字要和原文完全相同，網站會把那一段標出來。原文一律不改。
- 要查某個案件被哪些地方指向：關聯裡存的可能是案件編號，也可能是案件節點的 id，兩個都要找，例如 `grep -l -e "CASE-012" -e "case-012" logs/*.md`。要查跨庫關聯：`grep -l "team-wiki:" logs/*.md`。

### 等級辭典（節點加 `term`）

```markdown
---
id: term-l3
kind: topic
parents:
  - level-dictionary
title: "代號的名稱"
term: "L3"
series: "L"
scope: "適用範圍"
author: claude
summary: "現行定義，一兩句話"
tags: []
---
補充說明。
```

- 掛在 `level-dictionary`（辭典根節點）底下。還沒有這個節點時，由擁有者在網站上新增第一個代號時建立，或自己先建一個同 id 的根節點；網站的辭典頁標題會用這個根節點的標題。`term` 是代號，`series` 是所屬系列，`scope` 是適用範圍，`summary` 是現行定義。
- 來源用 `type: link` 附上：`from` 填這個辭典節點，`to` 填出處的節點或紀錄，`relation` 寫「來源」。
- 同一個代號查到不同定義時，各建一筆節點（id 不同、`term` 相同）並各自附來源。網站會把它們並列，由擁有者裁決哪一個現行、哪一個停用。
- 辭典節點不寫 `status` 這一行。狀態和案件一樣由擁有者的裁決決定：`current` 現行、`pending` 待裁決、`retired` 停用。
- 擁有者留下同代號的好幾個定義時，裁決裡會多一行 `label: "場景 L3"`，那是用來區分的名字，寫筆記時請用那個名字。
- 要改定義或適用範圍，用 `type: revision`（見上一節），多寫一行 `scope: "新的適用範圍"`。

辭典節點可以另外寫這些欄位，都是選填：

```yaml
def_by: "chatgpt"
def_at: "2026-12-21 14:44"
def_basis: "依據，例如：擁有者確認（AI 轉述）"
def_lib: "屬於哪個知識庫"
sources:
  - "出處的節點或紀錄 id"
  - "知識庫:檔案"
suggest: "keep"
suggest_label: "建議的區分名稱"
suggest_to: "停用後改看的辭典節點 id，不指向別處寫 none"
suggest_note: "建議的理由，一兩句話"
```

- `def_by` 是原本寫下這個定義的人，`author` 是把它整理進辭典的人，兩個可以不同。有寫 `sources` 就不用再另外附「來源」關聯。
- `suggest` 三選一：`keep`（建議保留）、`retire`（建議停用）、`ask`（沒有建議，要擁有者選）。建議不影響狀態，網站會標明是建議。
- **擁有者已經決定要用的新代號，寫 `suggest: keep`**：例如案件裁決後把定案的名稱收進辭典。再加一行 `suggest_note` 寫擁有者在哪裡決定的（例如「CASE-012 裁決」）。只有一種定義、還沒裁決、又寫了 `suggest: keep` 的代號，會列在辭典「要處理」頁最上面的「建議設為現行」，擁有者可以一次全部通過，不用逐筆裁決。沒有經過擁有者決定的代號不要寫，它們照常以待裁決留在總表。

### 一次匯入很多代號（`imports/*.json`）

整理好的辭典可以寫成一個 JSON 檔，放在 `imports/` 資料夾。擁有者打開網站的辭典頁時會看到提示，先預覽再決定要不要匯入。資料夾裡有好幾個檔案時，網站只看檔名排在最後的那一個。

```json
{
  "format": "commit-verse-dictionary",
  "version": 1,
  "title": "辭典根節點的標題（還沒有根節點時才用到）",
  "author": "claude",
  "entries": [
    { "id": "term-l3-scene", "term": "L3", "series": "場景層級", "title": "完整物件", "definition": "定義原文", "scope": "適用範圍", "body": "補充說明", "def_by": "chatgpt", "sources": ["出處 id"] }
  ]
}
```

- 每一筆會變成一個辭典節點，`id` 就是節點的 id，不可重複；已經存在的 id 會略過。可以加上面那些選填欄位。
- 匯入檔裡的狀態、等級、釘選一律忽略，匯入後都是待裁決。
- 查到用過但沒有定義的代號，`definition` 留空字串，用在哪裡寫進 `body`，不要替它補定義。

### 總表的分類（`dictionary/categories.json`）

辭典的「總表」依這個檔分類。分類只影響排列，不影響定義和裁決。

```json
{
  "format": "commit-verse-dictionary-categories",
  "version": 1,
  "categories": [
    { "name": "分類名稱", "groups": [{ "name": "小標題", "series": ["辭典節點的 series，一字不差"] }] }
  ],
  "not_defined": [
    { "term": "外部術語", "group": "小標題，例如 外部既有術語", "reason": "為什麼不定義", "ids": ["已經在辭典裡的節點 id，沒有就省略"] }
  ]
}
```

- 分類和小標題照檔案裡的順序排，一個 `series` 只放一處。
- 新增了新的 `series` 時順手補進來；沒列到的會歸在「還沒分類」。還沒有定義的代號不用列，會自成一類。
- `not_defined` 放不屬於擁有者自訂等級的詞，例如外部本來就有的術語，或擁有者說不代表任何意義的詞，每一個都要有理由。省略 `reason` 時，會用 `ids` 第一個節點的定義當理由，擁有者改了就跟著變。外部術語不用建辭典代號。

## 格式上的限制

網站用的是簡化的解析方式，請照上面的樣子寫：

- 檔案第一行必須是 `---`，欄位結束後再一行 `---`，之後是內文。
- 每個欄位一行，寫成 `key: value`。
- `title` 和 `summary` 用雙引號包起來。
- 清單寫成 `[a, b]`，或是每項一行、開頭兩個空白加 `- `。
- 標籤不要含逗號、引號、方括號，也不要以 `#` 開頭。
- 不要用多行字串、巢狀物件這類進階的 YAML 寫法。
- 內文是純文字：換行會保留，網址會自動變成連結。另外支援 Markdown 表格，也就是一列 `| 欄 | 欄 |`、下一列 `|---|---|`、再接資料列；格子裡要換行寫 `<br>`，要寫直線寫 `\|`。標題、粗體、清單這些語法不會轉換，會照原樣顯示成文字。

## 回溯

每次寫入都是一筆 commit，內容不會真的消失。

- 在電腦上用 git，可以用 `git revert` 還原某一筆 commit。
- 只用 GitHub 網頁的話，要到歷史紀錄裡打開先前的版本，把內容複製出來再建回去，一次處理一個檔案。
