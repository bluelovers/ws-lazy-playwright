import type { Page } from 'playwright';
import { tzDayjsSafeParse } from 'dayjs-tz-helper';
import { zhRegExpWithPluginEnabled } from 'regexp-cjk-with-plugin-enabled';
import type { IStorageID } from '@lazy-playwright/storage/lib/types';
import type { AbstractBrowserAutomation } from 'lazy-playwright-impl/lib/core/browser-automation';
import type {
	IArticleSearchType,
	IArticleToplistSortType,
	IWenku8ArticleListParams,
	IWenku8BookChapter,
	IWenku8BookChapters,
	IWenku8BookVolume,
	IWenku8ChapterContent,
	IWenku8RecentUpdate,
	IWenku8RecentUpdateRowBook,
	IWenku8RecentUpdateRowBookWithChapters,
	IWenku8RecentUpdateWithSortType,
	IWenku8SearchList,
	IWenku8TagGroup,
} from './types';
import {
	buildWenku8ArticleListUrl,
	buildWenku8BookInfoUrl,
	buildWenku8LoginUrl,
	buildWenku8ReaderUrl,
	buildWenku8SearchUrl,
	buildWenku8TagsUrl,
	buildWenku8ToplistUrl,
	matchWenku8Href,
	WENKU8_HOME_URL,
	WENKU8_ORIGIN,
} from './url-pattern';
import { dataStringToTimestamp, matchTrimmed, trimUnsafe, uniqById } from './util';
import type { IGotoResult } from '@lazy-playwright/util-page/lib/goto-util';

/** 章節內容解析選項 */
export interface IWenku8GetChapterOptions
{
	/** true 時於結果附帶 `#content` 的原始 HTML */
	rawHtml?: boolean;
}

/** 列表聚合 (List All) 選項 */
export interface IWenku8ArticleListAllOptions
{
	/** 取得單頁失敗時是否繼續擲出；`false`（預設）於失敗時停止聚合並回傳已取得資料 */
	throwError?: boolean;
	/** 每頁請求間隔毫秒 (Milliseconds) */
	delay?: number;
}

/** 登入表單 (Login Form) 參數 */
export interface IWenku8LoginByFormOptions
{
	username: string;
	password: string;
	/** 登入後的跳轉網址 */
	jumpurl?: string;
}

/** 搜尋 (Search) 參數 */
export interface IWenku8SearchOptions
{
	searchkey: string;
	/** 預設 `articlename`（小說標題） */
	searchtype?: IArticleSearchType;
	page?: number;
}

/** 等待登入 (Wait For Login) 選項 */
export interface IWenku8WaitForLoginOptions
{
	/** 輪詢間隔毫秒 (Milliseconds)；預設 2000 */
	interval?: number;
	/** 逾時毫秒 (Milliseconds)；預設 300000（5 分鐘） */
	timeout?: number;
}

/**
 * wenku8 專屬 Session 儲存 id
 *
 * wenku8 頁面帶有 CF 汙染風險（challenge / clearance Cookie），
 * 不與共用 `default` 的其他流程互相污染。
 */
export const WENKU8_STORAGE_ID = 'wenku8';

/** Wenku8 客戶端選項 */
export interface IWenku8ClientOptions
{
	/** Session 儲存 id；預設 {@link WENKU8_STORAGE_ID}，須與建立端 `storage.restore.id` 一致 */
	storageId?: IStorageID;
}

/**
 * Cloudflare 挑戰逾時未自然通過 (Cloudflare Challenge Error)
 *
 * 僅於單次有限時窗內等待自然通過；逾時即停止並回報，不嘗試通過、不重試。
 */
export class Wenku8CloudflareChallengeError extends Error
{
	constructor(url: string)
	{
		super(`Cloudflare challenge detected: ${url}`);

		this.name = 'Wenku8CloudflareChallengeError';
	}
}

/**
 * 該路徑先前已觸發 CF，依被動原則避免再次導航 (CF Blocked Path Error)
 *
 * 路徑僅於實際遭遇挑戰時被動記錄，絕不主動探測哪些路徑會觸發 CF。
 */
export class Wenku8CloudflareBlockedPathError extends Error
{
	constructor(url: string)
	{
		super(`CF-triggering path avoided, navigation skipped: ${url}`);

		this.name = 'Wenku8CloudflareBlockedPathError';
	}
}

/** 書訊與章節列表兩請求間的緩衝毫秒 (Milliseconds)，避免觸發站台頻率限制 */
const BOOK_INFO_CHAPTERS_DELAY = 1500;

/** 登入 Cookie 有效期天數 (Days) */
const COOKIE_EXPIRES_DAYS = 30;

/** 搜尋條件預設值 (Default Search Type)：小說標題 */
const DEFAULT_SEARCH_TYPE: IArticleSearchType = 'articlename';

/**
 * Wenku8 瀏覽器客戶端 (Browser Client)
 *
 * 以 {@link AbstractBrowserAutomation} 為瀏覽器基礎，導航至目標頁面後以 Playwright Locator 解析資料；
 * Cookie（`jieqiUserCharset=gbk`）於 {@link Wenku8Client.init} 一次性建立。
 *
 * 使用範例：
 *
 * ```ts
 * const client = await createWenku8Client({
 *   storage: {
 *     restore: { id: 'default' },
 *     fileStorageOptions: { baseDir: '/absolute/path/to/storage' },
 *   },
 * });
 * const list = await client.articleList({ page: 1 });
 * const info = await client.bookInfo(list.data[0].id);
 * const content = await client.getChapter(info.id, '1');
 * await client.close();
 * ```
 */
export class Wenku8Client
{
	protected readonly automation: AbstractBrowserAutomation;

	/** Session 儲存 id；與建立端 `storage.restore.id` 同源，避免存 / 還原 id 錯位 */
	protected readonly _storageId: IStorageID;

	/** 已被動記錄之 CF 觸發路徑 (CF-Triggered Pathnames)；後續導航一律避免 */
	protected readonly _cfBlockedPaths = new Set<string>();

	protected _inited: boolean = false;

	constructor(automation: AbstractBrowserAutomation, options: IWenku8ClientOptions = {})
	{
		this.automation = automation;
		this._storageId = options.storageId ?? WENKU8_STORAGE_ID;
	}

	/** 主分頁 (Main Page)；導航後由 `automation` 統一追蹤 */
	get page(): Page
	{
		return this.automation.page;
	}

	/** 已被動記錄之 CF 觸發路徑；供觀察與除錯 */
	get cfBlockedPaths(): readonly string[]
	{
		return [...this._cfBlockedPaths];
	}

	/**
	 * 初始化用戶端；重複呼叫僅執行一次 (Idempotent)
	 *
	 * 站台預設以系統編碼輸出，`jieqiUserCharset=gbk` 讓頁面維持 GBK 字串供解析。
	 */
	async init(): Promise<this>
	{
		if (this._inited)
		{
			return this;
		}

		this._inited = true;

		/** context 於首次導航前尚不存在；先行建立以掛載 Cookie（`storage.restore` 亦於此時套用） */
		const context = this.automation.context ?? await this.automation.newContext();

		await context.addCookies([
			{
				name: 'jieqiUserCharset',
				value: 'gbk',
				domain: 'www.wenku8.net',
				path: '/',
				expires: tzDayjsSafeParse()
					.add(COOKIE_EXPIRES_DAYS, 'day')
					.unix(),
			},
		]);

		return this;
	}

	/** 關閉底層瀏覽器自動化資源 */
	async close(): Promise<void>
	{
		await this.automation.close();
	}

	/**
	 * 導航至目標 URL；沿用主分頁，頁面不存在時自動建立；不保留導航結果
	 *
	 * 先前已觸發 CF 的路徑直接以 {@link Wenku8CloudflareBlockedPathError} 拒絕導航，
	 * 避免再次觸發、累積失敗。
	 */
	protected async _goto(url: string)
	{
		const { pathname } = new URL(url);

		if (this._cfBlockedPaths.has(pathname))
		{
			throw new Wenku8CloudflareBlockedPathError(url);
		}

		await this.automation.goto(url, {
			ensurePage: true,
			gotoOptions: {
				waitUntil: 'domcontentloaded',
			},
		});

		await this._awaitCloudflareChallenge();
	}

	/**
	 * 等待 Cloudflare 挑戰頁 (Challenge) 自行通過
	 *
	 * CF 是否通過由 Cloudflare 自動判定，遭遇挑戰不等於必定失敗；
	 * 僅於單次有限時窗內等待自然通過——**絕不嘗試通過**（不點擊、不模擬、不規避），
	 * 亦不重新導航或重試（短時間內失敗次數越多越易招致封鎖）。
	 * 逾時未通過即拋出 {@link Wenku8CloudflareChallengeError} 停止後續解析。
	 */
	protected async _awaitCloudflareChallenge(timeout = 30000): Promise<void>
	{
		const page = this.page;
		const maxAttempts = Math.max(1, Math.ceil(timeout / 1000));

		for (let attempt = 0; attempt < maxAttempts; attempt++)
		{
			const challenged = await page.evaluate(() =>
			{
				return typeof (globalThis as { _cf_chl_opt?: unknown })._cf_chl_opt !== 'undefined'
					|| document.querySelector('#challenge-error-text') != null;
			})
				.catch(() => false)
			;

			if (!challenged)
			{
				return;
			}

			/** 被動遭遇即記錄路徑（絕不主動探測），後續導航避免再次觸發 */
			this._cfBlockedPaths.add(new URL(page.url()).pathname);

			await this._delay(1000);
		}

		throw new Wenku8CloudflareChallengeError(page.url());
	}

	/** 延遲指定毫秒 (Delay in Milliseconds) */
	protected _delay(ms: number): Promise<void>
	{
		return new Promise(resolve => setTimeout(resolve, ms));
	}

	/** 目前頁面是否為站內頁面 */
	protected _isWenku8Page(): boolean
	{
		try
		{
			return new URL(this.page.url()).hostname.endsWith('wenku8.net');
		}
		catch
		{
			return false;
		}
	}

	/** 以登出連結 (Logout Link) 判斷目前頁面的登入狀態 */
	protected async _detectLoggedIn(): Promise<boolean>
	{
		return this.page
			.locator('a[href="logout.php"], a[href="/logout.php"], a[href="https://www.wenku8.net/logout.php"]')
			.first()
			.isVisible()
			.catch(() => false)
		;
	}

	/**
	 * 依頁碼序聚合列表結果 (Handle Article List All)
	 *
	 * 於超出總頁數、取得空頁、頁碼未前進或單頁失敗時停止；
	 * 成功合併的資料以 {@link uniqById} 去重。
	 */
	protected async _handleArticleListAll<T extends IWenku8RecentUpdate>(
		fetchPage: (page: number) => Promise<T>,
		from: number,
		to: number,
		options?: IWenku8ArticleListAllOptions,
	): Promise<T & { from: number; to: number }>
	{
		const { throwError = false, delay = 0 } = options ?? {};

		const first = await fetchPage(from);

		const data = [...first.data];
		let lastUpdate = first.last_update_time;
		let end = first.end;
		let current = from;

		while (current < to)
		{
			const next = current + 1;

			if (end > 0 && next > end)
			{
				break;
			}

			if (delay)
			{
				await this._delay(delay);
			}

			let ret: T;

			try
			{
				ret = await fetchPage(next);
			}
			catch (error)
			{
				if (throwError)
				{
					throw error;
				}

				break;
			}

			if (ret.page !== next || !ret.data.length)
			{
				break;
			}

			current = ret.page;
			data.push(...ret.data);
			lastUpdate = Math.max(lastUpdate, ret.last_update_time);
			end = ret.end || end;
		}

		return {
			...first,
			from,
			to: current,
			last_update_time: lastUpdate,
			end,
			data: uniqById(data),
		};
	}

	/**
	 * 讀取小說列表 (Article List)
	 *
	 * @param params - 分頁與篩選參數；預設為列表首頁
	 * @returns 列表解析結果，含每筆書目與總頁數
	 */
	async articleList(params: IWenku8ArticleListParams = {}): Promise<IWenku8RecentUpdate>
	{
		await this._goto(buildWenku8ArticleListUrl(params));

		return this._parseArticleList(params);
	}

	/**
	 * 讀取小說資訊 (Book Info)
	 *
	 * @param novel_id - 小說編號
	 * @returns 書目資訊；站台無對應章節連結時 `cid` 為 `undefined`
	 */
	async bookInfo(novel_id: string): Promise<IWenku8RecentUpdateRowBook>
	{
		await this._goto(buildWenku8BookInfoUrl(novel_id));

		return this._parseBookInfo(novel_id);
	}

	/**
	 * 讀取章節列表 (Book Chapters)
	 *
	 * @param novel_id - 小說編號
	 * @param cid - 分類編號；提供時寫入各章節的 `cid`
	 */
	async bookChapters(novel_id: string, cid?: string): Promise<IWenku8BookChapters>
	{
		await this._goto(buildWenku8ReaderUrl(novel_id));

		return this._parseBookChapters(novel_id, cid);
	}

	/**
	 * 讀取章節內容 (Chapter Content)
	 *
	 * @param novel_id - 小說編號
	 * @param chapter_id - 章節編號
	 * @param options - `rawHtml` 時附帶原始 HTML
	 */
	async getChapter(novel_id: string, chapter_id: string, options: IWenku8GetChapterOptions = {}): Promise<IWenku8ChapterContent>
	{
		await this._goto(buildWenku8ReaderUrl(novel_id, chapter_id));

		return this._parseChapter(novel_id, chapter_id, options);
	}

	/** 讀取排行榜 (Toplist)；排序值見 {@link IArticleToplistSortType} */
	async articleToplist(
		page: number = 1,
		sort: IArticleToplistSortType = 'lastupdate',
	): Promise<IWenku8RecentUpdateWithSortType>
	{
		await this._goto(buildWenku8ToplistUrl({ page, sort }));

		const ret = await this._parseArticleList({ page });

		return {
			...ret,
			sort,
		};
	}

	/**
	 * 讀取小說列表的頁範圍聚合 (Article List All)
	 *
	 * @param from - 起始頁碼（含）
	 * @param to - 結束頁碼（含）；預設 `Infinity`，由總頁數或空頁自動停止
	 * @param options - 失敗策略與頁間延遲
	 * @param params - 除 `page` 外的列表查詢參數（如 `fullflag`）
	 */
	async articleListAll(
		from: number,
		to: number = Infinity,
		options?: IWenku8ArticleListAllOptions,
		params?: Omit<IWenku8ArticleListParams, 'page'>,
	): Promise<IWenku8RecentUpdate & { from: number; to: number }>
	{
		return this._handleArticleListAll(
			page => this.articleList({ ...params, page }),
			from,
			to,
			options,
		);
	}

	/**
	 * 讀取排行榜的頁範圍聚合 (Toplist All)
	 *
	 * 參數意義同 {@link Wenku8Client.articleListAll}，`sort` 於每頁套用相同排序。
	 */
	async articleToplistAll(
		from: number,
		to: number = Infinity,
		options?: IWenku8ArticleListAllOptions,
		sort: IArticleToplistSortType = 'lastupdate',
	): Promise<IWenku8RecentUpdateWithSortType & { from: number; to: number }>
	{
		return this._handleArticleListAll(
			page => this.articleToplist(page, sort),
			from,
			to,
			options,
		);
	}

	/**
	 * 讀取書訊並接續取得章節列表 (Book Info With Chapters)
	 *
	 * 兩請求間留緩衝，避免連續請求觸發站台頻率限制。
	 */
	async bookInfoWithChapters(novel_id: string): Promise<IWenku8RecentUpdateRowBookWithChapters>
	{
		const data = await this.bookInfo(novel_id);

		await this._delay(BOOK_INFO_CHAPTERS_DELAY);

		const { chapters } = await this.bookChapters(data.id ?? novel_id, data.cid);

		return {
			...data,
			chapters,
		};
	}

	/**
	 * 檢查目前是否已登入 (Is Login)
	 *
	 * 尚未處於站內頁面時自動導向 {@link WENKU8_HOME_URL} 判斷。
	 */
	async isLogin(): Promise<boolean>
	{
		if (!this._isWenku8Page())
		{
			await this._goto(WENKU8_HOME_URL);
		}

		return this._detectLoggedIn();
	}

	/**
	 * 等待使用者於瀏覽器完成手動登入 (Wait For Login)
	 *
	 * 站台已關閉訪客瀏覽（未登入一律轉址 `login.php`），無憑證的自動化場景
	 * 以此輪詢 {@link Wenku8Client.isLogin}，待使用者手動登入後繼續後續流程。
	 *
	 * @returns 是否於逾時前進入登入狀態
	 */
	async waitForLogin(options: IWenku8WaitForLoginOptions = {}): Promise<boolean>
	{
		const { interval = 2000, timeout = 300000 } = options;
		const maxAttempts = Math.max(1, Math.ceil(timeout / interval));

		for (let attempt = 0; attempt < maxAttempts; attempt++)
		{
			if (await this.isLogin())
			{
				return true;
			}

			if (attempt + 1 < maxAttempts)
			{
				await this._delay(interval);
			}
		}

		return false;
	}

	/**
	 * 將目前 Session（Cookie 與 localStorage）持久化 (Save Session)
	 *
	 * {@link Wenku8Client.loginByForm} 成功後自動呼叫；手動登入流程
	 * （{@link Wenku8Client.waitForLogin} 偵測完成）亦應呼叫一次。
	 * 儲存 id 取自 {@link IWenku8ClientOptions.storageId}；建立端以
	 * `storage: { restore: true | { id } }` 於 context 建立時自動還原。
	 */
	async saveSession(): Promise<void>
	{
		await this.automation.storage.sessions.save(
			this._storageId,
			await this.automation.context.storageState(),
		);
	}

	/**
	 * 以站內登入表單登入 (Login by Form)
	 *
	 * 已登入且未指定 `force` 時略過並回傳 `true`；成功後持久化 Session 供後續啟動還原。
	 *
	 * @returns 是否處於登入狀態
	 */
	async loginByForm(opts: IWenku8LoginByFormOptions, force?: boolean): Promise<boolean>
	{
		if (!force && await this.isLogin())
		{
			return true;
		}

		await this._goto(buildWenku8LoginUrl(opts.jumpurl));

		const page = this.page;
		const form = page.locator('form[name="frmlogin"]');

		await form.waitFor({ state: 'visible' });

		await form.locator('input[name="username"]')
			.fill(opts.username)
		;
		await form.locator('input[name="password"]')
			.fill(opts.password)
		;

		const usecookie = form.locator('select[name="usecookie"]');

		if (await usecookie.count())
		{
			await usecookie.selectOption('315360000');
		}

		await form.locator('[type="submit"]')
			.click()
		;

		await page.waitForLoadState('networkidle');

		const loggedIn = await this._detectLoggedIn() || (await page.title()).includes('成功');

		if (!loggedIn)
		{
			throw new Error('Login failed');
		}

		await this.saveSession();

		return true;
	}

	/**
	 * 搜尋小說 (Search)
	 *
	 * `searchkey` 的 GBK 編碼與 query 組裝由 {@link buildWenku8SearchUrl} 負責。
	 */
	async search(opts: IWenku8SearchOptions): Promise<IWenku8SearchList>
	{
		const searchtype = opts.searchtype ?? DEFAULT_SEARCH_TYPE;
		const page = opts.page ?? 1;

		await this._goto(buildWenku8SearchUrl({
			searchtype,
			searchkey: opts.searchkey,
			page,
		}));

		const ret = await this._parseArticleList({ page });

		return {
			...ret,
			searchtype,
			searchkey: opts.searchkey,
		};
	}

	/**
	 * 讀取 Tags 雲集 (Tags)
	 *
	 * @returns 依站台分組（日常系、幻想系、黑深殘、人物屬性、特殊屬性）整理的 Tag 清單
	 */
	async tags(): Promise<IWenku8TagGroup[]>
	{
		await this._goto(buildWenku8TagsUrl());

		const page = this.page;
		const list = page.locator('ul:has(a[href*="?t="])')
			.first()
		;

		const groups: IWenku8TagGroup[] = [];
		let current: IWenku8TagGroup | undefined;

		for (const item of await list.locator('li').all())
		{
			const tagLinks = item.locator('a[href*="?t="]');
			const count = await tagLinks.count();

			if (!count)
			{
				const text = trimUnsafe(await item.textContent());
				const categoryMatch = text.match(new zhRegExpWithPluginEnabled(/^(.+?)\s*Tags[：:]$/));

				if (categoryMatch)
				{
					current = {
						name: categoryMatch[1],
						tags: [],
					};

					groups.push(current);
				}

				continue;
			}

			if (!current)
			{
				continue;
			}

			for (const link of await tagLinks.all())
			{
				const name = trimUnsafe(await link.textContent());
				const href = await link.getAttribute('href');
				const t = href ? new URL(href, WENKU8_ORIGIN).searchParams.get('t') : null;

				if (name && t != null)
				{
					current.tags.push({
						name,
						t,
					});
				}
			}
		}

		return groups;
	}

	/** 解析列表頁的書目列與分頁資訊 */
	protected async _parseArticleList(params: IWenku8ArticleListParams): Promise<IWenku8RecentUpdate>
	{
		const page = this.page;

		/** 列表儲存格內嵌廣告 script 會混入文字比對，先行移除 */
		await page.evaluate(() =>
		{
			document.querySelectorAll('#centerm #content .grid script')
				.forEach(el => el.remove());
		});

		const lastPage = page.locator('#pagelink .last');
		const end = await lastPage.count()
			? Number((await lastPage.textContent())?.trim()) || 0
			: 0;

		const data: IWenku8RecentUpdateRowBook[] = [];
		let lastUpdateTime = 0;

		const cells = page.locator('#centerm #content .grid > tbody > tr > td > div');

		for (const elem of await cells.all())
		{
			const text = trimUnsafe(await elem.textContent());

			if (!text)
			{
				continue;
			}

			let name: string | undefined;
			let cover: string | undefined;

			const coverLink = elem.locator('a[tiptitle]:has(> img), a[title]:has(> img)')
				.first()
			;

			if (await coverLink.count())
			{
				cover = await coverLink.locator('img')
					.first()
					.getAttribute('src') ?? undefined
				;

				name = trimUnsafe(await coverLink.getAttribute('tiptitle') ?? await coverLink.getAttribute('title'));
			}

			let cid: string | undefined;
			let nid: string | undefined;
			let lastUpdateChapterName: string | undefined;

			const novelLink = elem.locator('a[href*="/novel/"]')
				.first()
			;

			if (await novelLink.count())
			{
				const matched = matchWenku8Href(await novelLink.getAttribute('href'));

				cid = matched?.groups.cid;
				nid = matched?.groups.novel_id;
				lastUpdateChapterName = trimUnsafe(await novelLink.textContent());
			}
			else
			{
				const bookLink = elem.locator('a[href*="/book/"]')
					.first()
				;

				if (await bookLink.count())
				{
					const matched = matchWenku8Href(await bookLink.getAttribute('href'));

					nid = matched?.groups.novel_id;
				}
			}

			let lastUpdateTimeRow: number | undefined;

			const dateText = matchTrimmed(text, /(\d+\-\d+\-\d+)/);

			if (dateText)
			{
				lastUpdateTimeRow = dataStringToTimestamp(dateText);
				lastUpdateTime = Math.max(lastUpdateTime, lastUpdateTimeRow);
			}

			const authors = matchTrimmed(text, new zhRegExpWithPluginEnabled(/作者\:([^\n]+)\/分/));
			const status = matchTrimmed(text, new zhRegExpWithPluginEnabled(/\/(?:(?:状|狀)(?:态|態):|(?:字)(?:数|數):[^\/]+\/)([^\n\s]+)/));
			const publisher = matchTrimmed(text, new zhRegExpWithPluginEnabled(/\/分(?:类|類)\:([^\n]+)/));

			data.push({
				id: nid,
				cid,
				name,
				authors,
				publisher,
				status,
				cover,
				last_update_time: lastUpdateTimeRow,
				last_update_chapter_name: lastUpdateChapterName,
			});
		}

		return {
			page: params.page ?? 1,
			end,
			last_update_time: lastUpdateTime,
			data,
			params,
		};
	}

	/** 解析書訊頁的基本欄位、封面、簡介與章節入口 */
	protected async _parseBookInfo(novel_id: string): Promise<IWenku8RecentUpdateRowBook>
	{
		const page = this.page;
		const data: IWenku8RecentUpdateRowBook = {
			id: novel_id,
			last_update_time: 0,
		};

		const title = page.locator('#content table')
			.first()
			.locator('table')
			.first()
			.locator('td > span > b')
			.first()
		;

		if (await title.count())
		{
			data.name = trimUnsafe(await title.textContent());
		}

		const metaCells = page.locator('#content table')
			.first()
			.locator('tr:not(table) td')
		;

		for (const elem of await metaCells.all())
		{
			const text = trimUnsafe(await elem.textContent());

			const category = matchTrimmed(text, new zhRegExpWithPluginEnabled(/分(?:类|類)：([^\n]+)/));

			if (category)
			{
				data.publisher = category;
				continue;
			}

			const author = matchTrimmed(text, new zhRegExpWithPluginEnabled(/作者：([^\n]+)/));

			if (author)
			{
				data.authors = author;
				continue;
			}

			const status = matchTrimmed(text, new zhRegExpWithPluginEnabled(/(?:状|狀)(?:态|態)：([^\n]+)/));

			if (status)
			{
				data.status = status;
				continue;
			}

			const updated = matchTrimmed(text, new zhRegExpWithPluginEnabled(/更新：(\d+\-\d+\-\d+)/));

			if (updated)
			{
				data.last_update_time = dataStringToTimestamp(updated);
			}
		}

		const content = page.locator('#content > div > table')
			.nth(1)
		;

		const hotText = content.locator('.hottext')
			.first()
		;

		if (await hotText.count())
		{
			const hotTextContent = await hotText.textContent() ?? '';

			if (new zhRegExpWithPluginEnabled(/因版权问题|因版權問題/).test(hotTextContent))
			{
				data.copyright_remove = true;
			}
		}

		const coverImage = content.locator('img')
			.first()
		;

		if (await coverImage.count())
		{
			data.cover = await coverImage.getAttribute('src') ?? undefined;
		}

		const desc = content.locator('.hottext + br + span')
			.last()
		;

		if (await desc.count())
		{
			data.desc = trimUnsafe(await desc.textContent());
		}

		let novelLink = content.locator('a[href*="/novel/"]')
			.first()
		;

		if (!await novelLink.count())
		{
			novelLink = page.locator('#content > div > div > div a[href*="/novel/"]')
				.first()
			;
		}

		if (await novelLink.count())
		{
			const matched = matchWenku8Href(await novelLink.getAttribute('href'));

			data.cid = matched?.groups.cid;
			data.last_update_chapter_name = trimUnsafe(await novelLink.textContent());
		}

		if (await hotText.count())
		{
			const tags = trimUnsafe(await hotText.textContent());

			const tagsMatch = tags.match(new zhRegExpWithPluginEnabled(/^作品Tags：([\s\S]*)$/));

			if (tagsMatch)
			{
				const list = tagsMatch[1]
					.split(/\s+/)
					.filter(Boolean)
				;

				if (list.length)
				{
					data.tags = list;
				}
			}
		}

		return data;
	}

	/** 解析閱讀器頁的卷與章節結構 */
	protected async _parseBookChapters(novel_id: string, cid?: string): Promise<IWenku8BookChapters>
	{
		const page = this.page;

		let name = '';

		const title = page.locator('body > #title');

		if (await title.count())
		{
			name = trimUnsafe(await title.textContent());
		}

		let authors = '';

		const info = page.locator('#info');

		if (await info.count())
		{
			authors = trimUnsafe((await info.textContent() ?? '').replace(new zhRegExpWithPluginEnabled(/^[^：]+：/g), ''));
		}

		const data: IWenku8BookChapters = {
			id: novel_id,
			cid,
			name,
			authors,
			chapters: [],
		};

		/** 卷標 (`vcss`) 與章節 (`ccss`) 交錯出現；首格即章節時補一個無名卷以維持索引有效 */
		let volumeOrder = -1;
		let chapterOrder = 0;

		const cells = page.locator('.css td.vcss, td.ccss');

		for (const elem of await cells.all())
		{
			const classes = (await elem.getAttribute('class'))?.split(/\s+/) ?? [];

			if (classes.includes('vcss'))
			{
				volumeOrder++;
				chapterOrder = 0;

				data.chapters[volumeOrder] = {
					volume_name: trimUnsafe(await elem.textContent()),
					volume_order: volumeOrder,
					chapters: [],
				};

				continue;
			}

			if (volumeOrder < 0)
			{
				volumeOrder = 0;

				data.chapters[volumeOrder] = {
					volume_name: '',
					volume_order: volumeOrder,
					chapters: [],
				};
			}

			const link = elem.locator('a')
				.first()
			;

			if (await link.count())
			{
				const matched = matchWenku8Href(await link.getAttribute('href'));

				const chapter: IWenku8BookChapter = {
					novel_id,
					cid: cid ?? '',
					chapter_id: matched?.groups.chapter_id ?? '',
					chapter_name: trimUnsafe(await link.textContent()),
					chapter_order: chapterOrder,
				};

				data.chapters[volumeOrder]
					.chapters
					.push(chapter)
				;
			}

			chapterOrder++;
		}

		return data;
	}

	/** 解析章節內文，移除站內附註區塊後取得純文字與圖片 */
	protected async _parseChapter(novel_id: string, chapter_id: string, options: IWenku8GetChapterOptions): Promise<IWenku8ChapterContent>
	{
		const page = this.page;
		const content = page.locator('#content');

		const commentBlock = content.locator('#contentdp');

		if (await commentBlock.count())
		{
			await commentBlock.evaluate(el => el.remove());
		}

		const imgs: string[] = [];

		for (const img of await content.locator('img[src]').all())
		{
			const src = (await img.getAttribute('src'))?.trim();

			if (src)
			{
				imgs.push(src);
			}
		}

		const text = trimUnsafe(await content.textContent());

		const html = options.rawHtml
			? await content.innerHTML()
			: undefined
		;

		return {
			novel_id,
			chapter_id,
			imgs,
			text,
			html,
		};
	}
}
