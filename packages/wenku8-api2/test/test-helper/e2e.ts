import type { Page } from 'playwright';
import { __TEST_TEMP_STORAGE } from 'lazy-playwright-impl/test/__root';
import { createWenku8Client, ICreateWenku8ClientOptions } from '../../lib';
import { type Wenku8Client } from '../../lib/client';
import { WENKU8_STORAGE_ID } from '../../lib/types/const';
import { IWenku8ClientOptions } from '../../lib/types/opts';

/**
 * 以既有用法建立 e2e 用戶端
 *
 * 共用儲存根目錄（`__TEST_TEMP_STORAGE`）與 wenku8 專屬 Session id
 * （`WENKU8_STORAGE_ID`，隔離 CF 汙染風險），context 建立時自動還原登入狀態。
 */
export async function createE2EClient(options?: ICreateWenku8ClientOptions): Promise<Wenku8Client>
{
	return createWenku8Client({
		...options,
		storage: {
			fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE },
			restore: { id: WENKU8_STORAGE_ID },
			...options?.storage,
		},
	});
}

/**
 * 確保已登入 (Ensure Login)
 *
 * 站台關閉訪客瀏覽；未登入時等待使用者於有頭瀏覽器手動登入（逾時 5 分鐘），
 * 偵測完成後持久化 Session 供後續執行還原。
 */
export async function ensureLogin(client: Wenku8Client): Promise<void>
{
	if (await client.isLogin())
	{
		return;
	}

	console.log('未偵測到登入態：請於開啟的瀏覽器中手動登入 wenku8，完成後將自動繼續（逾時 5 分鐘）...');

	if (!await client.waitForLogin({ timeout: 300000 }))
	{
		throw new Error('等待手動登入逾時');
	}

	await client.saveSession();
}

/** 將錯誤格式化為可讀字串（含堆疊） */
export function formatError(error: unknown): string
{
	return error instanceof Error
		? `${error.message}\n${error.stack}`
		: String(error);
}

/** 延遲指定毫秒 (Delay in Milliseconds) */
export function sleep(ms: number): Promise<void>
{
	return new Promise(resolve => setTimeout(resolve, ms));
}

/** 頁面探測結果 (Page Probe) */
export interface IPageProbe
{
	url: string;
	title: string;
	/** 關鍵 selector 存在性計數 */
	marks: Record<string, number>;
	/** body 文字（空白正規化後截斷） */
	body: string;
}

/** 探測頁面 URL / title / 關鍵 selector 存在性 / body 片段，供除錯輸出 */
export async function probePage(page: Page, bodyLength = 300): Promise<IPageProbe>
{
	const text = (await page.locator('body')
		.textContent()
		.catch(() => '')) ?? '';

	return {
		url: page.url(),
		title: await page.title(),
		marks: {
			content: await page.locator('#content').count(),
			title: await page.locator('#title').count(),
			info: await page.locator('#info').count(),
			css: await page.locator('.css').count(),
			grid: await page.locator('#centerm #content .grid').count(),
			logout: await page.locator('a[href*="logout.php"]').count(),
		},
		body: text.replace(/\s+/g, ' ').slice(0, bodyLength),
	};
}
