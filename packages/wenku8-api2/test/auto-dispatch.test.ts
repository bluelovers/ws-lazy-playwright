/// <reference types="node" />
import { test, type TestContext } from 'node:test';
import { EnumWenku8PatternAction, matchWenku8Url, resolveWenku8Url } from '../lib/url-pattern';
import type {
	IWenku8BookChapters,
	IWenku8ChapterContent,
	IWenku8RecentUpdateRowBook,
} from '../lib/types/wenku8-data-types';
import { createE2EClient, sleep } from './test-helper/e2e';
import { __TEST_CACHE } from './__root';
import { join } from 'path';
import { writeFileSync } from 'fs';
import { EnumAutomationEngine } from '@lazy-playwright/shared-types';

test('resolveWenku8Url：四種輸入形式正規化為同一絕對網址', (t: TestContext) =>
{
	const expected = 'https://www.wenku8.net/book/4578.htm';

	t.assert.strictEqual(resolveWenku8Url('https://www.wenku8.net/book/4578.htm'), expected, '完整網址');
	t.assert.strictEqual(resolveWenku8Url('www.wenku8.net/book/4578.htm'), expected, '去協定網址');
	t.assert.strictEqual(resolveWenku8Url('book/4578.htm'), expected, '站內相對路徑');
	t.assert.strictEqual(resolveWenku8Url('/book/4578.htm'), expected, '根目錄路徑');
});

test('matchWenku8Url：toplist / search / tags 模式判斷', (t: TestContext) =>
{
	const toplist = matchWenku8Url('https://www.wenku8.net/modules/article/toplist.php?sort=allvisit&page=2');

	t.assert.strictEqual(toplist?.action, EnumWenku8PatternAction.articleToplist, 'toplist 應判斷為 articleToplist');

	const search = matchWenku8Url('https://www.wenku8.net/modules/article/search.php?searchtype=articlename&searchkey=%D0%A3%D4%B0&page=1');

	t.assert.strictEqual(search?.action, EnumWenku8PatternAction.search, 'search.php 應判斷為 search');

	const tags = matchWenku8Url('https://www.wenku8.net/modules/article/tags.php?t=%E6%A0%A1%E5%9B%AD');

	t.assert.strictEqual(tags?.action, EnumWenku8PatternAction.tags, 'tags.php 應判斷為 tags');
});

test('autoDispatch：依網址自動判斷並調用對應 API（實站）', async (t: TestContext) =>
{
	const client = await createE2EClient({
		// engine: EnumAutomationEngine.Camoufox,
		// launch: {
		// 	headless: false,
		// }
	});

	try
	{
		/** `/book/{id}.htm` → bookInfo（與 `articleinfo.php` 同一解析邏輯） */
		const book = await client.autoDispatch('https://www.wenku8.net/book/4578.htm');

		t.assert.strictEqual(book.action, EnumWenku8PatternAction.bookInfo, '/book/ 應判斷為 bookInfo');

		const bookData = book.data as IWenku8RecentUpdateRowBook;

		t.assert.partialDeepStrictEqual(bookData, { id: '4578' });
		t.assert.ok(bookData.name, '應解析出書名');

		/** 時間戳為變動性資料，於產生快照前標準化為佔位符 */
		t.assert.snapshot({
			...bookData,
			last_update_time: '<timestamp>',
		});

		await sleep(300);

		/** `/novel/{cid}/{nid}/index.htm` → bookChapters */
		const index = await client.autoDispatch('https://www.wenku8.net/novel/4/4578/index.htm');

		t.assert.strictEqual(index.action, EnumWenku8PatternAction.bookChapters, '章節索引應判斷為 bookChapters');

		const indexData = index.data as IWenku8BookChapters;

		t.assert.partialDeepStrictEqual(indexData, { id: '4578', cid: '4' });
		t.assert.ok(indexData.chapters.length > 0, '應解析出卷與章節');
		t.assert.ok(indexData.chapters[0]?.chapters[0]?.chapter_id, '章節應解析出 chapter_id（相對路徑 href 正規化）');
		t.assert.ok(indexData.name, '應解析出書名');

		t.assert.snapshot(indexData);

		await sleep(300);

		/** `/novel/{cid}/{nid}/{chapter}.htm` → getChapter */
		const chapter = await client.autoDispatch('https://www.wenku8.net/novel/4/4578/185221.htm');

		t.assert.strictEqual(chapter.action, EnumWenku8PatternAction.getChapter, '章節頁應判斷為 getChapter');

		const chapterData = chapter.data as IWenku8ChapterContent;

		t.assert.partialDeepStrictEqual(chapterData, {
			novel_id: '4578',
			chapter_id: '185221',
		});
		t.assert.ok(chapterData.text.length > 0, '應解析出內文');

		t.assert.snapshot({
			...chapterData,
			text: '<text>',
		});

		/*
		 * 實驗 fileSnapshot 輸出結果
		 * 從結果上來看 實際上 還是會把內容以 json 序列化
		 * 導致不是輸出為普通具有分行的 txt
		 */
		t.assert.fileSnapshot(chapterData.text, join(__TEST_CACHE, 'auto-dispatch.test.ts.chapter.snap.txt'));
		writeFileSync(join(__TEST_CACHE, 'auto-dispatch.test.ts.chapter.fs.txt'), chapterData.text);
	}
	finally
	{
		await client.close();
	}
});
