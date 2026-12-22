import { createBrowserAutomation } from 'lazy-playwright-impl/lib';
import type { ICreateBrowserAutomationOptions } from 'lazy-playwright-impl/lib/types/types';
import { Wenku8Client } from './client';

/**
 * 建立並初始化 Wenku8 客戶端
 *
 * @param options - `createBrowserAutomation` 的瀏覽器啟動選項；省略時使用預設引擎。
 *   **必須提供 `storage.fileStorageOptions`（或 `storage.persist`）**——檔案後端無穩定的預設根目錄，
 *   由呼叫端指定絕對路徑以避免儲存位置隨工作目錄漂移。
 * @returns 已套用 Wenku8 Cookie 的 {@link Wenku8Client}
 */
export async function createWenku8Client(options?: ICreateBrowserAutomationOptions): Promise<Wenku8Client>
{
	const automation = await createBrowserAutomation(options);

	return new Wenku8Client(automation)
		.init();
}
