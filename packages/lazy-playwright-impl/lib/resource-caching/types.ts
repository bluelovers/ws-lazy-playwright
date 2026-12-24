import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import type { BrowserContext, Request, Route } from 'playwright';
import type { ITSPickPartialAndRequiredOther, ITSResolvable } from 'ts-type';
import type { IResourceCacheAdapter } from './adapter/types';

/** 資源緩存判決 (Resource Caching Decision)：決定本次請求的緩存讀取行為 */
export enum EnumResourceCachingDecision
{
	/** 使用緩存 (Use Cache)：命中即以緩存條目回應，未命中請求網路並寫入 */
	use = 'use',
	/** 放行 (Bypass)：忽略既有緩存，直接請求網路；回應仍依 `store` 決定是否寫入 */
	bypass = 'bypass',
}

/** 動態判決鈎子收到的請求資訊 (Resource Caching Request Info) */
export interface IResourceCachingRequestInfo
{
	/** 請求 URL */
	url: string;
	/** 資源類型 (Resource Type) */
	resourceType: EnumPlaywrightResourceType;
	/** HTTP 方法 */
	method: EnumHttpMethod;
	/** 原始請求；供進階判斷 */
	request: Request;
	/** 原始路由；供進階控制 */
	route: Route;
}

/** 鈎子回傳 (Resource Caching Hook Result)：讀取判決與寫入開關可各自指定 */
export interface IResourceCachingHookResult
{
	/** 讀取判決；未提供（`undefined`）時交由後續鈎子或靜態預設 */
	decision?: EnumResourceCachingDecision;
	/** 是否寫入本次回應；未提供（`undefined`）時交由後續鈎子或靜態預設 */
	store?: boolean;
}

/**
 * 動態放行／不緩存鈎子 (Resource Caching Hook)
 *
 * 逐請求覆寫靜態預設：首個給出 `decision` 者決定讀取行為，首個給出 `store` 者決定是否寫入。
 * `decision: bypass` 即彈性放行（有緩存仍向網路請求），`store: false` 即彈性不緩存（特定條件不寫入）；
 * 兩者皆未給出時交由後續鈎子，全部未給出則沿用靜態預設；可為非同步。
 */
export type IResourceCachingHook = (
	info: IResourceCachingRequestInfo,
) => ITSResolvable<IResourceCachingHookResult | undefined>;

/** 資源緩存選項 (Resource Caching Options) */
export interface IResourceCachingOptions
{
	/**
	 * 緩存適配器 (Cache Adapter)
	 *
	 * 緩存的儲存後端；未提供時 `install` 為 no-op。
	 */
	adapter?: IResourceCacheAdapter;
	/**
	 * 參與緩存的資源類型 (Cacheable Resource Types)
	 *
	 * 未提供時全部類型皆參與；清單外的請求預設放行網路且不寫入。
	 */
	resourceTypes?: readonly EnumPlaywrightResourceType[];
	/**
	 * 參與緩存的 HTTP 方法 (Cacheable HTTP Methods)
	 *
	 * 未提供時僅 `GET`；其餘方法預設放行網路且不寫入。
	 */
	methods?: readonly EnumHttpMethod[];
	/**
	 * 動態放行／不緩存鈎子 (Resource Caching Hook)
	 *
	 * 逐請求覆寫靜態預設；需於建構時提供，執行期鈎子以 `register` 註冊。
	 */
	hook?: IResourceCachingHook;
}

/** 註冊選項 (Register Options) */
export interface IResourceCachingRegisterOptions
{
	/**
	 * 僅執行一次 (Once)：鈎子被呼叫過一次後自動取消註冊
	 * （不論是否給出判決，同 EventEmitter `once` 語意）
	 */
	once?: boolean;
}

/** 資源緩存介面：於 context 級攔截並回放資源 (Resource Caching) */
export interface IResourceCaching extends Readonly<ITSPickPartialAndRequiredOther<IResourceCachingOptions, 'adapter' | 'hook'>>
{
	/** 是否已提供緩存適配器 */
	readonly enabled: boolean;

	/** 於 context 上接線；重複呼叫同一 context 不會重複註冊，未提供適配器時為 no-op */
	install(context: BrowserContext): Promise<void>;

	/** 執行期註冊鈎子 (Register Hook)；依註冊序排於初始 hook 之後，重複註冊同一函式會被忽略，`once` 於呼叫過一次後自動移除 */
	register(hook: IResourceCachingHook, options?: IResourceCachingRegisterOptions): () => void;
	/** 執行期取消註冊指定鈎子 (Unregister Hook)；回傳是否移除成功 */
	unregister(hook: IResourceCachingHook): boolean;
}
