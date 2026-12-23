
import type { IArticleSearchType } from './wenku8-data-types';

/**
 * wenku8 專屬 Session 儲存 id
 *
 * wenku8 頁面帶有 CF 汙染風險（challenge / clearance Cookie），
 * 不與共用 `default` 的其他流程互相污染。
 */
export const WENKU8_STORAGE_ID = 'wenku8';

/** 書訊與章節列表兩請求間的緩衝毫秒 (Milliseconds)，避免觸發站台頻率限制 */
export const BOOK_INFO_CHAPTERS_DELAY = 1500;

/** 登入 Cookie 有效期天數 (Days) */
export const COOKIE_EXPIRES_DAYS = 30;

/** 搜尋條件預設值 (Default Search Type)：小說標題 */
export const DEFAULT_SEARCH_TYPE: IArticleSearchType = 'articlename';

/** 排行榜排序值 (Toplist Sort Values)；型別 `IArticleToplistSortType` 由本陣列導出（單一事實來源） */
export const TOPLIST_SORT_VALUES = [
	'lastupdate',
	'postdate',
	'anime',
	'allvisit',
	'allvote',
	'monthvisit',
	'monthvote',
	'weekvisit',
	'weekvote',
	'dayvisit',
	'dayvote',
	'goodnum',
	'size',
] as const;

/** 排行榜排序預設值 (Default Toplist Sort)：最近更新 */
export const DEFAULT_TOPLIST_SORT = TOPLIST_SORT_VALUES[0];

