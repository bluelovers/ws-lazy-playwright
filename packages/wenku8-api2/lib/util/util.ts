import type { ITimestampUnix } from '../types/types-seg';
import { tzDayjsSafeParse } from 'dayjs-tz-helper';
import { removeZeroWidth } from 'zero-width';

/** 字元碼位區間 `[start, end]`（含端點） */
type ICodePointRange = readonly [start: number, end: number];

/**
 * 需清除的控制字元碼位區間 (Unsafe Control Ranges)
 *
 * 保留 `\t` `\n` `\r`，避免破壞描述段落的換行結構。
 */
const UNSAFE_CONTROL_RANGES: readonly ICodePointRange[] = [
	[0x0000, 0x0008],
	[0x000B, 0x000C],
	[0x000E, 0x001F],
	[0x007F, 0x007F],
];

function _filterCodePoints(input: string, ranges: readonly ICodePointRange[]): string
{
	let ret = '';

	for (const char of input)
	{
		const code = char.codePointAt(0) ?? 0;
		const removed = ranges.some(([start, end]) => code >= start && code <= end);

		if (!removed)
		{
			ret += char;
		}
	}

	return ret;
}

/**
 * 修剪字串並清除不安全字元後回傳
 *
 * 與一般 `trim` 的差異在於同時移除零寬字元（經 `zero-width`）與殘留控制字元；
 * 保留內部空白（如描述段落的換行）不另行壓縮。
 */
export function trimUnsafe(input?: string | null): string
{
	return removeZeroWidth(_filterCodePoints(String(input ?? ''), UNSAFE_CONTROL_RANGES))
		.trim();
}

/** 解析 `YYYY-M-D` 日期字串為 Unix 時間戳（秒，固定 `Asia/Taipei` 時區）；格式不符時回傳 `NaN` */
export function dataStringToTimestamp(input: string): ITimestampUnix
{
	const match = input.match(/(\d{4})\-(\d{1,2})\-(\d{1,2})/);

	if (!match)
	{
		return Number.NaN;
	}

	const year = match[1];
	const month = match[2].padStart(2, '0');
	const day = match[3].padStart(2, '0');

	return tzDayjsSafeParse(`${year}-${month}-${day}`)
		.unix();
}

/** 依 `id` 去除重複項目，保留最先出現者；`id` 未定義者一律保留 */
export function uniqById<T extends { id?: string }>(list: readonly T[]): T[]
{
	const seen = new Set<string>();

	return list.filter((item) =>
	{
		if (item.id == null)
		{
			return true;
		}

		if (seen.has(item.id))
		{
			return false;
		}

		seen.add(item.id);

		return true;
	});
}

/** 依正規式擷取捕獲組並清除不安全字元；未命中回傳 `undefined` */
export function matchTrimmed(text: string, pattern: RegExp): string | undefined
{
	const match = text.match(pattern);

	return match ? trimUnsafe(match[1]) : undefined;
}
