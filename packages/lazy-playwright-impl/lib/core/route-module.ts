import type { BrowserContext, Request, Route } from 'playwright';
import type { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import type { ITSResolvable } from 'ts-type';

/** 路由請求資訊 (Route Request Info)：context 路由模組的鈎子收到的共用請求資訊 */
export interface IRouteRequestInfo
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

/** 鈎子註冊選項 (Hook Register Options) */
export interface IRouteRegisterOptions
{
	/**
	 * 僅執行一次 (Once)：鈎子被呼叫過一次後自動取消註冊
	 * （不論是否給出判決，同 EventEmitter `once` 語意）
	 */
	once?: boolean;
}

/** 路由鈎子 (Route Hook)：接收共用請求資訊，回傳各模組定義的判決結果 */
export type IRouteHook<TResult> = (
	info: IRouteRequestInfo,
) => ITSResolvable<TResult | undefined>;

/**
 * Context 模組基底 (Abstract Context Module)
 *
 * 於 `BrowserContext` 上幂等接線：同一 context 重複 `install` 不重複註冊，
 * 未啟用（`enabled` 為 `false`）時為 no-op；實際接線由子類別的 `_install` 實作。
 */
export abstract class AbstractContextModule
{
	/** 以 Promise 記錄安裝狀態，避免重複註冊 */
	private readonly _installed = new WeakMap<BrowserContext, Promise<void>>();

	/** 是否啟用；未啟用時 `install` 為 no-op */
	abstract get enabled(): boolean;

	install(context: BrowserContext): Promise<void>
	{
		return this._ensureInstalled(context);
	}

	/** 確保 context 僅接線一次；`enabled` 於每次補掛時重新判斷 */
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

	/** 於 context 實際接線；由子類別實作 */
	protected abstract _install(context: BrowserContext): Promise<void>;
}

/**
 * 路由模組基底 (Abstract Route Module)
 *
 * 於 {@link AbstractContextModule} 的幂等接線之上提供鈎子鏈：
 * 執行期 `register` / `unregister`（含 `once` 生命週期），
 * 並於註冊後補掛已接線但初始未啟用的 context。
 */
export abstract class AbstractRouteModule<TResult> extends AbstractContextModule
{
	/** 鈎子鏈 (Hooks)；依註冊序執行 */
	protected readonly _hooks: IRouteHook<TResult>[] = [];

	/** 標記為 `once` 之鈎子；被呼叫過一次後自動移除 */
	protected readonly _onceHooks = new WeakSet<IRouteHook<TResult>>();

	/** 已接線的 context；供後續 `register` 補掛路由 */
	protected readonly _contexts = new Set<BrowserContext>();

	override install(context: BrowserContext): Promise<void>
	{
		/** 先追蹤 context：初始未啟用時接線為 no-op，註冊鈎子後仍可補掛 */
		this._contexts.add(context);

		return super.install(context);
	}

	/**
	 * 執行期註冊鈎子 (Register Hook)
	 *
	 * 回傳取消註冊函式，呼叫後即移除該鈎子；重複註冊同一函式會被忽略。
	 */
	register(hook: IRouteHook<TResult>, options?: IRouteRegisterOptions): () => void
	{
		if (!this._hooks.includes(hook))
		{
			this._hooks.push(hook);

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

	/** 執行期取消註冊指定鈎子 (Unregister Hook)；回傳是否移除成功 */
	unregister(hook: IRouteHook<TResult>): boolean
	{
		const index = this._hooks.indexOf(hook);

		if (index === -1)
		{
			return false;
		}

		this._hooks.splice(index, 1);

		return true;
	}

	/** 取得鈎子快照供迭代（容忍迭代期間增刪） */
	protected _hookSnapshot(): readonly IRouteHook<TResult>[]
	{
		return [...this._hooks];
	}

	/** 鈎子被呼叫後調用：`once` 標記者自動移除（不論是否給出判決） */
	protected _settleHook(hook: IRouteHook<TResult>): void
	{
		if (this._onceHooks.has(hook))
		{
			this.unregister(hook);
		}
	}
}
