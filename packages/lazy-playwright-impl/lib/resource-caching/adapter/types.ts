import type { EnumHttpMethod } from '@lazy-playwright/shared-types';

/** 緩存鍵 (Cache Key)：由請求的 URL 與 HTTP 方法共同識別單一資源 */
export interface IResourceCacheKey
{
	/** 請求 URL */
	url: string;
	/** HTTP 方法 */
	method: EnumHttpMethod;
}

/** 緩存條目 (Cache Entry)：可回放的回應快照 */
export interface IResourceCacheEntry
{
	/** HTTP 狀態碼 */
	status: number;
	/** 回應標頭 */
	headers: Record<string, string>;
	/** 回應本體 */
	body: Buffer;
	/** 寫入時間 (Unix timestamp, ms) */
	storedAt: number;
}

/**
 * 緩存適配器 (Cache Adapter)
 *
 * 緩存模組的儲存後端契約：實作可替換為不同媒介（fs、記憶體、遠端儲存 …），
 * 鍵的分類方式與條目布局由各實作自行決定。
 */
export interface IResourceCacheAdapter
{
	/** 讀取緩存條目；未命中或條目損毀時回傳 `undefined` */
	cacheGet(key: IResourceCacheKey): Promise<IResourceCacheEntry | undefined>;
	/** 寫入（或覆寫）緩存條目 */
	cacheSet(key: IResourceCacheKey, entry: IResourceCacheEntry): Promise<void>;
}
