import { __TEST_TEMP_STORAGE } from 'lazy-playwright-impl/test/__root';
import { createWenku8Client } from '../lib';
import { WENKU8_STORAGE_ID } from '../lib/client';

/**
 * 探測 Cloudflare 挑戰頁能否於真實 Chrome 中自行通過
 *
 * `bookInfo` 落地後每 2 秒輪詢 title / URL，最多 60 秒；
 * 通過後重新執行 `bookInfo` 驗證解析，並持久化含 cf_clearance 的 Session。
 */
async function main()
{
	const client = await createWenku8Client({
		storage: {
			fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE },
			restore: { id: WENKU8_STORAGE_ID },
		},
	});

	try
	{
		const first = await client.bookInfo('4578');
		console.log('immediate:', JSON.stringify(first));

		const page = client.page;
		let passed = false;

		for (let attempt = 0; attempt < 30; attempt++)
		{
			const title = await page.title();
			const onChallenge = title.includes('Just a moment') || page.url().includes('__cf_chl');

			console.log(`t+${attempt * 2}s title=${title} challenge=${onChallenge}`);

			if (!onChallenge)
			{
				passed = true;
				break;
			}

			await new Promise(resolve => setTimeout(resolve, 2000));
		}

		console.log('challengePassed:', passed);

		if (passed)
		{
			await client.saveSession();

			const second = await client.bookInfo('4578');
			console.log('afterPass:', JSON.stringify(second));
		}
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
