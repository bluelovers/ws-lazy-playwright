import type { Page } from 'playwright';
import { _logPhase } from '../util/logger';
import { type IMessageOptions, EnumPostPhase } from '../types/types';
import { FILE_INPUT_SELECTOR, UPLOAD_COUNT_RE } from '../types/civitai';
import { checkNotifications } from './notifications';
import { ensurePublishReady } from './page';


/** 讀取當前等待區計數文字 `N / 20 files` 的 N；未出現時回傳 0 */
export async function _readUploadCount(page: Page): Promise<number>
{
	const text = await page.locator('p').filter({ hasText: UPLOAD_COUNT_RE }).last().textContent().catch(() => null);
	const matched = text?.match(UPLOAD_COUNT_RE);

	return matched ? Number(matched[1]) : 0;
}

/**
 * 讀取上傳中項目列表（`div[aria-label="Uploading"]`）的項目數；未出現時回傳 0。
 *
 * 新版站台在上傳期間會顯示逐項進度列表，列表存在即代表尚有項目未完成，
 * 作為計數穩定判斷的輔助訊號，避免計數已停止成長但上傳仍在進行時提前判定完成。
 */
export async function _readUploadingCount(page: Page): Promise<number>
{
	return await page.locator('div[aria-label="Uploading"] > div').count().catch(() => 0);
}

/**
 * 上傳階段：等待上傳計數穩定並回傳本批次實際新增數量
 *
 * 以 `baseline`（本批開始前等待區的既有計數）為基準，需新增 `needed` 張即完成，
 * 避免沿用前一批的計數造成誤判（如 `18/1`）。
 * 未達預期但計數已停止成長（穩定）亦回傳當前值，由呼叫端判斷缺漏。
 * 上傳中項目列表（{@link _readUploadingCount}）存在時視為尚未完成，作為輔助訊號延後返回。
 * 等待區計數或上傳中項目數任一變動即視為上傳仍存活，重設穩定視窗並延後 deadline。
 * 迴圈內同步判定統一採用 await 後取得的單一時間戳；提前結束時依本輪已報告狀態決定是否補報告。
 * 所有報告皆附距開始的 elapsed 時間；等待期間每 5 秒報告一次進度（含上傳中項目數），
 * 避免無法區分「仍在上傳」與「已卡死」。
 */
export async function waitForUpload(page: Page, baseline: number, needed: number, options?: IMessageOptions): Promise<number>
{
	const timeout = 60000;
	const stableWindow = 5000;
	const progressInterval = 5000;
	const target = baseline + needed;
	const startedAt = Date.now();

	let deadline = startedAt + timeout;
	let last = baseline;
	let lastUploading = -1;
	let stableSince = startedAt;
	let lastReport = startedAt;

	/** 本輪是否已輸出進度報告；提前結束時依此決定是否補報告 */
	let logged = false;

	/** 輸出進度報告（含距開始的 elapsed 時間），並標記本輪已報告 */
	const logProgress = (uploading: number, now: number): void =>
	{
		_logPhase(
			EnumPostPhase.Upload,
			options,
			`waiting: ${last - baseline}/${needed} files, ${uploading} uploading, ${Math.round((deadline - now) / 1000)}s left, elapsed ${Math.round((now - startedAt) / 1000)}s`,
			'debug'
		);
		logged = true;
	};

	while (Date.now() < deadline)
	{
		const current = await _readUploadCount(page);
		const uploading = await _readUploadingCount(page);

		/** 同步判定統一採用本次 await 後取得的單一時間戳，避免同一輪內各判斷基準不一致 */
		const now = Date.now();

		/**
		 * 任一數字變動（等待區計數或上傳中項目數）即視為上傳仍存活，
		 * 重設穩定視窗並延後 deadline，避免長批次因中途無靜默期而誤判逾時。
		 */
		if (current !== last || uploading !== lastUploading)
		{
			last = current;
			lastUploading = uploading;
			stableSince = now;
			deadline = now + timeout;
		}

		/** 上傳中項目列表仍存在時視為尚未完成，即使計數已達預期亦不提前返回 */
		if (last >= target && uploading === 0)
		{
			/** 提前結束：本輪尚未報告時補上最後一次進度報告 */
			if (!logged) logProgress(uploading, now);

			return last - baseline;
		}

		/** 每 5 秒報告一次進度：區分「仍在上傳」與「已崩潰/卡死」 */
		if (now - lastReport >= progressInterval)
		{
			logProgress(uploading, now);
			lastReport = now;
		}

		/** 計數已出現且停止成長、且無上傳中項目：視為上傳結束（缺漏由呼叫端處理） */
		if (last > baseline && uploading === 0 && now - stableSince >= stableWindow)
		{
			/** 提前結束：本輪尚未報告時補上最後一次進度報告 */
			if (!logged) logProgress(uploading, now);

			return last - baseline;
		}

		await page.waitForTimeout(2000);

		logged = false;
	}

	_logPhase(
		EnumPostPhase.Upload,
		options,
		`wait deadline reached: ${last - baseline}/${needed} files, elapsed ${Math.round((Date.now() - startedAt) / 1000)}s`,
		'debug'
	);
	return last - baseline;
}

/**
 * 上傳階段：設定檔案並等待計數；回傳累計至目前為止的批次實際數量
 *
 * 先讀取設定前的基準計數，完成後以「本批預期總數 - 未上傳數」回推，
 * 設定數量與完成數量的訊息由此輸出（自動反映實際值），
 * 單獨上傳與切包上傳共用此函式，訊息自然一致。
 *
 * 設定檔案前後皆檢查系統提示（{@link checkNotifications}）：
 * 如檔案被拒、數量上限等失敗訊息即時以 warn 記錄。
 *
 * 設定檔案前先檢查 publish 按鈕可用性（{@link ensurePublishReady}）：
 * 前批仍在處理時 `setInputFiles` 不會被受理；逾時仍未就緒即跳過本包，
 * 由呼叫端的缺漏比對排回佇列重試。
 */
export async function uploadPack(
	page: Page,
	files: readonly string[],
	expectedTotal: number,
	options?: IMessageOptions
): Promise<number>
{
	/** 上傳前：檢查系統提示（如先前操作遺留的失敗訊息） */
	await checkNotifications(page, options, EnumPostPhase.Upload, 'before');

	await page.waitForTimeout(500);

	/**
	 * 後續批次 `setInputFiles` 前的可用性閘門：
	 * 前批仍在處理（publish 按鈕存在但停用 / 上傳中）時站台不受理新檔案，
	 * 會造成 `files set` 後計數永不成長、回報缺漏（切包上傳尤易發生）。
	 * 按鈕未渲染（首張單獨上傳前）此檢查立即通過，不影響原流程。
	 */
	if (!await ensurePublishReady(page, options))
	{
		_logPhase(
			EnumPostPhase.Upload,
			options,
			`publish button not ready within timeout (${files.length} files)`,
			'error',
		);

		// return expectedTotal - files.length;
	}

	const baseline = await _readUploadCount(page);

	_logPhase(EnumPostPhase.Upload, options, `files set: ${files.length} (total ${expectedTotal})`, 'debug');

	await page.locator(FILE_INPUT_SELECTOR).setInputFiles([...files]);

	const uploaded = await waitForUpload(page, baseline, files.length, options);
	const actual = expectedTotal - (files.length - uploaded);

	await page.waitForTimeout(500);

	/** 上傳後：檢查系統提示（如檔案被拒、上傳失敗訊息） */
	await checkNotifications(page, options, EnumPostPhase.Upload, 'after');

	_logPhase(EnumPostPhase.Upload, options, `upload complete: ${actual}/${expectedTotal}`, 'debug');

	return actual;
}

