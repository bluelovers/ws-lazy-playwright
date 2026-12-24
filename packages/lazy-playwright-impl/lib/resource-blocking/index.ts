import type { BrowserContext, Route } from 'playwright';
import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import { AbstractRouteModule, type IRouteRequestInfo } from '../core/route-module';
import {
	EnumResourceBlockingDecision,
	type IResourceBlocking,
	type IResourceBlockingHook,
	type IResourceBlockingHookResult,
	type IResourceBlockingOptions,
} from './types';

/**
 * 資源載入控制 (Resource Blocking)
 *
 * 於 context 級攔截全部請求：
 *
 * - `document`（頁面）永遠放行
 * - `blockImages`：中止頁面圖片載入且不觸發下載；主動請求下載不經頁面路由，不受影響
 * - `blockNonImageResources`：其餘非圖片資源（腳本、樣式、字型、XHR …）一律中止
 * - `hook` 鏈：初始 hook 與執行期 `register` 之鈎子依序執行，首個給出判決者決定結果，
 *   皆無判決則沿用靜態預設
 * - 放行以 `route.fallback()` 委派給其他已註冊的路由處理器（無其他處理器時繼續請求）、
 *   封鎖以 `route.abort()` 終結，使本模組可作為外層閘門與 `resource-caching` 等路由模組串接
 *
 * 靜態開關可同時啟用；停用腳本可能使 CF 挑戰無法自然通過；
 * 封鎖 `xhr` / `fetch` 會使 `bridge` 命令失效（fake API 為頁面發起的請求），
 * 應掛載 `../bridge/protect` 的保護鈎子確保放行。
 * 接線與鈎子鏈由 `AbstractRouteModule` 統一提供（`install(context)` 幂等，重複呼叫不重複註冊）。
 */
export class ResourceBlocking extends AbstractRouteModule<IResourceBlockingHookResult> implements IResourceBlocking
{
	readonly blockNonImageResources: boolean;
	readonly blockImages: boolean;

	/** 初始 hook（建構時提供，執行期鈎子鏈之首） */
	readonly hook?: IResourceBlockingHook;

	constructor(options: IResourceBlockingOptions = {})
	{
		super();

		this.blockNonImageResources = options.blockNonImageResources ?? false;
		this.blockImages = options.blockImages ?? false;
		this.hook = options.hook;

		/** 初始 hook 納入執行期鈎子鏈之首 */
		if (options.hook)
		{
			this.register(options.hook);
		}
	}

	get enabled(): boolean
	{
		return this.blockNonImageResources || this.blockImages || this._hooks.length > 0;
	}

	protected async _install(context: BrowserContext): Promise<void>
	{
		await context.route('**/*', route => this._handleRoute(route));
	}

	protected async _handleRoute(route: Route): Promise<void>
	{
		const request = route.request();
		const resourceType = request.resourceType() as EnumPlaywrightResourceType;

		const info: IRouteRequestInfo = {
			url: request.url(),
			resourceType,
			method: request.method() as EnumHttpMethod,
			request,
			route,
		};

		/** 鈎子鏈依序執行：首個給出判決者決定結果，皆無判決則沿用靜態預設（快照迭代，容忍執行中增刪） */
		for (const hook of this._hookSnapshot())
		{
			const result = await hook(info);

			this._settleHook(hook);

			const decision = result?.decision;

			if (decision === EnumResourceBlockingDecision.allow)
			{
				await route.fallback();
				return;
			}

			if (decision === EnumResourceBlockingDecision.block)
			{
				await route.abort();
				return;
			}
		}

		if (resourceType === EnumPlaywrightResourceType.Document)
		{
			await route.fallback();
			return;
		}

		if (resourceType === EnumPlaywrightResourceType.Image)
		{
			if (this.blockImages)
			{
				await route.abort();
			}
			else
			{
				await route.fallback();
			}

			return;
		}

		if (this.blockNonImageResources)
		{
			await route.abort();
			return;
		}

		await route.fallback();
	}
}
