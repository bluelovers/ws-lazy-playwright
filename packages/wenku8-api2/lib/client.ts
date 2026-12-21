import type { Page } from 'playwright';
import { millisecondsToSeconds } from 'dayjs-tz-helper';
import type { AbstractBrowserAutomation } from 'lazy-playwright-impl/lib/core/browser-automation';
import type {
	IWenku8ArticleListParams,
	IWenku8BookChapter,
	IWenku8BookChapters,
	IWenku8BookVolume,
	IWenku8ChapterContent,
	IWenku8RecentUpdate,
	IWenku8RecentUpdateRowBook,
} from './types';
import {
	buildWenku8ArticleListUrl,
	buildWenku8BookInfoUrl,
	buildWenku8ReaderUrl,
	matchWenku8Url,
} from './url-pattern';
import { removeZeroWidth } from 'zero-width';
import { dataStringToTimestamp, trimUnsafe } from './util';
import type { IGotoResult } from '@lazy-playwright/util-page/lib/goto-util';

/** 章節內容解析選項 */
export interface IWenku8GetChapterOptions
{
	/** true 時於結果附帶 `#content` 的原始 HTML */
	rawHtml?: boolean;
}

/**
 * Wenku8 瀏覽器客戶端 (Browser Client)
 *
 * 以 {@link AbstractBrowserAutomation} 為瀏覽器基礎，導航至目標頁面後以 Playwright Locator 解析資料；
 * Cookie（`jieqiUserCharset=gbk`）於 {@link Wenku8Client.init} 一次性建立。
 *
 * 使用範例：
 *
 * ```ts
 * const client = await createWenku8Client();
 * const list = await client.articleList({ page: 1 });
 * const info = await client.bookInfo(list.data[0].id);
 * const content = await client.getChapter(info.id, '1');
 * await client.close();
 * ```
 */
export class Wenku8Client
{
	protected readonly automation: AbstractBrowserAutomation;

	protected _inited: boolean = false;

	constructor(automation: AbstractBrowserAutomation)
	{
		this.automation = automation;
	}

	/** 主分頁 (Main Page)；導航後由 `automation` 統一追蹤 */
	get page(): Page
{
		return this.automation.page;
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

		await this.automation.context.addCookies([
			{
				name: 'jieqiUserCharset',
				value: 'gbk',
				domain: 'www.wenku8.net',
				path: '/',
				expires: millisecondsToSeconds(Date.now()) + 86400 * 30,
			},
		]);

		return this;
	}

	/** 關閉底層瀏覽器自動化資源 */
	async close(): Promise<void>
	{
		await this.automation.close();
	}

	/** 導航至目標 URL；沿用主分頁，頁面不存在時自動建立；不保留導航結果 */
	protected async _goto(url: string)
	{
		await this.automation.goto(url, {
			ensurePage: true,
			gotoOptions: {
				waitUntil: 'domcontentloaded',
			},
		});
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
				const href = await novelLink.getAttribute('href');
				const matched = href ? matchWenku8Url(href) : null;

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
					const href = await bookLink.getAttribute('href');
					const matched = href ? matchWenku8Url(href) : null;

					nid = matched?.groups.novel_id;
				}
			}

			let lastUpdateTimeRow: number | undefined;

			const dateMatch = text.match(/(\d+\-\d+\-\d+)/);

			if (dateMatch)
			{
				lastUpdateTimeRow = dataStringToTimestamp(dateMatch[1]);
				lastUpdateTime = Math.max(lastUpdateTime, lastUpdateTimeRow);
			}

			let authors: string | undefined;
			let status: string | undefined;
			let publisher: string | undefined;

			const authorsMatch = text.match(/作者\:([^\n]+)\/分/);

			if (authorsMatch)
			{
				authors = trimUnsafe(authorsMatch[1]);
			}

			const statusMatch = text.match(/\/(?:(?:状|狀)(?:态|態):|(?:字)(?:数|數):[^\/]+\/)([^\n\s]+)/);

			if (statusMatch)
			{
				status = trimUnsafe(statusMatch[1]);
			}

			const publisherMatch = text.match(/\/分(?:类|類)\:([^\n]+)/);

			if (publisherMatch)
			{
				publisher = trimUnsafe(publisherMatch[1]);
			}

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

			const categoryMatch = text.match(/分(?:类|類)：([^\n]+)/);

			if (categoryMatch)
			{
				data.publisher = trimUnsafe(categoryMatch[1]);
				continue;
			}

			const authorMatch = text.match(/作者：([^\n]+)/);

			if (authorMatch)
			{
				data.authors = trimUnsafe(authorMatch[1]);
				continue;
			}

			const statusMatch = text.match(/(?:状|狀)(?:态|態)：([^\n]+)/);

			if (statusMatch)
			{
				data.status = trimUnsafe(statusMatch[1]);
				continue;
			}

			const updateMatch = text.match(/更新：(\d+\-\d+\-\d+)/);

			if (updateMatch)
			{
				data.last_update_time = dataStringToTimestamp(updateMatch[1]);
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

			if (/因版权问题|因版權問題/.test(hotTextContent))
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
			const href = await novelLink.getAttribute('href');
			const matched = href ? matchWenku8Url(href) : null;

			data.cid = matched?.groups.cid;
			data.last_update_chapter_name = trimUnsafe(await novelLink.textContent());
		}

		if (await hotText.count())
		{
			const tags = trimUnsafe(await hotText.textContent());

			const tagsMatch = tags.match(/^作品Tags：([\s\S]*)$/);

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
			authors = trimUnsafe((await info.textContent() ?? '').replace(/^[^：]+：/g, ''));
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
				const href = await link.getAttribute('href');
				const matched = href ? matchWenku8Url(href) : null;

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

		const text = removeZeroWidth(await content.textContent() ?? '')
			.replace(/^\n+|\s+$/g, '')
		;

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
