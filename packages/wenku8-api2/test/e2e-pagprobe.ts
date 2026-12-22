import { __TEST_TEMP_STORAGE } from 'lazy-playwright-impl/test/__root';
import { createWenku8Client } from '../lib';
import { WENKU8_STORAGE_ID } from '../lib/client';

/**
 * 定位 `search page=2` 回傳 0 列的根因
 *
 * A：page2 作為首次請求；B：page1 後點擊站內分頁連結；C：熱身後再次以自家 URL 取 page2。
 */
async function main()
{
	const client = await createWenku8Client({
		storage: {
			fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE },
			restore: { id: WENKU8_STORAGE_ID },
		},
	});

	const gridCount = () => client.page.locator('#centerm #content .grid > tbody > tr > td > div')
		.count()
	;

	const bodyHead = async () =>
	{
		const text = (await client.page.locator('body').textContent()) ?? '';

		return text.replace(/\s+/g, ' ').slice(0, 200);
	};

	try
	{
		const a = await client.search({ searchkey: '的', page: 2 });
		console.log('A direct page2: rows=', a.data.length, 'grid=', await gridCount(), 'url=', client.page.url());

		const b = await client.search({ searchkey: '的' });
		console.log('B page1: rows=', b.data.length, 'end=', b.end);

		const link = client.page.locator('#pagelink a[href$="page=2"]')
			.first()
		;
		console.log('B site link href:', await link.getAttribute('href'));

		await link.click();
		await client.page.waitForLoadState('domcontentloaded');
		console.log('B after click: grid=', await gridCount(), 'url=', client.page.url());
		console.log('B body:', await bodyHead());

		const c = await client.search({ searchkey: '的', page: 2 });
		console.log('C page2 retry: rows=', c.data.length, 'grid=', await gridCount(), 'url=', client.page.url());
		console.log('C body:', await bodyHead());
	}
	catch (error)
	{
		console.log('error:', error instanceof Error
			? `${error.message}\n${error.stack}`
			: String(error));
	}
	finally
	{
		await client.close();
	}
}

void main();
