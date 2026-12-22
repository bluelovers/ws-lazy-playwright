import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import type { BrowserContext, Request, Route } from 'playwright';
import type {
	ITSPickRequiredAndPartialOther,
	ITSPickPartialAndRequiredOther,
	ITSTypeAndStringLiteral,
	ITSResolvable
} from 'ts-type';

/** 資源載入控制的動態判決 (Resource Blocking Decision)：放行或阻擋 */
export enum EnumResourceBlockingDecision
{
	/** 放行（覆寫靜態阻擋） */
	allow = 'allow',
	/** 阻擋（覆寫靜態放行） */
	block = 'block',
}

/** 動態判決鈎子收到的請求資訊 (Resource Blocking Request Info) */
export interface IResourceBlockingRequestInfo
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

/** 鈎子回傳 (Resource Blocking Hook Result)：攜帶判決的物件 */
export interface IResourceBlockingHookResult
{
	/** 判決；未提供（`undefined`）時交由後續鈎子或靜態預設 */
	decision?: EnumResourceBlockingDecision;
}

/**
 * 動態放行／阻擋鈎子 (Resource Blocking Hook)
 *
 * 逐請求判決：{@link EnumResourceBlockingDecision.allow} / {@link EnumResourceBlockingDecision.block}
 * 覆寫靜態開關；回傳無判決之物件或 `undefined` 時交由後續鈎子，全部無判決則沿用靜態預設；可為非同步。
 */
export type IResourceBlockingHook = (
	info: IResourceBlockingRequestInfo,
) => ITSResolvable<IResourceBlockingHookResult | undefined>;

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
	/**
	 * 動態放行／阻擋鈎子 (Resource Blocking Hook)
	 *
	 * 逐請求判決並覆寫靜態開關；需於建構時提供或任一靜態開關啟用
	 * （`install` 於完全未啟用時為 no-op）。
	 */
	hook?: IResourceBlockingHook;
}

/** 註冊選項 (Register Options) */
export interface IResourceBlockingRegisterOptions
{
	/**
	 * 僅執行一次 (Once)：鈎子被呼叫過一次後自動取消註冊
	 * （不論是否給出判決，同 EventEmitter `once` 語意）
	 */
	once?: boolean;
}

/** 資源載入控制介面：於 context 級攔截資源 (Resource Blocking) */
export interface IResourceBlocking extends Readonly<ITSPickPartialAndRequiredOther<IResourceBlockingOptions, 'hook'>>
{
	/** 任一靜態開關或 hook 是否已提供 */
	readonly enabled: boolean;

	/** 於 context 上接線；重複呼叫同一 context 不會重複註冊，未啟用時為 no-op */
	install(context: BrowserContext): Promise<void>;

	/** 執行期註冊鈎子 (Register Hook)；依註冊序排於初始 hook 之後，重複註冊同一函式會被忽略，`once` 於呼叫過一次後自動移除 */
	register(hook: IResourceBlockingHook, options?: IResourceBlockingRegisterOptions): () => void;
	/** 執行期取消註冊指定鈎子 (Unregister Hook)；回傳是否移除成功 */
	unregister(hook: IResourceBlockingHook): boolean;
}
