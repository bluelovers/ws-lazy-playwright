import { createE2EClient, ensureLogin, formatError, probePage } from './test-helper/e2e';

/**
 * 定位 `search page=2` 回傳 0 列的根因
 *
 * A：page2 作為首次請求；B：page1 後點擊站內分頁連結；C：熱身後再次以自家 URL 取 page2。
 */
async function main()
{
	const client = await createE2EClient();

	await ensureLogin(client);

	try
	{
		const a = await client.search({ searchkey: '的', page: 2 });
		console.log('A direct page2: rows=', a.data.length, await probePage(client.page, 200));

		const b = await client.search({ searchkey: '的' });
		console.log('B page1: rows=', b.data.length, 'end=', b.end);

		const link = client.page.locator('#pagelink a[href$="page=2"]')
			.first()
		;
		console.log('B site link href:', await link.getAttribute('href'));

		await link.click();
		await client.page.waitForLoadState('domcontentloaded');
		console.log('B after click:', await probePage(client.page, 200));

		const c = await client.search({ searchkey: '的', page: 2 });
		console.log('C page2 retry: rows=', c.data.length, await probePage(client.page, 200));
	}
	catch (error)
	{
		console.log('error:', formatError(error));
	}
	finally
	{
		await client.close();
	}
}

void main();
