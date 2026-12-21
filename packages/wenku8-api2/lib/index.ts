import { createBrowserAutomation } from 'lazy-playwright-impl/lib';
import type { ICreateBrowserAutomationOptions } from 'lazy-playwright-impl/lib/types/types';
import { Wenku8Client } from './client';

/**
 * 建立並初始化 Wenku8 客戶端
 *
 * @param options - `createBrowserAutomation` 的瀏覽器啟動選項；省略時使用預設引擎
 * @returns 已套用 Wenku8 Cookie 的 {@link Wenku8Client}
 */
export async function createWenku8Client(options?: ICreateBrowserAutomationOptions): Promise<Wenku8Client>
{
	const automation = await createBrowserAutomation(options);

	return new Wenku8Client(automation)
		.init();
}
