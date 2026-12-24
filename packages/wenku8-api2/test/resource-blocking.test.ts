/// <reference types="node" />
import { after, before, test, type TestContext } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from 'playwright';
import type { AbstractBrowserAutomation } from 'lazy-playwright-impl/lib/core/browser-automation';
import { EnumResourceBlockingDecision, type IResourceBlockingHook, type IResourceBlockingOptions } from 'lazy-playwright-impl/lib/resource-blocking/types';
import { EnumHttpMethod, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import { __TEST_TEMP_STORAGE } from 'lazy-playwright-impl/test/__root';
import { createWenku8Client, ICreateWenku8ClientOptions } from '../lib';
import type { Wenku8Client } from '../lib/client';
import { createE2EClient } from './test-helper/e2e';
import { ITSPickRequiredAndPartialOther } from 'ts-type';

/** 受測資源路徑；於重置時歸零，使「未請求」以顯式 0 呈現（便斷言與展示） */
const TRACKED_PATHS = ['/', '/style.css', '/img.svg', '/app.js'] as const;

/** 伺服器端命中次數 (Server Hits)——命中即代表請求確實發生下載 */
const hits: Record<string, number> = {};

function _resetHits(): void
{
	for (const path of TRACKED_PATHS)
	{
		hits[path] = 0;
	}
}

const server = createServer((req, res) =>
{
	const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;

	hits[pathname] = (hits[pathname] ?? 0) + 1;

	if (pathname === '/')
	{
		res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
		res.end('<!doctype html><link rel="stylesheet" href="/style.css"><img src="/img.svg"><script src="/app.js"></script>');

		return;
	}

	if (pathname === '/style.css')
	{
		res.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' });
		res.end('body{}');

		return;
	}

	if (pathname === '/img.svg')
	{
		res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
		res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>');

		return;
	}

	if (pathname === '/app.js')
	{
		res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
		res.end('globalThis.__appExecuted = true;');

		return;
	}

	res.writeHead(404);
	res.end();
});

let origin = '';

before(async () =>
{
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

	const { port } = server.address() as AddressInfo;

	origin = `http://127.0.0.1:${port}`;
});

after(async () =>
{
	await new Promise(resolve => server.close(resolve));
});

/** 以指定資源載入控制開關建立用戶端並開頁，測試結束後關閉瀏覽器 */
async function _withBlockingPage(
	blocking: ICreateWenku8ClientOptions,
	fn: (page: Page, client: Wenku8Client) => Promise<void>,
): Promise<void>
{
	const client: Wenku8Client = await createE2EClient({
		launch: {
			headless: true,
			...blocking?.launch,
		},
		...blocking,
	});

	try
	{
		/** 測試需於客戶端 context 內開頁（路由已於 init 掛載於該 context） */
		const automation = Reflect.get(client, 'automation') as AbstractBrowserAutomation;
		const page = await automation.newPage();

		await fn(page, client);
	}
	finally
	{
		await client.close();
	}
}

test('基準：無阻擋時頁面、圖片、樣式與腳本全數載入', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({}, async (page) =>
	{
		await page.goto(`${origin}/`);

		t.assert.partialDeepStrictEqual(hits, {
			'/': 1,
			'/img.svg': 1,
			'/style.css': 1,
			'/app.js': 1,
		});
		t.assert.strictEqual(
			await page.evaluate(() => (globalThis as { __appExecuted?: boolean }).__appExecuted ?? false),
			true,
			'腳本應正常執行',
		);

		t.assert.snapshot(hits);
	});

	console.log('[基準]', hits);
});

test('blockNonImageResources：僅放行頁面與圖片，其餘資源不觸發下載', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({ resourceBlocking: { blockNonImageResources: true } }, async (page) =>
	{
		await page.goto(`${origin}/`);

		t.assert.partialDeepStrictEqual(hits, {
			'/': 1,
			'/img.svg': 1,
			'/style.css': 0,
			'/app.js': 0,
		});
		t.assert.strictEqual(
			await page.evaluate(() => (globalThis as { __appExecuted?: boolean }).__appExecuted ?? false),
			false,
			'腳本應被停用（不觸發下載）',
		);

		t.assert.snapshot(hits);
	});

	console.log('[blockNonImageResources]', hits);
});

test('blockImages：中止圖片且不觸發下載，主動請求下載仍發生', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({ resourceBlocking: { blockImages: true } }, async (page) =>
	{
		await page.goto(`${origin}/`);

		/** 頁面層圖片被中止：伺服器零命中（未觸發下載） */
		t.assert.partialDeepStrictEqual(hits, {
			'/': 1,
			'/img.svg': 0,
			'/style.css': 1,
			'/app.js': 1,
		});

		console.log('[blockImages] 頁面載入後（圖片未觸發下載）:', { ...hits });

		t.assert.snapshot(hits);

		/** 主動請求下載不經頁面路由：應實際發生 */
		const response = await fetch(`${origin}/img.svg`);

		t.assert.strictEqual(response.status, 200, '主動請求下載應成功');
		t.assert.strictEqual(hits['/img.svg'], 1, '主動請求下載應觸發下載');

		t.assert.snapshot(hits);
	});

	console.log('[blockImages]', hits);
});

test('兩開關同時啟用：僅頁面載入，其餘全數不觸發下載', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({
		resourceBlocking: {
			blockNonImageResources: true,
			blockImages: true,
		},
	}, async (page) =>
	{
		await page.goto(`${origin}/`);

		t.assert.partialDeepStrictEqual(hits, {
			'/': 1,
			'/img.svg': 0,
			'/style.css': 0,
			'/app.js': 0,
		});

		t.assert.snapshot(hits);
	});

	console.log('[同時啟用]', hits);
});

test('hook：逐請求動態放行與阻擋', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({
		resourceBlocking: {
			/** 靜態僅阻擋圖片；hook 負責逐請求覆寫 */
			blockImages: true,
			hook: (info) =>
			{
				/** 動態放行：覆寫靜態的圖片阻擋 */
				if (info.resourceType === EnumPlaywrightResourceType.Image)
				{
					return { decision: EnumResourceBlockingDecision.allow };
				}

				/** 動態阻擋：靜態未阻擋的腳本 */
				if (info.resourceType === EnumPlaywrightResourceType.Script)
				{
					return { decision: EnumResourceBlockingDecision.block };
				}

				/** undefined：沿用靜態預設（樣式放行） */
				return undefined;
			},
		},
	}, async (page) =>
	{
		await page.goto(`${origin}/`);

		t.assert.partialDeepStrictEqual(hits, {
			'/': 1,
			'/img.svg': 1,
			'/style.css': 1,
			'/app.js': 0,
		});
		t.assert.strictEqual(
			await page.evaluate(() => (globalThis as { __appExecuted?: boolean }).__appExecuted ?? false),
			false,
			'腳本應被 hook 阻擋',
		);

		t.assert.snapshot(hits);
	});

	console.log('[hook 動態放行/阻擋]', hits);
});

test('執行期註冊／取消註冊與多 hook 依序執行', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({ resourceBlocking: { blockImages: true } }, async (page, client) =>
	{
		const blocking = client.resourceBlocking;

		/** 初始導航：靜態阻擋圖片（尚無 hook） */
		await page.goto(`${origin}/`);
		t.assert.strictEqual(hits['/img.svg'], 0, '初始應由靜態阻擋圖片');

		/** 執行期註冊：noop（無判決 → 交由後續） 與 放行圖片，依序執行 */
		const noopHook: IResourceBlockingHook = () => ({});
		const allowImageHook: IResourceBlockingHook = (info) =>
		{
			if (info.resourceType === EnumPlaywrightResourceType.Image)
			{
				return { decision: EnumResourceBlockingDecision.allow };
			}

			return undefined;
		};

		const unregisterNoop = blocking.register(noopHook);
		const unregisterAllow = blocking.register(allowImageHook);

		await page.goto(`${origin}/?v=2`);
		t.assert.strictEqual(hits['/img.svg'], 1, '註冊後 hook 鏈依序執行並放行圖片');

		t.assert.snapshot(hits);

		/** 以回傳的取消註冊函式移除：回到靜態阻擋 */
		unregisterAllow();
		t.assert.strictEqual(blocking.unregister(allowImageHook), false, '經由函式取消後應回傳 false');

		t.assert.snapshot(hits);

		await page.goto(`${origin}/?v=3`);
		t.assert.strictEqual(hits['/img.svg'], 1, '取消註冊後圖片零新增命中（回到靜態阻擋）');
		t.assert.strictEqual(hits['/'], 3, '三次導航皆應完成');

		t.assert.snapshot(hits);

		unregisterNoop();
	});

	console.log('[執行期註冊/取消]', hits);
});

test('once：鈎子被呼叫過一次後自動移除', async (t: test.TestContext) =>
{
	_resetHits();

	await _withBlockingPage({ resourceBlocking: { blockImages: true } }, async (page, client) =>
	{
		let hookCalls = 0;

		client.resourceBlocking.register(() =>
		{
			hookCalls++;

			return {};
		}, { once: true });

		await page.goto(`${origin}/`);

		/** 首個請求（document）即完成唯一一次呼叫，同次導航的後續資源不再呼叫 */
		t.assert.strictEqual(hookCalls, 1, 'once 鈎子應僅被呼叫一次');
		t.assert.strictEqual(hits['/img.svg'], 0, '靜態圖片阻擋不受影響');

		t.assert.snapshot(hits);

		await page.goto(`${origin}/?v=2`);
		t.assert.strictEqual(hookCalls, 1, '後續導航不應再呼叫 once 鈎子');

		t.assert.snapshot(hits);

		console.log('[once]', { hookCalls, ...hits });
	});
});
