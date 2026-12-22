/// <reference types="node" />
import { test } from 'node:test';
import * as re from '../../lib/types/re';

/** 將全部 CJK 正規式轉為「名稱 → 字串表示」以供快照（含 CJK 變體展開結果） */
function _toSnapshotRecord(): Record<string, string>
{
	return Object.fromEntries(
		Object.entries(re).map(([name, value]) => [name, String(value)]),
	);
}

test('CJK 正規式展開結果快照', (t: test.TestContext) =>
{
	t.assert.snapshot(_toSnapshotRecord());
	t.assert.strictEqual(Object.keys(re).length, 11, 'CJK 正規式數量應維持 11');
});

test('CJK 正規式匹配行為', (t: test.TestContext) =>
{
	t.assert.ok(
		Object.values(re).every(value => value instanceof RegExp),
		'皆應為 RegExp 實例',
	);

	/** 簡繁與 CJK 變體字元皆可匹配（插件展開後之契約） */
	t.assert.match('作者:某作者/分类：玄幻', re.RE_LIST_ROW_AUTHORS);
	t.assert.match('/狀態:完結', re.RE_LIST_ROW_STATUS);
	t.assert.match('/分類:輕小說', re.RE_LIST_ROW_PUBLISHER);
	t.assert.match('分類：輕小說', re.RE_BOOK_INFO_CATEGORY);
	t.assert.match('作者：某人', re.RE_BOOK_INFO_AUTHORS);
	t.assert.match('狀態：完結', re.RE_BOOK_INFO_STATUS);
	t.assert.match('更新：2024-1-2', re.RE_BOOK_INFO_UPDATED);
	t.assert.match('因版权问题，作品已下架', re.RE_BOOK_INFO_COPYRIGHT);
	t.assert.match('作品Tags：校園 青春', re.RE_BOOK_INFO_TAGS);
	t.assert.match('日常系属性Tags：', re.RE_TAG_CATEGORY);
	t.assert.doesNotMatch('校园', re.RE_TAG_CATEGORY);

	/** `g` flag 共用安全：連續兩次 replace 皆正確（`lastIndex` 由 replace 重設） */
	t.assert.strictEqual('作者：某人'.replace(re.RE_CHAPTER_INFO_PREFIX, ''), '某人');
	t.assert.strictEqual('作者：某人'.replace(re.RE_CHAPTER_INFO_PREFIX, ''), '某人');
});
