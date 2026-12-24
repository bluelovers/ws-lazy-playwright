/// <reference types="node" />
import { after, before, test, type TestContext } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from 'playwright';
import { EnumPlaywrightResourceType } from '@lazy-playwright/shared-types';
import { ResourceBlocking } from '#/lib/resource-blocking/index';
import { EnumResourceBlockingDecision, type IResourceBlockingHook } from '#/lib/resource-blocking/types';
import { withBrowserScenario } from './test-helper/browser-scenario';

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

/** 以指定封鎖鈎子開頁執行場景；清理與關閉由共用場景負責 */
async function _withBlockingPage(hook: IResourceBlockingHook, fn: (page: Page) => Promise<void>): Promise<void>
{
	const blocking = new ResourceBlocking({ hook });

	await withBrowserScenario(async ({ context, page }) =>
	{
		await blocking.install(context);

		await fn(page);
	});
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
