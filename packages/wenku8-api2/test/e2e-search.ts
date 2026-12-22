import { createE2EClient, ensureLogin, formatError, sleep } from './test-helper/e2e';

/**
 * 驗證 `search` 的 `page > 1` 分支
 *
 * 以多個常見字尋找多頁結果，取第二頁並比對與首頁無 id 重疊（分頁正確性）。
 */
async function main()
{
	const client = await createE2EClient();

	await ensureLogin(client);

	try
	{
		for (const searchkey of ['的', '战', '萝', '记'])
		{
			const first = await client.search({ searchkey });

			console.log(`search '${searchkey}': end=${first.end} rows=${first.data.length}`);

			if (first.end > 1)
			{
				/** 站台對短時間重複搜尋有頻率節流（連續第二次查詢回空），留間隔後再取第二頁 */
				await sleep(5000);

				const second = await client.search({ searchkey, page: 2 });

				console.log('page2:', JSON.stringify({
					page: second.page,
					rows: second.data.length,
					first: second.data[0]?.name,
					overlapWithPage1: second.data.filter(row => first.data.some(item => item.id === row.id)).length,
				}));

				return;
			}
		}

		console.log('no multi-page result among candidates');
	}
	catch (error)
	{
		console.log('error:', formatError(error));
	}
	finally
	{
		// await client.close();
	}
}

void main();
