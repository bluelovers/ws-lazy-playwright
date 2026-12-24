/// <reference types="node" />
import { after, before, test, type TestContext } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext, Page } from 'playwright';
import { EnumAutomationEngine, EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import { createBrowserAutomation } from '#/lib/index';
import { ResourceBlocking } from '#/lib/resource-blocking/index';
import { EnumResourceBlockingDecision, type IResourceBlockingHook } from '#/lib/resource-blocking/types';
import { __TEST_TEMP_STORAGE } from './__root';

/** 伺服器端命中次數 (Server Hits)：命中即代表請求確實送達 */
const hits: Record<string, number> = {};

const server = createServer((req, res) =>
{
	const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;

	hits[pathname] = (hits[pathname] ?? 0) + 1;

	if (pathname === '/')
	{
		res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
		res.end('<!doctype html><link rel="stylesheet" href="/style.css">');

		return;
	}

	if (pathname === '/style.css')
	{
		res.writeHead(200, { 'content-type': 'text/css' });
		res.end('body{}');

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

/** 以指定封鎖鈎子開頁執行場景；場景結束後必定關閉瀏覽器 */
async function _withBlockingPage(hook: IResourceBlockingHook, fn: (page: Page) => Promise<void>): Promise<void>
{
	const automation = await createBrowserAutomation({
		engine: EnumAutomationEngine.Playwright,
		launch: { headless: true },
		storage: { fileStorageOptions: { baseDir: __TEST_TEMP_STORAGE } },
	});

	/** 主 context；於 try 內建立，收尾時先解除路由再關閉瀏覽器 */
	let context: BrowserContext | undefined;

	try
	{
		context = await automation.newContext();

		const blocking = new ResourceBlocking({ hook });

		await blocking.install(context);

		const page = await automation.newPage();

		await fn(page);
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
}

test('放行：單獨使用時 fallback 無後續處理器，請求仍送達伺服器', async (t: TestContext) =>
{
	hits['/'] = 0;
	hits['/style.css'] = 0;

	await _withBlockingPage(
		() => ({ decision: EnumResourceBlockingDecision.allow }),
		async (page) =>
		{
			await page.goto(`${origin}/`, { waitUntil: 'load' });

			t.assert.strictEqual(hits['/'], 1, '放行的頁面應送達伺服器');
			t.assert.strictEqual(hits['/style.css'], 1, '放行的子資源應送達伺服器');

			t.assert.snapshot(hits);
		},
	);
});

test('封鎖：封擋的資源不送達伺服器，其餘放行不受影響', async (t: TestContext) =>
{
	hits['/'] = 0;
	hits['/style.css'] = 0;

	await _withBlockingPage(
		(info) => ({
			decision: info.resourceType === EnumPlaywrightResourceType.Stylesheet
				? EnumResourceBlockingDecision.block
				: EnumResourceBlockingDecision.allow,
		}),
		async (page) =>
		{
			await page.goto(`${origin}/`, { waitUntil: 'load' });

			t.assert.strictEqual(hits['/'], 1, '頁面應放行送達');
			t.assert.strictEqual(hits['/style.css'], 0, '封擋的樣式不應送達');

			t.assert.snapshot(hits);
		},
	);
});
