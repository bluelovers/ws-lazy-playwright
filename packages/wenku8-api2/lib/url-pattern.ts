import urlencode from 'urlencode3';
import type { IArticleSearchType, IArticleToplistSortType, IWenku8ArticleListParams, IWenku8MatchGroups } from './types/wenku8-data-types';

/** Wenku8 網站來源 (Origin) */
export const WENKU8_ORIGIN = 'https://www.wenku8.net';

/** URL pattern 對應的解析動作 (Pattern Action) */
export enum EnumWenku8PatternAction
{
	articleList = 'articleList',
	bookInfo = 'bookInfo',
	bookChapters = 'bookChapters',
	getChapter = 'getChapter',
}

/** 單一 URL pattern 定義 */
export interface IWenku8UrlPattern
{
	action: EnumWenku8PatternAction;
	description: string;
	patterns: RegExp[];
}

/** URL 匹配結果 */
export interface IWenku8UrlMatch
{
	action: EnumWenku8PatternAction;
	pattern: IWenku8UrlPattern;
	groups: IWenku8MatchGroups;
}

/**
 * 預設 URL pattern 列表
 *
 * 順序即匹配優先序：`getChapter`（reader 帶 cid）須早於 `bookChapters`（reader 不帶 cid），
 * `/novel/cid/nid/chapter.htm` 須早於 `/novel/cid/nid/`（目錄形式）。
 */
export const WENKU8_URL_PATTERNS: readonly IWenku8UrlPattern[] = [
	{
		action: EnumWenku8PatternAction.articleList,
		description: '小說列表頁面',
		patterns: [
			/\/modules\/article\/articlelist\.php/,
		],
	},
	{
		action: EnumWenku8PatternAction.bookInfo,
		description: '小說資訊頁面',
		patterns: [
			/\/modules\/article\/articleinfo\.php\?id=(?<novel_id>\d+)/,
			/\/book\/(?<novel_id>\d+)\.htm/,
		],
	},
	{
		action: EnumWenku8PatternAction.getChapter,
		description: '章節內容頁面',
		patterns: [
			/\/modules\/article\/reader\.php\?aid=(?<novel_id>\d+)&cid=(?<chapter_id>\d+)/,
			/\/novel\/(?<cid>\d+)\/(?<novel_id>\d+)\/(?<chapter_id>\d+)\.htm/,
		],
	},
	{
		action: EnumWenku8PatternAction.bookChapters,
		description: '小說章節列表頁面',
		patterns: [
			/\/modules\/article\/reader\.php\?aid=(?<novel_id>\d+)$/,
			/\/novel\/(?<cid>\d+)\/(?<novel_id>\d+)(?:\/(?:index\.htm)?)?$/,
		],
	},
] satisfies readonly IWenku8UrlPattern[];

/** 依 URL 匹配對應的 pattern；無符合時回傳 `null` */
export function matchWenku8Url(url: string): IWenku8UrlMatch | null
{
	for (const pattern of WENKU8_URL_PATTERNS)
	{
		for (const regex of pattern.patterns)
		{
			const match = regex.exec(url);

			if (match)
			{
				return {
					action: pattern.action,
					pattern,
					groups: { ...match.groups },
				};
			}
		}
	}

	return null;
}

/** 解析連結 `href`（可為相對路徑）對應的站內 URL；無 href 或無符合時回傳 `null` */
export function matchWenku8Href(href: string | null | undefined): IWenku8UrlMatch | null
{
	return href ? matchWenku8Url(href) : null;
}

/** 建立小說列表頁 URL；空值參數不寫入 query */
export function buildWenku8ArticleListUrl(params: IWenku8ArticleListParams = {}): string
{
	const url = new URL('/modules/article/articlelist.php', WENKU8_ORIGIN);

	for (const [key, value] of Object.entries(params))
	{
		if (value != null && value !== '')
		{
			url.searchParams.set(key, String(value));
		}
	}

	return url.toString();
}

/** 建立小說資訊頁 URL；固定要求 `charset=gbk` 以取得簡體頁面原始字串 */
export function buildWenku8BookInfoUrl(novel_id: string): string
{
	const url = new URL('/modules/article/articleinfo.php', WENKU8_ORIGIN);

	url.searchParams.set('id', novel_id);
	url.searchParams.set('charset', 'gbk');

	return url.toString();
}

/**
 * 建立閱讀器 (Reader) URL
 *
 * `chapter_id` 省略時為章節列表頁，提供時為章節內容頁。
 */
export function buildWenku8ReaderUrl(novel_id: string, chapter_id?: string): string
{
	const url = new URL('/modules/article/reader.php', WENKU8_ORIGIN);

	url.searchParams.set('aid', novel_id);

	if (chapter_id != null)
	{
		url.searchParams.set('cid', chapter_id);
	}

	return url.toString();
}

/** 建立排行榜頁 (Toplist) URL；`sort` 為必填排序值 */
export function buildWenku8ToplistUrl(params: {
	page?: number;
	sort: IArticleToplistSortType;
}): string
{
	const url = new URL('/modules/article/toplist.php', WENKU8_ORIGIN);

	url.searchParams.set('sort', params.sort);

	if (params.page != null)
	{
		url.searchParams.set('page', String(params.page));
	}

	return url.toString();
}

/** 建立 Tags 雲集頁 URL；`t` 提供時為單一 Tag 檢索 */
export function buildWenku8TagsUrl(t?: string): string
{
	const url = new URL('/modules/article/tags.php', WENKU8_ORIGIN);

	if (t != null && t !== '')
	{
		url.searchParams.set('t', t);
	}

	return url.toString();
}

/** 建立登入頁 URL；`jumpurl` 提供時為登入後的跳轉目標 */
export function buildWenku8LoginUrl(jumpurl?: string): string
{
	const url = new URL('/login.php', WENKU8_ORIGIN);

	if (jumpurl)
	{
		url.searchParams.set('jumpurl', jumpurl);
	}

	return url.toString();
}

/**
 * 建立搜尋結果頁 URL
 *
 * `searchkey` 以 GBK 編碼寫入 query——站台以 GBK 解析 `$_GET`，UTF-8 會產生亂碼；
 * `urlencode` 回傳的已是百分比編碼字串，須以字串組接 query（經 `searchParams.set` 會被二次編碼）。
 */
export function buildWenku8SearchUrl(params: {
	searchtype: IArticleSearchType;
	searchkey: string;
	page: number;
}): string
{
	const url = new URL('/modules/article/search.php', WENKU8_ORIGIN);

	url.search = `searchtype=${params.searchtype}&searchkey=${urlencode(params.searchkey, 'gbk')}&page=${params.page}`;

	return url.toString();
}

/** 站內慣用入口（最近更新排行榜），用於尚未導航時的首次落地頁 */
export const WENKU8_HOME_URL = buildWenku8ToplistUrl({ sort: 'lastupdate' });
