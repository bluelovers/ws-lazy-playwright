import type { BrowserContext, Route } from 'playwright';
import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import {
	EnumResourceBlockingDecision,
	type IResourceBlocking,
	type IResourceBlockingHook,
	type IResourceBlockingOptions,
	type IResourceBlockingRegisterOptions,
	type IResourceBlockingRequestInfo,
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
 * 接線模式與 `bridge` 模組一致（`install(context)` 幂等，重複呼叫不重複註冊）。
 */
export class ResourceBlocking implements IResourceBlocking
{
	readonly blockNonImageResources: boolean;
	readonly blockImages: boolean;

	/** 初始 hook（建構時提供，執行期鈎子鏈之首） */
	readonly hook?: IResourceBlockingHook;

	/** 執行期註冊之鈎子 (Runtime Hooks)；依註冊序執行 */
	protected readonly _runtimeHooks: IResourceBlockingHook[] = [];

	/** 標記為 `once` 之鈎子；被呼叫過一次後自動移除 */
	protected readonly _onceHooks = new WeakSet<IResourceBlockingHook>();

	/** 已接線的 context；供後續 `register` 補掛路由 */
	protected readonly _contexts = new Set<BrowserContext>();

	/** 以 Promise 記錄安裝狀態，避免重複註冊路由 */
	protected readonly _installed = new WeakMap<BrowserContext, Promise<void>>();

	constructor(options: IResourceBlockingOptions = {})
	{
		this.blockNonImageResources = options.blockNonImageResources ?? false;
		this.blockImages = options.blockImages ?? false;
		this.hook = options.hook;

		if (options.hook)
		{
			this._runtimeHooks.push(options.hook);
		}
	}

	get enabled(): boolean
	{
		return this.blockNonImageResources || this.blockImages || this._runtimeHooks.length > 0;
	}

	install(context: BrowserContext): Promise<void>
	{
		this._contexts.add(context);

		return this._ensureInstalled(context);
	}

	/**
	 * 執行期註冊鈎子 (Register Hook)
	 *
	 * 回傳取消註冊函式，呼叫後即移除該鈎子；重複註冊同一函式會被忽略。
	 */
	register(hook: IResourceBlockingHook, options?: IResourceBlockingRegisterOptions): () => void
	{
		if (!this._runtimeHooks.includes(hook))
		{
			this._runtimeHooks.push(hook);

			/** `once` 標記以本次註冊為準（重註冊未指定時解除舊標記） */
			if (options?.once)
			{
				this._onceHooks.add(hook);
			}
			else
			{
				this._onceHooks.delete(hook);
			}

			/** 初始完全未啟用時 `install` 為 no-op：註冊後補掛已接線的 context */
			for (const context of this._contexts)
			{
				void this._ensureInstalled(context);
			}
		}

		return () =>
		{
			this.unregister(hook);
		};
	}

	unregister(hook: IResourceBlockingHook): boolean
	{
		const index = this._runtimeHooks.indexOf(hook);

		if (index === -1)
		{
			return false;
		}

		this._runtimeHooks.splice(index, 1);

		return true;
	}

	protected _ensureInstalled(context: BrowserContext): Promise<void>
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

		const info: IResourceBlockingRequestInfo = {
			url: request.url(),
			resourceType,
			method: request.method() as EnumHttpMethod,
			request,
			route,
		};

		/** 鈎子鏈依序執行：首個給出判決者決定結果，皆無判決則沿用靜態預設（快照迭代，容忍執行中增刪） */
		for (const hook of [...this._runtimeHooks])
		{
			const result = await hook(info);

			/** `once`：被呼叫過一次後自動移除（不論是否給出判決） */
			if (this._onceHooks.has(hook))
			{
				this.unregister(hook);
			}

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
