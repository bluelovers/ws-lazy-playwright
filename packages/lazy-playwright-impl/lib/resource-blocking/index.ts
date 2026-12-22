import type { BrowserContext, Route } from 'playwright';
import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import {
	EnumResourceBlockingDecision,
	type IResourceBlocking,
	type IResourceBlockingHook,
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
 * - `hook`：逐請求動態放行（`'allow'`）或阻擋（`'block'`），`undefined` 沿用靜態預設
 *
 * 靜態開關可同時啟用；停用腳本可能使 CF 挑戰無法自然通過。
 * 接線模式與 `bridge` 模組一致（`install(context)` 幂等，重複呼叫不重複註冊）。
 */
export class ResourceBlocking implements IResourceBlocking
{
	readonly blockNonImageResources: boolean;
	readonly blockImages: boolean;

	/** 動態放行／阻擋鈎子；可於執行期替換（需已接線） */
	hook?: IResourceBlockingHook;

	/** 以 Promise 記錄安裝狀態，避免重複註冊路由 */
	protected readonly _installed = new WeakMap<BrowserContext, Promise<void>>();

	constructor(options: IResourceBlockingOptions = {})
	{
		this.blockNonImageResources = options.blockNonImageResources ?? false;
		this.blockImages = options.blockImages ?? false;
		this.hook = options.hook;
	}

	get enabled(): boolean
	{
		return this.blockNonImageResources || this.blockImages || this.hook != null;
	}

	install(context: BrowserContext): Promise<void>
	{
		if (!this.enabled)
		{
			return Promise.resolve();
		}

		let pending = this._installed.get(context);

		if (!pending)
		{
			pending = this._install(context);
			this._installed.set(context, pending);
		}

		return pending;
	}

	protected async _install(context: BrowserContext): Promise<void>
	{
		await context.route('**/*', route => this._handleRoute(route));
	}

	protected async _handleRoute(route: Route): Promise<void>
	{
		const request = route.request();
		const resourceType = request.resourceType() as EnumPlaywrightResourceType;

		/** 動態判決鈎子：allow / block 覆寫靜態開關，undefined 沿用靜態預設 */
		if (this.hook)
		{
			const decision = await this.hook({
				url: request.url(),
				resourceType,
				method: request.method() as EnumHttpMethod,
				request,
				route,
			});

			if (decision === EnumResourceBlockingDecision.allow)
			{
				await route.continue();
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
			await route.continue();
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
				await route.continue();
			}

			return;
		}

		if (this.blockNonImageResources)
		{
			await route.abort();
			return;
		}

		await route.continue();
	}
}
