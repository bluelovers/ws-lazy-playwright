# Wenku8 實作 API 對照報告

對照本套件新實作與兩份既有實作，範圍為 **API 實作缺漏** 與 **回傳欄位差異**。

## 1. 對照對象

| 代稱 | 位置 | 基礎 |
| :--- | :--- | :--- |
| 新實作 | `packages/wenku8-api2/lib/`（本套件） | `lazy-playwright-impl`（`AbstractBrowserAutomation` / `createBrowserAutomation`） |
| Playwright 版 | `ws-rest-playwright/packages/wenku8-api2/lib/index.ts`（`Wenku8Client2`） | `@bluelovers/playwright-util`（`INewBrowser`） |
| 舊 HTTP 版 | `ws-rest/packages/wenku8-api/lib/index.ts`（`Wenku8Client`） | `restful-decorator` + JSDOM + axios |

## 2. API 清單對照

| API | 舊 HTTP 版 | Playwright 版 | 新實作 | 說明 |
| :--- | :--- | :--- | :--- | :--- |
| `articleList` | ✓ | ✓ | ✓ | 新實作支援 `page` / `fullflag` / `class` / `initial` 參數（`class` / `initial` 為新實作獨有） |
| `articleToplist`（排行榜 + `sort`） | ✓ | ✓ | ✓ | 排序值取自站台導覽列實際選項（13 種） |
| `articleListAll` / `articleToplistAll`（多頁聚合） | ✓ | ✗ | ✓ | 翻頁合併、`uniqById` 去重、`delay` / `throwError`；總頁數或空頁自動停止 |
| `search`（關鍵字搜尋） | ✓ | ✗ | ✓ | 以 `urlencode3` GBK 編碼 `searchkey`（站台以 GBK 解析 `$_GET`，UTF-8 會亂碼） |
| `bookInfo` | ✓ | ✓ | ✓ | 錯誤處理不同，見 §4.3 |
| `bookChapters` | ✓ | ✓ | ✓ | URL 與必填參數不同，見 §4.4 |
| `bookInfoWithChapters` | ✓ | ✓ | ✓ | 兩請求間 1500ms 緩衝以避免頻率限制 |
| `getChapter` | ✓ | ✓ | ✓ | 回傳欄位與內文處理不同，見 §4.5 |
| `loginByForm` / `isLogin` | ✓ | ✓ | ✓ | 登入成功後持久化 Session，供 `storage.restore` 後續啟動還原 |
| `gotoHomeMaybe` / 公開 `goto` | ✗ | ✓ | ✗（僅 protected `_goto`） | |
| 自動模式（URL 變化分派 `onData` / `onError`、重試、`startAutoMode` 等） | ✗ | ✓ | ✗ | Playwright 版獨有 |
| `addUrlPattern` / `removeUrlPattern` / `getAutoStatus` | ✗ | ✓ | ✗ | 新實作為固定 `WENKU8_URL_PATTERNS`（可 import 後自行擴充比對，但無註冊 API） |
| `tags()`（標籤頁） | ✓（`throw Not implemented`） | ✗ | ✓（實際解析分組） | 新實作為三版中唯一真正解析 Tags 分組者 |
| `cookiesRemoveTrack` | ✓ | ✗ | ✗ | 舊 HTTP 獨有 |
| 資源生命週期（`cleanup`、storage 儲存、page / browser 關閉自動清理） | ✗（靠 HTTP cache） | ✓ | 部分（僅 `close()` → `automation.close()`；storage 交由 `lazy-playwright-impl` 的 storage manager） | |
| 請求快取（`@CacheRequest` 6h） | ✓ | ✗ | ✗ | 舊 HTTP 獨有 |

### 2.1 新實作獨有

- `createWenku8Client(options?)` 工廠（基於 `createBrowserAutomation`，自動完成 Cookie 初始化）。
- URL 模組化：`matchWenku8Url` / `buildWenku8ArticleListUrl` / `buildWenku8BookInfoUrl` / `buildWenku8ReaderUrl` / `WENKU8_URL_PATTERNS`（兩舊版皆內嵌於類別方法）。
- `articleList` 回傳 `params`（本次查詢參數）——Playwright 版亦有 `params`（match group），舊 HTTP 版無。
- `search` 以 `urlencode3` 直接組裝 GBK query；`tags()` 為實際分組解析（舊 HTTP 版僅 `throw` stub）。
- 解析容錯：卷結構異常（`ccss` 先於 `vcss`）正規化為 `volume_order: 0`；章節連結無匹配時 `chapter_id` 回傳 `''` 而非拋錯。

## 3. 缺漏小結

原缺漏的 `articleToplist`（含 `sort`）、`bookInfoWithChapters`、`loginByForm` / `isLogin`、`search`、`articleListAll` / `articleToplistAll`、`tags()` 已補齊；其餘仍缺漏：

1. **Playwright 版獨有**：自動模式（URL 變化分派 `onData` / `onError` 與重試）、`addUrlPattern` / `removeUrlPattern` 註冊 API、`gotoHomeMaybe` 與公開 `goto`。
2. **舊 HTTP 版獨有**：`cookiesRemoveTrack`、HTTP 請求快取（`@CacheRequest` 6h；瀏覽器導航本質上每次新鮮）。
3. 其餘差異（生命週期、快取、參數形式）見 §2 表格。

## 4. 回傳欄位差異

### 4.1 時間單位（重點）

| 實作 | `last_update_time` 單位 | 解析方式 |
| :--- | :--- | :--- |
| 舊 HTTP 版 | **秒**（unix） | `moment(date).unix()`（機器本地時區） |
| Playwright 版 | **秒**（unix） | `tzDayjsSafeParse(date, 'Asia/Taipei').unix()`（固定臺北時區） |
| 新實作 | **秒**（unix，語意化型別 `ITimestampUnix`） | `tzDayjsSafeParse(date, 'Asia/Taipei').unix()`（固定臺北時區，同 Playwright 版） |

三版單位一致為秒。時區策略上，舊 HTTP 版依機器本地時區，Playwright 版與新實作固定 `Asia/Taipei`（結果確定性更高）；新實作另以 `ITimestampUnix` 型別別名於型別層明確單位語意。

### 4.2 `articleList` 結果（`IWenku8RecentUpdate`）

| 欄位 | 舊 HTTP 版 | Playwright 版 | 新實作 |
| :--- | :--- | :--- | :--- |
| `page` | ✓ | ✓ | ✓（`params.page ?? 1`） |
| `end` | ✓（`#pagelink .last`） | ✓ | ✓（同 selector，先 `count()` 再取值避免逾時） |
| `last_update_time` | ✓ 秒 | ✓ 秒 | ✓ 秒（`ITimestampUnix`） |
| `data` | ✓ | ✓ | ✓ |
| `sort` | ✗（`articleList` 無；`articleToplist` 有） | ✓（鍵存在、值為 `undefined`） | ✗ |
| `params` | ✗ | ✓（match group 物件） | ✓（`IWenku8ArticleListParams`） |

### 4.3 `data` 列（書目列）與 `bookInfo`

欄位名三版一致：`id` / `cid` / `name` / `authors` / `publisher` / `status` / `cover` / `last_update_time` / `last_update_chapter_name`；`bookInfo` 另含 `tags` / `desc` / `copyright_remove`。差異在於：

| 差異點 | 舊 HTTP 版 | Playwright 版 | 新實作 |
| :--- | :--- | :--- | :--- |
| `bookInfo` 找不到 `cid` | 拋出 `Error('data.cid == null')` | 同舊版 | **不拋錯**，`cid` 為 `undefined` |
| `status` 正規化 | 僅 `状態:` / `狀態:` | 另含 `字數:` 分支 | 同 Playwright 版 |
| `publisher` 正規化 | `分類:.../状` 尾部需接 `/状` | `/分類:` 前置斜線 | 同 Playwright 版 |
| `cid` / `id` 提取 | 固定 regex `/\/novel\/(\d+)\/(\d+)\//` | URL pattern 比對 | URL pattern 比對（目錄形式另放寬至 `reader.php` 與 `/book/` 形式） |
| `desc` 所在區塊 | `tryMinifyHTML` 原地壓縮 | 同舊版 | 未壓縮（僅影響頁面 DOM，不影響文字回傳） |
| 列型別 | `IWenku8RecentUpdateRow`（`publisher` / `status` / `cover` 型別必填，執行期可能為 `undefined`） | 同舊版型別 | 統一 `IWenku8RecentUpdateRowBook` 且**全欄位選填**（列表與書訊共用一型） |

### 4.4 `bookChapters`（`IWenku8BookChapters`）

| 差異點 | 舊 HTTP 版 | Playwright 版 | 新實作 |
| :--- | :--- | :--- | :--- |
| 請求 URL | `novel/{cid}/{novel_id}/index.htm`（**`cid` 必填**） | `reader.php?aid={novel_id}`（`cid` 選填） | 同 Playwright 版 |
| 頂層 `cid` | 必為呼叫端給值 | 可為 `undefined` | 可為 `undefined` |
| 章節 `chapter_id` 提取 | regex 第 3 組（無匹配即 `TypeError`） | pattern 比對（無匹配即 `TypeError`） | 無匹配回傳 `''`（容錯） |
| 首格即 `ccss`（無卷標） | 寫入 `chapters[-1]` 屬性（JSON 序列化會遺失） | 同舊版 | 正規化為 `volume_order: 0`、`volume_name: ''` |
| 章節物件欄位 | `novel_id` / `cid` / `chapter_id` / `chapter_name` / `chapter_order` | 同 | 同 |

### 4.5 `getChapter`

| 差異點 | 舊 HTTP 版 | Playwright 版 | 新實作 |
| :--- | :--- | :--- | :--- |
| 回傳欄位 | `novel_id` / **`cid`** / `chapter_id` / `imgs` / `text` / `html?` | `novel_id` / `chapter_id` / `imgs` / `text` / `html`（**無 `cid`**） | 同 Playwright 版（**無 `cid`**） |
| 請求 URL | `/novel/{cid}/{novel_id}/{chapter_id}.htm`（靜態頁） | `reader.php?aid=&cid=` | 同 Playwright 版 |
| `text` 修剪 | 僅 `removeZeroWidth`（保留首尾空白） | 移除首尾空白與換行 | 同 Playwright 版 |
| `html` | `tryMinifyHTML` 壓縮（並去除行首 `&nbsp;`×4） | `tryMinifyHTML` 壓縮 | **原始 `innerHTML`（未壓縮）** |
| `cb` 圖片逐張回呼（jQuery 操作） | ✓ | ✗（已註解移除） | ✗ |
| `rawHtml` 選項 | ✓ | ✓ | ✓ |

### 4.6 型別契約差異（型別層）

- 舊 HTTP 版定義 `IWenku8SearchList`（+ `searchtype` / `searchkey`）、`IWenku8RecentUpdateWithSortType`（+ `sort`）、`IWenku8RecentUpdateRowBookWithChapters`（+ `chapters`）、`IWenku8RecentUpdateCache`（`from` / `to` / `size`）——新實作皆未定義（對應 API 缺漏）。
- 新實作 `IWenku8BookChapters.cid` 為選填；舊版必填。
- 新實作以單一 `IWenku8RecentUpdateRowBook` 承載「列表列」與「書訊」；舊版以 `IWenku8RecentUpdateRow`（列表）與 `IWenku8RecentUpdateRowBook`（書訊，`desc` 必填）區分。

## 5. 結論

1. **核心四 API（`articleList` / `bookInfo` / `bookChapters` / `getChapter`）三版齊備**，欄位名稱基本一致，可平移。
2. **缺漏已補齊**：`articleToplist`（含 `sort`）、`bookInfoWithChapters`、登入（`loginByForm` / `isLogin`）、`search`、多頁聚合與 `tags()`；仍缺者為自動模式、URL pattern 註冊、`gotoHomeMaybe`、`cookiesRemoveTrack` 與 HTTP 快取。
3. **時間欄位**：`last_update_time` 單位三版一致為秒（新實作以 `ITimestampUnix` 語意化型別標註、時區固定 `Asia/Taipei`）；其餘重點差異為 `getChapter` 無 `cid`（沿 Playwright 版）、`bookInfo` 不再於缺 `cid` 時拋錯（行為放寬）。
4. 其餘差異屬解析容錯與型別嚴格度調整，方向為放寬與正規化，不影響欄位名稱相容。

## 6. 端到端驗證狀態（實站）

以有頭 Chrome 對 `www.wenku8.net` 實測（`test/e2e-*.ts` 手動腳本，非 CI 測試）。站台已關閉訪客瀏覽（未登入一律轉址 `login.php`），驗證需登入態。

| 項目 | 狀態 | 證據 |
| :--- | :--- | :--- |
| `isLogin` / `waitForLogin` / `saveSession` / `storage restore` | ✅ | 手動登入後持久化，後續執行自動還原（免重複登入） |
| `articleToplist` | ✅ | `end=221`、20 列、`sort` 正確 |
| `articleListAll(1, 2)` | ✅ | 40 列、40 個不重複 `id` |
| `search`（GBK `searchkey`） | ✅ | 「校园」12 列；「的」60 頁 |
| `search page>1` | ✅ | 第 2 頁 20 列、與首頁 0 重疊 |
| `tags` | ✅ | 5 分組（15/10/10/9/5）、`t` 以 UTF-8 解碼正確 |
| CF 偵測 | ✅ | 標記偵測 + 逾時拋 `Wenku8CloudflareChallengeError`（單次有限時窗等待自然通過，不模擬）；觸發路徑被動記錄，後續導航以 `Wenku8CloudflareBlockedPathError` 拒絕 |
| `bookInfo` / `bookChapters` / `getChapter` | ⛔ | `articleinfo.php` / `reader.php` 遭 CF 攔阻，30 秒內未自然通過；於「不模擬通過」約束下無法完成，selector 未經實站驗證 |
| `loginByForm` / `bookInfoWithChapters` | ⏸ | 前者需真實憑證；後者依賴 `bookInfo` |

已知行為：站台對短時間重複搜尋有頻率節流（連續第二次查詢回空結果），連續搜尋需間隔數秒。
