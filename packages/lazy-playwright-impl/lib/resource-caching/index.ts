import type { APIResponse, BrowserContext, Route } from 'playwright';
import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import type { IResourceCacheAdapter, IResourceCacheKey } from './adapter/types';
import {
	EnumResourceCachingDecision,
	type IResourceCaching,
	type IResourceCachingHook,
	type IResourceCachingOptions,
	type IResourceCachingRegisterOptions,
	type IResourceCachingRequestInfo,
} from './types';

/** 可獨立回放的完整成功狀態碼 (Ok Status)；304（條件請求）與 206（部分內容）等回應寫入後無法單獨回放 */
const HTTP_STATUS_OK = 200;

/**
 * 資源緩存 (Resource Caching)
 *
 * 於 context 級攔截全部請求：
 *
 * - `adapter` 未提供時 `install` 為 no-op
 * - `resourceTypes` / `methods`：靜態參與清單，清單外的請求預設放行網路且不寫入
 * - `hook` 鏈：初始 hook 與執行期 `register` 之鈎子依序執行，首個給出 `decision` 者決定讀取行為，
 *   首個給出 `store` 者決定是否寫入，皆未給出則沿用靜態預設
 * - 命中即以緩存條目回應；未命中或放行時向網路取得回應，`store` 為 `true` 時寫入後回應
 *   （放行 + 寫入等同刷新條目），且僅 200 完整回應會被寫入
 * - 不寫入的請求與無法向網路取得的攔截型端點（如 `bridge` 的偽造 API）皆以 `route.fallback()` 委派，
 *   可與其他路由模組串接
 *
 * 接線模式與 `bridge`、`resource-blocking` 模組一致（`install(context)` 幂等，重複呼叫不重複註冊）。
 */
export class ResourceCaching implements IResourceCaching
{
	readonly adapter?: IResourceCacheAdapter;
	readonly resourceTypes: readonly EnumPlaywrightResourceType[];
	readonly methods: readonly EnumHttpMethod[];

	/** 初始 hook（建構時提供，執行期鈎子鏈之首） */
	readonly hook?: IResourceCachingHook;

	/** 執行期註冊之鈎子 (Runtime Hooks)；依註冊序執行 */
	protected readonly _runtimeHooks: IResourceCachingHook[] = [];

	/** 標記為 `once` 之鈎子；被呼叫過一次後自動移除 */
	protected readonly _onceHooks = new WeakSet<IResourceCachingHook>();

	/** 已接線的 context；供後續 `register` 補掛路由 */
	protected readonly _contexts = new Set<BrowserContext>();

	/** 以 Promise 記錄安裝狀態，避免重複註冊路由 */
	protected readonly _installed = new WeakMap<BrowserContext, Promise<void>>();

	constructor(options: IResourceCachingOptions = {})
	{
		this.adapter = options.adapter;
		this.resourceTypes = options.resourceTypes ?? Object.values(EnumPlaywrightResourceType);
		this.methods = options.methods ?? [EnumHttpMethod.Get];
		this.hook = options.hook;

		/** 初始 hook 納入執行期鈎子鏈之首 */
		if (options.hook)
		{
			this._runtimeHooks.push(options.hook);
		}
	}

	/** 是否已提供緩存適配器（未提供時 `install` 為 no-op） */
	get enabled(): boolean
	{
		return this.adapter !== undefined;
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
	register(hook: IResourceCachingHook, options?: IResourceCachingRegisterOptions): () => void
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

			/** 初始完全未接線時 `install` 為 no-op：註冊後補掛已接線的 context */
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

	unregister(hook: IResourceCachingHook): boolean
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
		const adapter = this.adapter;

		/** 未提供適配器時不接線 */
		if (!adapter)
		{
			return Promise.resolve();
		}

		let pending = this._installed.get(context);

		if (!pending)
		{
			pending = this._install(context, adapter);
			this._installed.set(context, pending);
		}

		return pending;
	}

	protected async _install(context: BrowserContext, adapter: IResourceCacheAdapter): Promise<void>
	{
		await context.route('**/*', route => this._handleRoute(route, adapter));
	}

	protected async _handleRoute(route: Route, adapter: IResourceCacheAdapter): Promise<void>
	{
		const request = route.request();

		const info: IResourceCachingRequestInfo = {
			url: request.url(),
			resourceType: request.resourceType() as EnumPlaywrightResourceType,
			method: request.method() as EnumHttpMethod,
			request,
			route,
		};

		/** 靜態參與判定：清單外的請求預設放行網路且不寫入 */
		const included = this._isStaticIncluded(info);

		let decision: EnumResourceCachingDecision | undefined;
		let store: boolean | undefined;

		/** 鈎子鏈依序覆寫：首個給出 `decision` 者決定讀取行為，首個給出 `store` 者決定是否寫入（快照迭代，容忍執行中增刪） */
		for (const hook of [...this._runtimeHooks])
		{
			const result = await hook(info);

			/** `once`：被呼叫過一次後自動移除（不論是否給出判決） */
			if (this._onceHooks.has(hook))
			{
				this.unregister(hook);
			}

			decision ??= result?.decision;
			store ??= result?.store;

			if (decision !== undefined && store !== undefined)
			{
				break;
			}
		}

		decision ??= included ? EnumResourceCachingDecision.use : EnumResourceCachingDecision.bypass;
		store ??= included;

		const key: IResourceCacheKey = { url: info.url, method: info.method };

		/** 使用緩存：命中即以緩存條目回應 */
		if (decision === EnumResourceCachingDecision.use)
		{
			const entry = await adapter.cacheGet(key);

			if (entry)
			{
				await route.fulfill({
					status: entry.status,
					headers: entry.headers,
					body: entry.body,
				});
				return;
			}
		}

		/** 放行且不寫入（或未命中且不寫入）：委派給其他已註冊處理器，無其他處理器時繼續網路請求 */
		if (!store)
		{
			await route.fallback();
			return;
		}

		/** 向網路取得回應後寫入緩存再回應；放行 + 寫入等同刷新既有條目 */
		let response: APIResponse;

		try
		{
			response = await route.fetch();
		}
		catch
		{
			/** 攔截型端點（如 `bridge` 的 `.test` 偽造 API）無實際來源，向網路取得必失敗：改委派給其他處理器接手 */
			await route.fallback();
			return;
		}

		const status = response.status();
		const headers = response.headers();
		const body = await response.body();

		/** 僅 200 完整回應寫入：304 / 206 等回應寫入後無法對任意請求獨立回放 */
		if (status === HTTP_STATUS_OK)
		{
			await adapter.cacheSet(key, {
				status,
				headers,
				body,
				storedAt: Date.now(),
			});
		}

		await route.fulfill({ status, headers, body });
	}

	/** 靜態參與判定：資源類型與 HTTP 方法皆在參與清單內才使用緩存 */
	protected _isStaticIncluded(info: IResourceCachingRequestInfo): boolean
	{
		return this.resourceTypes.includes(info.resourceType) && this.methods.includes(info.method);
	}
}
