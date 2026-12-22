import type { BrowserContext } from 'playwright';

/** 資源載入控制選項 (Resource Blocking Options) */
export interface IResourceBlockingOptions
{
	/**
	 * 停用載入除圖片與頁面以外的任何資源 (Block Non-Image Resources)
	 *
	 * 僅放行 `document`（頁面）與 `image`（圖片），
	 * 其餘（腳本、樣式、字型、XHR …）一律中止。
	 * 注意：停用腳本可能使 CF 挑戰無法自然通過。
	 */
	blockNonImageResources?: boolean;
	/**
	 * 停用載入圖片 (Block Images)
	 *
	 * 中止頁面圖片載入且不觸發下載；主動請求下載（不經頁面路由）不受影響。
	 */
	blockImages?: boolean;
}

/** 資源載入控制介面：於 context 級攔截資源 (Resource Blocking) */
export interface IResourceBlocking extends Readonly<Required<IResourceBlockingOptions>>
{
	/** 兩開關是否至少啟用其一 */
	readonly enabled: boolean;

	/** 於 context 上接線；重複呼叫同一 context 不會重複註冊，未啟用時為 no-op */
	install(context: BrowserContext): Promise<void>;
}
