/// <reference types="node" />
import { before, test, type TestContext } from 'node:test';
import { readdir, rm } from 'node:fs/promises';
import path from 'upath2';
import type { BrowserContext, Page } from 'playwright';
import { EnumAutomationEngine, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import { createBrowserAutomation } from '#/lib/index';
import { DEFAULT_FAKE_API_BASE } from '#/lib/bridge/const';
import { buildBridgeUrl } from '#/lib/bridge/protocol';
import { createBridgeBlockingProtectHook, createBridgeCachingProtectHook } from '#/lib/bridge/protect';
import { ResourceCaching } from '#/lib/resource-caching/index';
import { ResourceBlocking } from '#/lib/resource-blocking/index';
import { EnumResourceBlockingDecision, type IResourceBlockingHook } from '#/lib/resource-blocking/types';
import { createResourceCacheFsAdapter } from '#/lib/resource-caching/adapter/fs';
import type { IResourceCacheAdapter } from '#/lib/resource-caching/adapter/types';
import {
	EnumResourceCachingDecision,
	type IResourceCachingHook,
	type IResourceCachingOptions,
} from '#/lib/resource-caching/types';
import { __TEST_TEMP, __TEST_TEMP_STORAGE } from './__root';

/** 基準站台 (Baseline Targets)：以真實網域驗證寫入、命中與基礎網域分類 */
const GOOGLE_URL = 'https://www.google.com/';
const GITHUB_URL = 'https://github.com/';

/** 彈性放行探測網址 (Bypass Probe URL)：冷鍵，驗證放行路徑仍向網路請求並寫入 */
const BYPASS_PROBE_URL = 'https://github.com/?resource-caching-test=bypass';

/** 彈性不緩存探測網址 (No-Store Probe URL)：冷鍵，驗證指定條件不寫入 */
const NO_STORE_PROBE_URL = 'https://www.google.com/?resource-caching-test=no-store';

/** 應寫入探測網址 (Should-Store Probe URL)：冷鍵，驗證 `store: false` 僅作用於指定網址 */
const SHOULD_STORE_PROBE_URL = 'https://github.com/?resource-caching-test=should-store';

/** 每種資源類型放行的代表性數量：隨意取最先載入的幾個，其餘封鎖以壓低網路量 */
const ALLOW_PER_TYPE = 2;

/** 真實站台載入選項：延長逾時以容忍網路波動 */
const PAGE_LOAD_OPTIONS = { waitUntil: 'load', timeout: 60_000 } as const;

/** 緩存根目錄：位於測試臨時目錄內，每次執行前重置以確保冷鍵起點 */
const CACHE_ROOT = path.join(__TEST_TEMP, 'resource-caching');

/** 適配器呼叫追蹤 (Cache Track)：以 URL 為鍵記錄快取讀取與寫入次數，供斷言命中／放行／不寫入行為 */
interface ICacheTrack
{
	/** `cacheGet` 被呼叫次數 */
	gets: Map<string, number>;
	/** `cacheGet` 命中次數 */
	hits: Map<string, number>;
	/** `cacheGet` 未命中次數 */
	misses: Map<string, number>;
	/** `cacheSet` 被呼叫次數 */
	sets: Map<string, number>;
}

/** 追蹤適配器 (Tracked Adapter)：適配器本體與其呼叫追蹤 */
interface ITrackedCacheAdapter
{
	/** 附追蹤的緩存適配器 */
	adapter: IResourceCacheAdapter;
	/** 呼叫追蹤 */
	cacheTrack: ICacheTrack;
}

/** 場景上下文 (Scenario Context)：受測實例與其分頁、追蹤 */
interface IResourceCachingScenario
{
	/** 測試分頁 */
	page: Page;
	/** 受測資源緩存實例 */
	caching: ResourceCaching;
	/** 適配器呼叫追蹤 */
	cacheTrack: ICacheTrack;
}

/** 快取追蹤計數加一 (Bump Cache Track Count) */
function _bumpCacheTrackCount(counts: Map<string, number>, url: string): void
{
	counts.set(url, (counts.get(url) ?? 0) + 1);
}

/** 重置追蹤計數，使後續斷言只涵蓋下一段載入 (Reset Cache Track) */
function _resetCacheTrack(cacheTrack: ICacheTrack): void
{
	cacheTrack.gets.clear();
	cacheTrack.hits.clear();
	cacheTrack.misses.clear();
	cacheTrack.sets.clear();
}

/** 加總追蹤計數 (Sum Cache Track Count)；提供 `predicate` 時僅加總指定 URL */
function _sumCacheTrackCount(counts: Map<string, number>, predicate?: (url: string) => boolean): number
{
	let total = 0;

	for (const [url, count] of counts)
	{
		if (!predicate || predicate(url))
		{
			total += count;
		}
	}

	return total;
}

/**
 * 建立代表性放行鈎子 (Representative Allow Hook)
 *
 * 頁面導航與已放行網址永遠放行（reload 會載入同一批資源），
 * 其餘每種類型取最先載入的幾個代表性請求放行，超出者一律封鎖。
 */
function _createRepresentativeAllowHook(): IResourceBlockingHook
{
	const allowedUrls = new Set<string>();
	const allowedTypeCounts = new Map<EnumPlaywrightResourceType, number>();

	return (info) =>
	{
		/** 頁面導航永遠放行，否則無法載入任何頁面；已放行網址維持放行使 reload 載入同一批資源 */
		if (info.resourceType === EnumPlaywrightResourceType.Document || allowedUrls.has(info.url))
		{
			return { decision: EnumResourceBlockingDecision.allow };
		}

		const count = allowedTypeCounts.get(info.resourceType) ?? 0;

		if (count < ALLOW_PER_TYPE)
		{
			allowedTypeCounts.set(info.resourceType, count + 1);
			allowedUrls.add(info.url);

			return { decision: EnumResourceBlockingDecision.allow };
		}

		return { decision: EnumResourceBlockingDecision.block };
	};
}

/**
 * 建立附追蹤的緩存適配器 (Tracked Cache Adapter)
 *
 * 以真實 fs 適配器為底層，僅疊加呼叫計數，不改寫快取行為。
 */
function _createCacheTrackAdapter(rootDir: string): ITrackedCacheAdapter
{
	const innerAdapter = createResourceCacheFsAdapter({ rootDir });
	const cacheTrack: ICacheTrack = {
		gets: new Map(),
		hits: new Map(),
		misses: new Map(),
		sets: new Map(),
	};

	const adapter: IResourceCacheAdapter = {
		async cacheGet(key)
		{
			_bumpCacheTrackCount(cacheTrack.gets, key.url);

			const entry = await innerAdapter.cacheGet(key);

			_bumpCacheTrackCount(entry ? cacheTrack.hits : cacheTrack.misses, key.url);

			return entry;
		},
		async cacheSet(key, entry)
		{
			_bumpCacheTrackCount(cacheTrack.sets, key.url);

			await innerAdapter.cacheSet(key, entry);
		},
	};

	const tracked: ITrackedCacheAdapter = { adapter, cacheTrack };

	return tracked;
}

/** 建立測試用自動化實例：headless、阻擋 Service Worker、儲存指向測試臨時目錄 */
function _createTestAutomation()
{
	return createBrowserAutomation({
		engine: EnumAutomationEngine.Playwright,
		launch: { headless: true },
		/** 阻擋 Service Worker：確保所有請求皆經由路由攔截 */
		context: { serviceWorkers: 'block' },
		storage: { fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE } },
	});
}

/**
 * 以全新瀏覽器執行資源緩存場景 (Run Resource Caching Scenario)
 *
 * 每次皆建立獨立瀏覽器與追蹤，場景結束後必定關閉。
 */
async function _withCachingPage(
	options: Omit<IResourceCachingOptions, 'adapter'>,
	fn: (scenario: IResourceCachingScenario) => Promise<void>,
): Promise<void>
{
	const { adapter, cacheTrack } = _createCacheTrackAdapter(CACHE_ROOT);
	const caching = new ResourceCaching({ ...options, adapter });
	/** 封鎖外層閘門：每種資源僅放行少數代表性請求，其餘中止以壓低網路量 */
	const blocking = new ResourceBlocking({ hook: _createRepresentativeAllowHook() });

	const automation = await _createTestAutomation();

	/** 主 context；於 try 內建立，收尾時先解除路由再關閉瀏覽器 */
	let context: BrowserContext | undefined;

	try
	{
		/** `newPage` 依賴已存在的主 context；`newContext` 內含自動啟動瀏覽器 */
		context = await automation.newContext();

		/** 先接線快取、後接線封鎖：後註冊者先執行，封鎖作為外層閘門，放行者再交由快取處理 */
		await caching.install(context);
		await blocking.install(context);

		const page = await automation.newPage();

		await fn({ page, caching, cacheTrack });
	}
	finally
	{
		/** 忽略仍在執行中的路由回呼錯誤：關閉瀏覽器會使在途請求的 fetch 失效 */
		if (context)
		{
			await context.unrouteAll({ behavior: 'ignoreErrors' });
		}

		await automation.close();
	}
}

before(async () =>
{
	/** 重置緩存根目錄：確保每次執行皆由冷鍵起步，避免殘留條目使首次載入的判斷失真 */
	await rm(CACHE_ROOT, { recursive: true, force: true });
});

test('基準：google 與 github 載入後寫入緩存，並以基礎網域分資料夾', async (t: TestContext) =>
{
	await _withCachingPage({}, async ({ page, cacheTrack }) =>
	{
		await page.goto(GOOGLE_URL, PAGE_LOAD_OPTIONS);
		const googleHost = new URL(page.url()).hostname;

		await page.goto(GITHUB_URL, PAGE_LOAD_OPTIONS);
		const githubHost = new URL(page.url()).hostname;

		const domains = await readdir(CACHE_ROOT);

		t.assert.ok(domains.includes(googleHost), `應建立基礎網域資料夾 ${googleHost}`);
		t.assert.ok(domains.includes(githubHost), `應建立基礎網域資料夾 ${githubHost}`);

		/** 條目以成對的中繼資料與本體檔案保存 */
		const googleEntries = await readdir(path.join(CACHE_ROOT, googleHost));
		const githubEntries = await readdir(path.join(CACHE_ROOT, githubHost));

		t.assert.ok(googleEntries.some(name => name.endsWith('.meta.json')), `${googleHost} 應含中繼資料檔`);
		t.assert.ok(googleEntries.some(name => name.endsWith('.body')), `${googleHost} 應含本體檔`);
		t.assert.ok(githubEntries.some(name => name.endsWith('.meta.json')), `${githubHost} 應含中繼資料檔`);
		t.assert.ok(githubEntries.some(name => name.endsWith('.body')), `${githubHost} 應含本體檔`);

		/** 兩站台的文件回應皆應完成寫入 */
		t.assert.ok(
			_sumCacheTrackCount(cacheTrack.sets, url => new URL(url).hostname === googleHost) >= 1,
			'google 應至少寫入一筆條目',
		);
		t.assert.ok(
			_sumCacheTrackCount(cacheTrack.sets, url => new URL(url).hostname === githubHost) >= 1,
			'github 應至少寫入一筆條目',
		);

		/** 封鎖生效時僅放行代表性資源，寫入量應遠低於未封鎖的全量載入（兩站首頁約 100+ 筆） */
		t.assert.ok(
			_sumCacheTrackCount(cacheTrack.sets) <= 60,
			'封鎖應將寫入量壓在代表性資源範圍',
		);

		console.log('[基準]', { googleHost, githubHost, domains, sets: _sumCacheTrackCount(cacheTrack.sets) });
	});
});

test('命中：第二次載入由緩存條目回應，不再向網路請求', async (t: TestContext) =>
{
	await _withCachingPage({}, async ({ page, cacheTrack }) =>
	{
		await page.goto(GOOGLE_URL, PAGE_LOAD_OPTIONS);
		const googleTarget = page.url();

		_resetCacheTrack(cacheTrack);
		await page.reload(PAGE_LOAD_OPTIONS);

		t.assert.ok((cacheTrack.hits.get(googleTarget) ?? 0) >= 1, 'google 文件應由緩存命中');
		t.assert.strictEqual(cacheTrack.sets.get(googleTarget) ?? 0, 0, '命中時不應再向網路寫入');
		t.assert.ok((await page.title()).length > 0, 'google 頁面應正常載入');

		await page.goto(GITHUB_URL, PAGE_LOAD_OPTIONS);
		const githubTarget = page.url();

		_resetCacheTrack(cacheTrack);
		await page.reload(PAGE_LOAD_OPTIONS);

		t.assert.ok((cacheTrack.hits.get(githubTarget) ?? 0) >= 1, 'github 文件應由緩存命中');
		t.assert.strictEqual(cacheTrack.sets.get(githubTarget) ?? 0, 0, '命中時不應再向網路寫入');
		t.assert.ok((await page.title()).length > 0, 'github 頁面應正常載入');

		console.log('[命中]', { googleTarget, githubTarget });
	});
});

test('放行：有緩存仍向網路請求，並可經執行期註冊／取消註冊切換', async (t: TestContext) =>
{
	await _withCachingPage({}, async ({ page, caching, cacheTrack }) =>
	{
		await page.goto(GITHUB_URL, PAGE_LOAD_OPTIONS);
		const githubTarget = page.url();

		_resetCacheTrack(cacheTrack);

		/** 放行目標：既有條目網址與冷探測網址皆跳過緩存讀取 */
		const bypassHook: IResourceCachingHook = (info) =>
		{
			if (info.url === githubTarget || info.url === BYPASS_PROBE_URL)
			{
				return { decision: EnumResourceCachingDecision.bypass };
			}

			return undefined;
		};

		const unregisterBypass = caching.register(bypassHook);

		/** 既有條目：放行時不讀取緩存，改由網路取得 */
		await page.reload(PAGE_LOAD_OPTIONS);
		t.assert.strictEqual(cacheTrack.gets.get(githubTarget) ?? 0, 0, '放行時不應讀取既有緩存');

		/** 冷探測網址：放行同樣跳過讀取，取得後仍依預設寫入 */
		await page.goto(BYPASS_PROBE_URL, PAGE_LOAD_OPTIONS);
		t.assert.strictEqual(cacheTrack.gets.get(BYPASS_PROBE_URL) ?? 0, 0, '放行時未命中亦不應讀取');
		t.assert.strictEqual(cacheTrack.sets.get(BYPASS_PROBE_URL) ?? 0, 1, '放行應向網路取得並寫入');

		unregisterBypass();
		t.assert.strictEqual(caching.unregister(bypassHook), false, '經由函式取消後應回傳 false');

		/** 取消註冊後回到快取讀取：探測網址應命中 */
		await page.reload(PAGE_LOAD_OPTIONS);
		t.assert.ok((cacheTrack.hits.get(BYPASS_PROBE_URL) ?? 0) >= 1, '取消註冊後應回到緩存回應');

		console.log('[放行]', { githubTarget, probeSets: cacheTrack.sets.get(BYPASS_PROBE_URL) ?? 0 });
	});
});

test('不緩存：初始 hook 指定 store:false 的網址不寫入，其餘資源正常寫入', async (t: TestContext) =>
{
	await _withCachingPage({
		/** 僅探測網址不寫入，其餘沿用靜態預設 */
		hook: (info) => info.url === NO_STORE_PROBE_URL ? { store: false } : undefined,
	}, async ({ page, cacheTrack }) =>
	{
		await page.goto(NO_STORE_PROBE_URL, PAGE_LOAD_OPTIONS);

		t.assert.ok((cacheTrack.gets.get(NO_STORE_PROBE_URL) ?? 0) >= 1, '未命中仍應先讀取判定');
		t.assert.strictEqual(cacheTrack.sets.get(NO_STORE_PROBE_URL) ?? 0, 0, '指定不寫入的網址不應寫入');
		t.assert.ok((await page.title()).length > 0, '頁面應正常載入');

		/** 另開未指定的冷網址：應正常寫入，證明 `store: false` 僅作用於指定網址 */
		await page.goto(SHOULD_STORE_PROBE_URL, PAGE_LOAD_OPTIONS);
		t.assert.strictEqual(cacheTrack.sets.get(SHOULD_STORE_PROBE_URL) ?? 0, 1, '未指定的網址應正常寫入');

		console.log('[不緩存]', {
			noStoreGets: cacheTrack.gets.get(NO_STORE_PROBE_URL) ?? 0,
			noStoreSets: cacheTrack.sets.get(NO_STORE_PROBE_URL) ?? 0,
			shouldStoreSets: cacheTrack.sets.get(SHOULD_STORE_PROBE_URL) ?? 0,
		});
	});
});

test('同時啟用：封鎖 + 快取 + 橋接並存，橋接命令正常回應且不寫入緩存', async (t: TestContext) =>
{
	await _withCachingPage({}, async ({ page, cacheTrack }) =>
	{
		const bridgeHost = new URL(DEFAULT_FAKE_API_BASE).hostname;
		const bridgeUrl = buildBridgeUrl(DEFAULT_FAKE_API_BASE, { cmd: 'echo', args: ['hello'] });

		/** 橋接請求由頁面 fetch 發起：封鎖放行 → 快取無實際來源即委派 → 橋接回應 */
		const response = await page.evaluate(async (url) =>
		{
			const res = await fetch(url);
			return await res.json() as { ok: boolean; result?: { message?: string } | null };
		}, bridgeUrl);

		t.assert.strictEqual(response.ok, true, '橋接命令應由橋接處理器回應');
		t.assert.strictEqual(response.result?.message, 'hello', 'echo 應回傳參數訊息');

		/** 快取先參與判定；`.test` 網域取得失敗即委派，橋接回應不得進入緩存 */
		t.assert.ok(
			_sumCacheTrackCount(cacheTrack.gets, url => url.includes(bridgeHost)) >= 1,
			'快取應先參與橋接請求的判定',
		);
		t.assert.strictEqual(
			_sumCacheTrackCount(cacheTrack.sets, url => url.includes(bridgeHost)),
			0,
			'橋接回應不應寫入緩存',
		);

		console.log('[同時啟用]', { ok: response.ok, bridgeHost });
	});
});

test('保護鈎子：封鎖誤傷與緩存意外皆被排除，橋接命令安全回應', async (t: TestContext) =>
{
	const { adapter, cacheTrack } = _createCacheTrackAdapter(CACHE_ROOT);
	const automation = await _createTestAutomation();

	/** 主 context；於 try 內建立，收尾時先解除路由再關閉瀏覽器 */
	let context: BrowserContext | undefined;

	try
	{
		context = await automation.newContext();

		const fakeApiBase = automation.bridge.fakeApiBase;
		const bridgeHost = new URL(fakeApiBase).hostname;

		/** 保護鈎子於建構時提供（鏈首）：後續鈎子的判決無法覆寫 */
		const caching = new ResourceCaching({
			adapter,
			hook: createBridgeCachingProtectHook(fakeApiBase),
		});
		const blocking = new ResourceBlocking({
			hook: createBridgeBlockingProtectHook(fakeApiBase),
		});

		/** 模擬會誤傷橋接的封鎖設定：封鎖一切 xhr/fetch — 保護鈎子居鏈首故不生效 */
		blocking.register((info) => (
			info.resourceType === EnumPlaywrightResourceType.Xhr
			|| info.resourceType === EnumPlaywrightResourceType.Fetch
		)
			? { decision: EnumResourceBlockingDecision.block }
			: undefined);

		await caching.install(context);
		await blocking.install(context);

		const page = await automation.newPage();

		const bridgeUrl = buildBridgeUrl(fakeApiBase, { cmd: 'echo', args: ['hello'] });

		const response = await page.evaluate(async (url) =>
		{
			const res = await fetch(url);
			return await res.json() as { ok: boolean; result?: { message?: string } | null };
		}, bridgeUrl);

		t.assert.strictEqual(response.ok, true, '保護鈎子優先，橋接命令應正常回應');
		t.assert.strictEqual(response.result?.message, 'hello', 'echo 應回傳參數訊息');

		/** 快取保護：bypass 跳過讀取、store:false 跳過寫入 — 橋接請求完全不接觸緩存 */
		t.assert.strictEqual(
			_sumCacheTrackCount(cacheTrack.gets, url => url.includes(bridgeHost)),
			0,
			'保護鈎子應跳過緩存讀取',
		);
		t.assert.strictEqual(
			_sumCacheTrackCount(cacheTrack.sets, url => url.includes(bridgeHost)),
			0,
			'橋接回應不應寫入緩存',
		);

		console.log('[保護鈎子]', { ok: response.ok, bridgeHost });
	}
	finally
	{
		/** 忽略仍在執行中的路由回呼錯誤：關閉瀏覽器會使在途請求失效 */
		if (context)
		{
			await context.unrouteAll({ behavior: 'ignoreErrors' });
		}

		await automation.close();
	}
});
