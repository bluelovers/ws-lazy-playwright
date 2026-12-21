/**
 * Unix 時間戳，單位為秒 (Unix Timestamp in Seconds)
 *
 * 兩份既有 Wenku8 實作皆以秒回傳（`unix()`），沿用以維持欄位單位相容。
 *
 * @example dayjs().unix()
 */
export type ITimestampUnix = number;

/** 列表頁單筆書目列 (Row Book)；列表與書訊頁共用，未取得的欄位為 `undefined` */
export interface IWenku8RecentUpdateRowBook
{
	id?: string;
	cid?: string;
	name?: string;
	authors?: string;
	publisher?: string;
	status?: string;
	cover?: string;
	last_update_time?: ITimestampUnix;
	last_update_chapter_name?: string;
	tags?: string[];
	desc?: string;
	copyright_remove?: boolean;
}

/** 文章列表 (Article List) 查詢參數 */
export interface IWenku8ArticleListParams
{
	page?: number;
	fullflag?: 0 | 1;
	class?: string;
	initial?: string;
}

/** 文章列表解析結果 */
export interface IWenku8RecentUpdate
{
	/** 目前解析的頁碼，未指定時為 1 */
	page: number;
	/** 總頁數；頁面無分頁連結時為 0 */
	end: number;
	/** 本頁所有書目中最大的更新時間戳（秒） */
	last_update_time: ITimestampUnix;
	data: IWenku8RecentUpdateRowBook[];
	/** 本次請求實際使用的參數 */
	params: IWenku8ArticleListParams;
}

/** 單一章節 (Chapter) */
export interface IWenku8BookChapter
{
	novel_id: string;
	cid: string;
	chapter_id: string;
	chapter_name: string;
	chapter_order: number;
}

/** 單一卷 (Volume) 及其章節 */
export interface IWenku8BookVolume
{
	volume_name: string;
	volume_order: number;
	chapters: IWenku8BookChapter[];
}

/** 章節列表解析結果 */
export interface IWenku8BookChapters
{
	id: string;
	cid?: string;
	name: string;
	authors: string;
	chapters: IWenku8BookVolume[];
}

/** 章節內容解析結果 */
export interface IWenku8ChapterContent
{
	novel_id: string;
	chapter_id: string;
	/** 內文圖片的絕對或相對 src */
	imgs: string[];
	/** 已移除零寬字元並修剪空白的純文字內文 */
	text: string;
	/** 僅在請求 `rawHtml` 時提供的原始 HTML */
	html?: string;
}

/** URL pattern 的具名捕獲組 (Named Capture Groups) */
export interface IWenku8MatchGroups
{
	cid?: string;
	novel_id?: string;
	chapter_id?: string;
}
