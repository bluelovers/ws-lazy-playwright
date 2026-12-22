import { zhRegExpWithPluginEnabled } from 'regexp-cjk-with-plugin-enabled';

/**
 * 含 CJK 之解析正規式 (CJK Parsing Patterns)
 *
 * `zhRegExpWithPluginEnabled` 非原生 RegExp（建構時展開 CJK 變體），
 * 故一律預先建立於模組層，避免於迴圈內反覆建構。
 */
export const RE_LIST_ROW_AUTHORS = new zhRegExpWithPluginEnabled(/作者\:([^\n]+)\/分/);
export const RE_LIST_ROW_STATUS = new zhRegExpWithPluginEnabled(/\/(?:(?:状|狀)(?:态|態):|(?:字)(?:数|數):[^\/]+\/)([^\n\s]+)/);
export const RE_LIST_ROW_PUBLISHER = new zhRegExpWithPluginEnabled(/\/分(?:类|類)\:([^\n]+)/);
export const RE_BOOK_INFO_CATEGORY = new zhRegExpWithPluginEnabled(/分(?:类|類)：([^\n]+)/);
export const RE_BOOK_INFO_AUTHORS = new zhRegExpWithPluginEnabled(/作者：([^\n]+)/);
export const RE_BOOK_INFO_STATUS = new zhRegExpWithPluginEnabled(/(?:状|狀)(?:态|態)：([^\n]+)/);
export const RE_BOOK_INFO_UPDATED = new zhRegExpWithPluginEnabled(/更新：(\d+\-\d+\-\d+)/);
export const RE_BOOK_INFO_COPYRIGHT = new zhRegExpWithPluginEnabled(/因版权问题|因版權問題/);
export const RE_BOOK_INFO_TAGS = new zhRegExpWithPluginEnabled(/^作品Tags：([\s\S]*)$/);
export const RE_TAG_CATEGORY = new zhRegExpWithPluginEnabled(/^(.+?)\s*Tags[：:]$/);
/** `g` flag 僅用於 `String.replace`（其會重設 `lastIndex`），共用安全 */
export const RE_CHAPTER_INFO_PREFIX = new zhRegExpWithPluginEnabled(/^[^：]+：/g);
