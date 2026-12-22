import type { IStorageID } from '@lazy-playwright/storage/lib/types';
import type { IResourceBlockingOptions } from 'lazy-playwright-impl/lib/resource-blocking/types';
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
	 * 資源載入控制 (Resource Blocking)；機制為 `lazy-playwright-impl` 公用模組
	 *
	 * 可停用載入除圖片與頁面以外的資源、或停用圖片（中止且不觸發下載），兩者可同時啟用。
	 */
	resourceBlocking?: IResourceBlockingOptions;
}
