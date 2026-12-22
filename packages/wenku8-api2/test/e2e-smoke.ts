import { __TEST_TEMP_STORAGE } from 'lazy-playwright-impl/test/__root';
import { createWenku8Client } from '../lib';
import { WENKU8_STORAGE_ID } from '../lib/client';

/**
 * 手動端到端煙霧測試 (Manual E2E Smoke)
 *
 * 執行：`pnpm exec tsx test/e2e-smoke.ts`
 *
 * 站台已關閉訪客瀏覽：以有頭 (Headed) 瀏覽器啟動，未登入時等待使用者
 * 手動登入後自動繼續。覆蓋 isLogin / waitForLogin / articleToplist /
 * articleListAll / search（含 page>1）/ tags / bookInfo / bookChapters / getChapter；
 * `loginByForm` 需真實憑證，未包含於本腳本。
 */
async function main()
{
	const results: Record<string, unknown> = {};

	const client = await createWenku8Client({
		storage: {
			fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE },
			restore: { id: WENKU8_STORAGE_ID },
		},
	});

	if (!await client.isLogin())
	{
		console.log('未偵測到登入態：請於開啟的瀏覽器中手動登入 wenku8，完成後將自動繼續（逾時 5 分鐘）...');

		if (!await client.waitForLogin({ timeout: 300000 }))
		{
			throw new Error('等待手動登入逾時');
		}

		await client.saveSession();
	}

	try
	{
		const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

		const top = await client.articleToplist(1, 'lastupdate');
		results.articleToplist = {
			page: top.page,
			end: top.end,
			sort: top.sort,
			rows: top.data.length,
			first: top.data[0]?.name,
		};

		await sleep(300);

		const all = await client.articleListAll(1, 2, { delay: 500 });
		results.articleListAll = {
			from: all.from,
			to: all.to,
			end: all.end,
			rows: all.data.length,
			uniqueIds: new Set(all.data.map(row => row.id)).size,
		};

		await sleep(300);

		const search1 = await client.search({ searchkey: '校园' });
		results.search_page1 = {
			page: search1.page,
			end: search1.end,
			rows: search1.data.length,
			searchkey: search1.searchkey,
			first: search1.data[0]?.name,
		};

		if (search1.end > 1)
		{
			await sleep(300);

			const search2 = await client.search({ searchkey: '校园', page: 2 });
			results.search_page2 = {
				page: search2.page,
				rows: search2.data.length,
				first: search2.data[0]?.name,
			};
		}

		await sleep(300);

		const groups = await client.tags();
		results.tags = {
			groupCount: groups.length,
			groups: groups.map(group => ({
				name: group.name,
				count: group.tags.length,
			})),
			sample: groups[0]?.tags.slice(0, 3),
		};

		await sleep(300);

		const nid = top.data.find(row => row.id)?.id;

		if (nid)
		{
			const info = await client.bookInfo(nid);
			results.bookInfo = {
				id: info.id,
				cid: info.cid,
				name: info.name,
				authors: info.authors,
				status: info.status,
				hasCover: !!info.cover,
				tags: info.tags,
				last_update_time: info.last_update_time,
			};

			await sleep(300);

			const chapters = await client.bookChapters(nid, info.cid);
			const chapterCount = chapters.chapters.reduce((acc, volume) => acc + volume.chapters.length, 0);
			const firstChapter = chapters.chapters[0]?.chapters[0];

			results.bookChapters = {
				name: chapters.name,
				authors: chapters.authors,
				volumeCount: chapters.chapters.length,
				chapterCount,
				firstChapter,
			};

			if (firstChapter)
			{
				await sleep(300);

				const content = await client.getChapter(nid, firstChapter.chapter_id);
				results.getChapter = {
					novel_id: content.novel_id,
					chapter_id: content.chapter_id,
					textLength: content.text.length,
					imgCount: content.imgs.length,
					textHead: content.text.slice(0, 60),
				};
			}
		}

		await sleep(300);

		const loggedIn = await client.isLogin();
		results.isLogin = {
			loggedIn,
			url: client.page.url(),
		};
	}
	catch (error)
	{
		results.__error = error instanceof Error
			? `${error.message}\n${error.stack}`
			: String(error);
	}
	finally
	{
		console.log(JSON.stringify(results, null, 2));

		await client.close();
	}
}

void main();
