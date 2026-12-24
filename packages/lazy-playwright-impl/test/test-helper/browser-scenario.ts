/// <reference types="node" />
import type { BrowserContext, Page } from 'playwright';
import { EnumAutomationEngine } from '@lazy-playwright/shared-types';
import { createBrowserAutomation } from '#/lib/index';
import { buildBridgeUrl } from '#/lib/bridge/protocol';
import type { IBridgeResponse } from '#/lib/bridge/types';
import { __TEST_TEMP_STORAGE } from '../__root';

/** 測試自動化實例 (Test Automation)：由建立函式的回傳型別推導 */
export type ITestAutomation = Awaited<ReturnType<typeof createBrowserAutomation>>;

/** 場景上下文 (Scenario Context)：自動化實例、主 context 與起始分頁 */
export interface IBrowserScenarioContext
{
	/** 自動化實例 */
	automation: ITestAutomation;
	/** 主 context（路由接線目標） */
	context: BrowserContext;
	/** 起始分頁 */
	page: Page;
}

/** 建立測試用自動化實例：headless、阻擋 Service Worker、儲存指向測試臨時目錄 */
function _createTestAutomation(): Promise<ITestAutomation>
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
 * 以全新瀏覽器執行場景 (Run Browser Scenario)
 *
 * 建立自動化實例、主 context 與起始分頁交由 `fn` 接線與斷言；
 * 收尾必定忽略在途路由回呼錯誤並關閉瀏覽器。
 */
export async function withBrowserScenario(fn: (ctx: IBrowserScenarioContext) => Promise<void>): Promise<void>
{
	const automation = await _createTestAutomation();

	/** 主 context；於 try 內建立，收尾時先解除路由再關閉瀏覽器 */
	let context: BrowserContext | undefined;

	try
	{
		context = await automation.newContext();
		const page = await automation.newPage();

		await fn({ automation, context, page });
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

/**
 * 由頁面 fetch 發起橋接命令 (Fetch Bridge Command)
 *
 * 組出命令 URL 並於頁面內請求，回傳解碼後的橋接回應。
 */
export async function fetchBridgeCommand(
	page: Page,
	fakeApiBase: string,
	cmd: string,
	args: readonly unknown[] = [],
): Promise<IBridgeResponse>
{
	const url = buildBridgeUrl(fakeApiBase, { cmd, args });

	return await page.evaluate(async (bridgeUrl) =>
	{
		const res = await fetch(bridgeUrl);

		return await res.json() as IBridgeResponse;
	}, url);
}
