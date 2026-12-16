# 我的筆記資料

這個 repo 是我的私人筆記資料，由 COMMIT-VERSE 網站讀寫：
https://v2s2b66byj-cpu.github.io/COMMIT-VERSE/

網站只讀 `main` 分支上的兩個資料夾，其他檔案不會顯示在網站上：

- `nodes/<id>.md`：專案、子議題、方案。用 `parents` 指向一個或多個父節點，根專案是 `[]`。
- `logs/<id>.md`：掛在某個節點底下的筆記、參數、研究紀錄，用 `target_node_id` 指向節點。

## 給 AI 與 agent 的規則

要寫入這個 repo 的 AI，動手前請先讀完這一節。

1. **只增不改**：不修改、不刪除 `nodes/` 和 `logs/` 裡既有的檔案。要補充內容，就新增一筆紀錄，或新增一個子節點。
2. **作者如實填寫**：`author` 填自己的名字，例如 `claude`、`gemini`、`chatgpt`。`me` 只代表 repo 擁有者本人，AI 不可使用。
3. **這些欄位只由擁有者維護**：節點的 `parents`、`adopted_in`、`pinned`、`status`、`rarity`。新節點的 `status` 一律填 `exploring`，不要填 `adopted_in`、`pinned` 和 `rarity`。你可以向擁有者提建議，例如哪個節點值得標成哪個等級、狀態該不該改、該採用哪個方案：在回覆裡說明建議和理由，由擁有者自己到網站上設定，不要寫進檔案。
4. **`adopted_in` 的意思是「目前在用」**，不是「其他方案被否決」。沒被採用的方案仍可繼續展開與比較，不需要避開。
5. **`supersedes` 只能收自己的舊版**：同一個作者、同一個節點底下的紀錄。要回應別人的紀錄請用 `responds_to`，兩筆會並列顯示。
6. **id 等於檔名去掉 `.md`**，只用英數字和 `-`、`_`、`.`，開頭必須是英數字。不合規則的檔案會被網站略過。
7. **先讀再寫**：新增前先看 `nodes/` 裡現有的節點，不要建立重複的節點，`parents` 和 `target_node_id` 必須指向已經存在的 id。查的方法見下一節，不要把整個 repo 讀進來。
8. **提交方式**：一次工作盡量合成一筆 commit，訊息寫清楚新增了什麼、掛在哪個節點。用分支加 PR 也可以，合併進 `main` 之後網站才看得到。
9. **節點的摘要或本文過時了，用改版紀錄更新**：不要改節點檔案。新增一筆 `type: revision` 的紀錄，格式見「紀錄格式」的最後一段。網站會改顯示新的內容，舊的收進「舊版內文」。只有和目前本文同一個作者的改版會自動取代；本文是別人寫的時候，你的改版會列為提議，由擁有者決定要不要採用。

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
