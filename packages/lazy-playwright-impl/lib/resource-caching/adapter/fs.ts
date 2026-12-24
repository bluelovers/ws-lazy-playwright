import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IResourceCacheAdapter, IResourceCacheEntry, IResourceCacheKey } from './types';

/** fs 適配器選項 (Fs Adapter Options) */
export interface IFsResourceCacheAdapterOptions
{
	/**
	 * 緩存根目錄 (Cache Root)
	 *
	 * 各基礎網域 (Base Domain) 於根目錄下分設資料夾儲存。
	 */
	rootDir: string;
}

/** fs 條目中繼資料 (Fs Cache Meta)：鍵與不含本體的條目欄位，以 `<hash>.meta.json` 儲存 */
type IFsCacheMeta = IResourceCacheKey & Omit<IResourceCacheEntry, 'body'>;

/** 條目檔案路徑 (Entry Paths)：一次解析出網域資料夾與兩個成對檔案的位置 */
interface IFsCacheEntryPaths
{
	/** 基礎網域資料夾 */
	domainDir: string;
	/** 中繼資料檔路徑 */
	metaPath: string;
	/** 本體檔路徑 */
	bodyPath: string;
}

/**
 * 解析條目檔案路徑 (Resolve Entry Paths)
 *
 * 以基礎網域作為資料夾分類，以鍵雜湊 (Hash) 作為檔名區隔同網域的不同資源。
 */
function _resolveCacheEntryPaths(rootDir: string, key: IResourceCacheKey): IFsCacheEntryPaths
{
	/** 網域字元皆為檔案系統安全字元；IPv6 等含冒號的位址以底線取代避免非法路徑 */
	const domainDir = join(rootDir, new URL(key.url).hostname.replace(/[^\w.-]/g, '_'));

	const hash = createHash('sha256').update(`${key.method} ${key.url}`).digest('hex');

	return {
		domainDir,
		metaPath: join(domainDir, `${hash}.meta.json`),
		bodyPath: join(domainDir, `${hash}.body`),
	};
}

/** 以暫存檔寫入後再改名，避免讀取端取到寫入中的半成品 */
async function _writeCacheFileAtomic(path: string, data: string | Buffer): Promise<void>
{
	const tmpPath = `${path}.${randomUUID()}.tmp`;

	await writeFile(tmpPath, data);
	await rename(tmpPath, path);
}

/**
 * 建立以 fs 為基礎的緩存適配器 (Fs Cache Adapter)
 *
 * 檔案布局：`<rootDir>/<domain>/<hash>.meta.json` 儲存中繼資料、`<hash>.body` 儲存本體；
 * 先寫本體再寫中繼資料，中繼資料存在即代表條目完整。
 */
export function createResourceCacheFsAdapter(options: IFsResourceCacheAdapterOptions): IResourceCacheAdapter
{
	const { rootDir } = options;

	const adapter: IResourceCacheAdapter = {
		async cacheGet(key)
		{
			const { metaPath, bodyPath } = _resolveCacheEntryPaths(rootDir, key);

			try
			{
				const meta = JSON.parse(await readFile(metaPath, 'utf8')) as IFsCacheMeta;
				const body = await readFile(bodyPath);

				return {
					status: meta.status,
					headers: meta.headers,
					body,
					storedAt: meta.storedAt,
				};
			}
			catch
			{
				/** 中繼資料不存在即未命中；檔案損毀視為未命中，交由網路重新取得 */
				return undefined;
			}
		},
		async cacheSet(key, entry)
		{
			const { domainDir, metaPath, bodyPath } = _resolveCacheEntryPaths(rootDir, key);

			const { body, ...entryFields } = entry;
			const meta: IFsCacheMeta = { url: key.url, method: key.method, ...entryFields };

			await mkdir(domainDir, { recursive: true });

			await _writeCacheFileAtomic(bodyPath, body);
			await _writeCacheFileAtomic(metaPath, JSON.stringify(meta));
		},
	};

	return adapter;
}
