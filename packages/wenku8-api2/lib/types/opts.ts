import type { IStorageID } from '@lazy-playwright/storage/lib/types';
import type { IArticleSearchType } from './wenku8-data-types';


/** 章節內容解析選項 */
export interface IWenku8GetChapterOptions
{
	/** true 時於結果附帶 `#content` 的原始 HTML */
	rawHtml?: boolean;
}

/** 列表聚合 (List All) 選項 */
export interface IWenku8ArticleListAllOptions
{
	/** 取得單頁失敗時是否繼續擲出；`false`（預設）於失敗時停止聚合並回傳已取得資料 */
	throwError?: boolean;
	/** 每頁請求間隔毫秒 (Milliseconds) */
	delay?: number;
}

/** 登入表單 (Login Form) 參數 */
export interface IWenku8LoginByFormOptions
{
	username: string;
	password: string;
	/** 登入後的跳轉網址 */
	jumpurl?: string;
}

/** 搜尋 (Search) 參數 */
export interface IWenku8SearchOptions
{
	searchkey: string;
	/** 預設 `articlename`（小說標題） */
	searchtype?: IArticleSearchType;
	page?: number;
}

/** 等待登入 (Wait For Login) 選項 */
export interface IWenku8WaitForLoginOptions
{
	/** 輪詢間隔毫秒 (Milliseconds)；預設 2000 */
	interval?: number;
	/** 逾時毫秒 (Milliseconds)；預設 300000（5 分鐘） */
	timeout?: number;
}

/** Wenku8 客戶端選項 */
export interface IWenku8ClientOptions
{
	/** Session 儲存 id；預設 {@link WENKU8_STORAGE_ID}，須與建立端 `storage.restore.id` 一致 */
	storageId?: IStorageID;
	/**
	 * 停用載入除圖片與頁面以外的任何資源 (Block Non-Image Resources)
	 *
	 * 於 context 級攔截：僅放行 `document`（頁面）與 `image`（圖片），
	 * 其餘（腳本、樣式、字型、XHR …）一律中止。
	 * 注意：停用腳本可能使 CF 挑戰無法自然通過。
	 */
	blockNonImageResources?: boolean;
	/**
	 * 停用載入圖片 (Block Images)
	 *
	 * 於頁面層中止圖片載入且不觸發下載；主動請求下載（不經頁面路由）不受影響；
	 * 與 {@link IWenku8ClientOptions.blockNonImageResources} 可同時啟用。
	 */
	blockImages?: boolean;
}
