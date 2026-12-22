import { __TEST_TEMP_STORAGE } from 'lazy-playwright-impl/test/__root';
import { createWenku8Client } from '../lib';
import { WENKU8_STORAGE_ID } from '../lib/client';

/**
 * 診斷 bookInfo / bookChapters 解析為空的原因
 *
 * 依序探測落地 URL / title / 關鍵 selector 存在性 / body 片段；
 * 站台關閉訪客瀏覽，未登入時等待手動登入。
 */
async function main()
{
	const client = await createWenku8Client({
		storage: {
			fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE },
			restore: { id: WENKU8_STORAGE_ID },
		},
	});

	const probe = async (label: string) =>
	{
		const page = client.page;
		const text = (await page.locator('body')
			.textContent()
			.catch(() => '')) ?? '';

		console.log('---', label);
		console.log('url:', page.url());
		console.log('title:', await page.title());
		console.log('marks:', JSON.stringify({
			content: await page.locator('#content').count(),
			title: await page.locator('#title').count(),
			info: await page.locator('#info').count(),
			css: await page.locator('.css').count(),
			grid: await page.locator('#centerm #content .grid').count(),
			logout: await page.locator('a[href*="logout.php"]').count(),
		}));
		console.log('body:', text.replace(/\s+/g, ' ').slice(0, 400));
	};

	try
	{
		if (!await client.isLogin())
		{
			console.log('未偵測到登入態：請於瀏覽器手動登入（逾時 5 分鐘）...');

			if (!await client.waitForLogin({ timeout: 300000 }))
			{
				throw new Error('等待手動登入逾時');
			}

			await client.saveSession();
		}

		const info = await client.bookInfo('4578');
		console.log('bookInfo result:', JSON.stringify(info));
		await probe('bookInfo page');

		const chapters = await client.bookChapters('4578');
		console.log('bookChapters result:', JSON.stringify(chapters));
		await probe('bookChapters page');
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
