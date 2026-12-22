import { createBrowserAutomation } from 'lazy-playwright-impl/lib';
import type { ICreateBrowserAutomationOptions } from 'lazy-playwright-impl/lib/types/types';
import { Wenku8Client } from './client';
import { WENKU8_STORAGE_ID } from './types/const';
import type { IWenku8ClientOptions } from './types/opts';

/** 工廠選項：自動化啟動選項 + 資源載入控制 (Resource Blocking)；`storageId` 由 `storage.restore.id` 同源導出 */
export type ICreateWenku8ClientOptions = ICreateBrowserAutomationOptions & Pick<
	IWenku8ClientOptions,
	'blockNonImageResources' | 'blockImages'
>;

/**
 * 建立並初始化 Wenku8 客戶端
 *
 * @param options - `createBrowserAutomation` 的瀏覽器啟動選項與資源載入控制開關；省略時使用預設引擎。
 *   **必須提供 `storage.fileStorageOptions`（或 `storage.persist`）**——檔案後端無穩定的預設根目錄，
 *   由呼叫端指定絕對路徑以避免儲存位置隨工作目錄漂移。
 * @returns 已套用 Wenku8 Cookie 的 {@link Wenku8Client}
 */
export async function createWenku8Client(options?: ICreateWenku8ClientOptions): Promise<Wenku8Client>
{
	const { blockNonImageResources, blockImages, ...automationOptions } = options ?? {};

	const storage = _normalizeWenku8StorageOptions(automationOptions.storage);
	const automation = await createBrowserAutomation({
		...automationOptions,
		storage,
	});

	/** Session 儲存 id 與還原端同源：取自正規化後的 `storage.restore.id` */
	const restore = storage?.restore;
	const storageId = typeof restore === 'object' && restore !== null
		? restore.id
		: undefined;

	return new Wenku8Client(automation, { storageId, blockNonImageResources, blockImages })
		.init();
}

/**
 * 正規化儲存設定 (Normalize Storage Options)
 *
 * Session 一律以 {@link WENKU8_STORAGE_ID} 隔離 wenku8 的 CF 汙染風險：
 * `restore: true` 或未指定 id 時補為該 id，確保存與還原同源。
 */
function _normalizeWenku8StorageOptions(storage: ICreateBrowserAutomationOptions['storage']): ICreateBrowserAutomationOptions['storage']
{
	if (!storage?.restore)
	{
		return storage;
	}

	const { restore } = storage;

	if (restore === true || (typeof restore === 'object' && restore.id == null))
	{
		return {
			...storage,
			restore: {
				...(typeof restore === 'object' ? restore : {}),
				id: WENKU8_STORAGE_ID,
			},
		};
	}

	return storage;
}
