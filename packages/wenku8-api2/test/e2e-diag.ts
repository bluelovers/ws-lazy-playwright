import { createE2EClient, ensureLogin, formatError, probePage } from './test-helper/e2e';

/**
 * 診斷 bookInfo / bookChapters 解析為空的原因
 *
 * 依序探測落地 URL / title / 關鍵 selector 存在性 / body 片段；
 * 站台關閉訪客瀏覽，未登入時等待手動登入。
 */
async function main()
{
	const client = await createE2EClient();

	await ensureLogin(client);

	const probe = async (label: string) =>
	{
		console.log('---', label);
		console.log(await probePage(client.page, 400));
	};

	try
	{
		const info = await client.bookInfo('4578');
		console.log('bookInfo result:', JSON.stringify(info));
		await probe('bookInfo page');

		const chapters = await client.bookChapters('4578');
		console.log('bookChapters result:', JSON.stringify(chapters));
		await probe('bookChapters page');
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
