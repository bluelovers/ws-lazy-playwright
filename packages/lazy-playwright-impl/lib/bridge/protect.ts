import { EnumResourceBlockingDecision, type IResourceBlockingHook } from '../resource-blocking/types';
import { EnumResourceCachingDecision, type IResourceCachingHook } from '../resource-caching/types';
import { DEFAULT_FAKE_API_BASE } from './const';
import { buildBridgeRoutePattern } from './protocol';

/**
 * 判斷請求是否屬於橋接偽造 API (Match Bridge Request)
 *
 * 以與路由攔截相同的正則判斷，供其他模組的鈎子識別橋接請求。
 */
export function matchBridgeRequest(url: string, fakeApiBase: string = DEFAULT_FAKE_API_BASE): boolean
{
	return buildBridgeRoutePattern(fakeApiBase).test(url);
}

/**
 * 建立橋接保護鈎子 (Bridge Protect Hook)：供 `resource-blocking` 使用
 *
 * 橋接偽造 API 的請求一律放行，避免封鎖 `xhr` / `fetch` 中斷橋接命令；
 * 需於建構時提供（鈎子鏈首）以取得最高優先權，後續鈎子的封鎖判決無法覆寫。
 */
export function createBridgeBlockingProtectHook(fakeApiBase: string = DEFAULT_FAKE_API_BASE): IResourceBlockingHook
{
	return (info) => matchBridgeRequest(info.url, fakeApiBase)
		? { decision: EnumResourceBlockingDecision.allow }
		: undefined;
}

/**
 * 建立橋接保護鈎子 (Bridge Protect Hook)：供 `resource-caching` 使用
 *
 * 橋接請求不讀取、不寫入緩存（`bypass` + `store: false`）並直接委派給橋接處理器，
 * 避免過期命令回放與對無來源位址的網路取得；
 * 需於建構時提供（鈎子鏈首）以取得最高優先權，後續鈎子的判決無法覆寫。
 */
export function createBridgeCachingProtectHook(fakeApiBase: string = DEFAULT_FAKE_API_BASE): IResourceCachingHook
{
	return (info) => matchBridgeRequest(info.url, fakeApiBase)
		? { decision: EnumResourceCachingDecision.bypass, store: false }
		: undefined;
}
