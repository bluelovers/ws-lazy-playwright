import urlencode from 'urlencode3';
import type { IArticleSearchType, IArticleToplistSortType, IWenku8ArticleListParams, IWenku8MatchGroups } from './types/wenku8-data-types';

/** Wenku8 網站來源 (Origin) */
export const WENKU8_ORIGIN = 'https://www.wenku8.net';

/** URL pattern 對應的解析動作 (Pattern Action) */
export enum EnumWenku8PatternAction
{
	articleList = 'articleList',
	articleToplist = 'articleToplist',
	bookInfo = 'bookInfo',
	bookChapters = 'bookChapters',
	getChapter = 'getChapter',
	search = 'search',
	tags = 'tags',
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
		action: EnumWenku8PatternAction.articleToplist,
		description: '排行榜頁面',
		patterns: [
			/\/modules\/article\/toplist\.php/,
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
	{
		action: EnumWenku8PatternAction.search,
		description: '搜尋結果頁面',
		patterns: [
			/\/modules\/article\/search\.php/,
		],
	},
	{
		action: EnumWenku8PatternAction.tags,
		description: 'Tags 雲集頁面',
		patterns: [
			/\/modules\/article\/tags\.php/,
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

/**
 * 解析連結 `href` 對應的站內 URL
 *
 * `href` 可為相對路徑（如靜態章節頁的 `185221.htm`），提供 `base` 時先正規化為絕對網址再匹配；
 * 無 href、正規化失敗或無符合時回傳 `null`。
 */
export function matchWenku8Href(href: string | null | undefined, base?: string): IWenku8UrlMatch | null
{
	if (!href)
	{
		return null;
	}

	try
	{
		return matchWenku8Url(base ? new URL(href, base).href : href);
	}
	catch
	{
		return null;
	}
}

/**
 * 將輸入正規化為可解析的絕對網址 (Resolve Wenku8 URL)
 *
 * 支援完整網址（`https://www.wenku8.net/book/4578.htm`）、去協定網址
 * （`www.wenku8.net/book/4578.htm`）與站內路徑（`book/4578.htm` / `/book/4578.htm`）。
 */
export function resolveWenku8Url(url: string): string
{
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url))
	{
		return url;
	}

	if (url.startsWith('//'))
	{
		return `https:${url}`;
	}

	/** 首段具點即視為主機位址（如 `www.wenku8.net/...`），否則以站內 origin 解析相對路徑 */
	if (/^(?:[\w-]+\.)+[\w-]+\//.test(url))
	{
		return `https://${url}`;
	}

	return new URL(url, WENKU8_ORIGIN).toString();
}

/**
 * 免登入路徑 (Login-Free Path) 模式
 *
 * 站台對訪客全面轉址登入，僅下列頁面形態直接開放（實站驗證之清單）。
 */
export const WENKU8_LOGIN_FREE_PATTERNS: readonly RegExp[] = [
	/\/book\/\d+\.htm/,
	/\/novel\/\d+\/\d+\/index\.htm/,
	/\/novel\/\d+\/\d+\/\d+\.htm/,
	/\/modules\/article\/reviewshow\.php/,
	/\/modules\/article\/authorarticle\.php/,
	/\/modules\/article\/reviews\.php/,
];

/** 判斷 URL 是否為免登入路徑（訪客可直接瀏覽，導航前無需等待登入） */
export function isWenku8LoginFreeUrl(url: string): boolean
{
	return WENKU8_LOGIN_FREE_PATTERNS.some(pattern => pattern.test(url));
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

/** 由搜尋 URL 取出 GBK 解碼後的 `searchkey`（站台 query 以 GBK 編碼）；無該參數回傳空字串 */
export function extractWenku8SearchKey(url: string): string
{
	const match = url.match(/[?&]searchkey=([^&]*)/);

	return match ? urlencode.decode(match[1], 'gbk') : '';
}

/** 建立靜態書頁 (Book Page) URL */
export function buildWenku8BookPageUrl(novel_id: string): string
{
	return new URL(`/book/${novel_id}.htm`, WENKU8_ORIGIN).toString();
}

/** 建立靜態章節索引頁 (Novel Index) URL */
export function buildWenku8NovelIndexUrl(cid: string, novel_id: string): string
{
	return new URL(`/novel/${cid}/${novel_id}/index.htm`, WENKU8_ORIGIN).toString();
}

/** 建立靜態章節頁 (Novel Chapter) URL */
export function buildWenku8NovelChapterUrl(cid: string, novel_id: string, chapter_id: string): string
{
	return new URL(`/novel/${cid}/${novel_id}/${chapter_id}.htm`, WENKU8_ORIGIN).toString();
}

/** 建立書評詳情 (Review Show) URL；書評系列 (Review Series) 之詳情端，由書評列表列內連結導入 */
export function buildWenku8ReviewShowUrl(rid: string): string
{
	const url = new URL('/modules/article/reviewshow.php', WENKU8_ORIGIN);

	url.searchParams.set('rid', rid);

	return url.toString();
}

/** 建立作者作品列表 (Author Articles) URL；`author` 以 GBK 編碼（站台以 GBK 解析 query） */
export function buildWenku8AuthorArticleUrl(author: string): string
{
	const url = new URL('/modules/article/authorarticle.php', WENKU8_ORIGIN);

	/** 與搜尋相同：GBK 百分比編碼須以字串組接，經 `searchParams.set` 會被二次編碼 */
	url.search = `author=${urlencode(author, 'gbk')}`;

	return url.toString();
}

/** 建立書評列表 (Review List) URL；書評系列 (Review Series) 之列表端，`type` 預設 `all` */
export function buildWenku8ReviewListUrl(novel_id: string, type = 'all'): string
{
	const url = new URL('/modules/article/reviews.php', WENKU8_ORIGIN);

	url.searchParams.set('aid', novel_id);
	url.searchParams.set('type', type);

	return url.toString();
}

/** 站內慣用入口（最近更新排行榜），用於尚未導航時的首次落地頁 */
export const WENKU8_HOME_URL = buildWenku8ToplistUrl({ sort: 'lastupdate' });
