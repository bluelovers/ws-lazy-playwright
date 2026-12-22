
/**
 * Cloudflare 挑戰逾時未自然通過 (Cloudflare Challenge Error)
 *
 * 僅於單次有限時窗內等待自然通過；逾時即停止並回報，不嘗試通過、不重試。
 */

export class Wenku8CloudflareChallengeError extends Error
{
	constructor(url: string)
	{
		super(`Cloudflare challenge detected: ${url}`);

		this.name = 'Wenku8CloudflareChallengeError';
	}
}

/**
 * 該路徑先前已觸發 CF，依被動原則避免再次導航 (CF Blocked Path Error)
 *
 * 路徑僅於實際遭遇挑戰時被動記錄，絕不主動探測哪些路徑會觸發 CF。
 */

export class Wenku8CloudflareBlockedPathError extends Error
{
	constructor(url: string)
	{
		super(`CF-triggering path avoided, navigation skipped: ${url}`);

		this.name = 'Wenku8CloudflareBlockedPathError';
	}
}
