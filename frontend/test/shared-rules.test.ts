import { expect, test } from '@jest/globals';
import * as client from '../../backend/shared/image-policy';
import * as server from '../../backend/app/lib/image-resource';
import { articleStyleVersion, articleContentStyle } from '../../backend/shared/article-style';
import {
	articleStyleVersion as storedVersion,
	articleContentStyle as storedStyle,
} from '../../backend/app/lib/article-style';
import { prepareArticleClipboard } from '../src/component/editor/article-output';
test('T06 browser and server share the same v1 style rules and image checks', () => {
	const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
	const url = client.imageUrl(id);
	expect(client.imageReferenceError).toBe(server.imageReferenceError);
	expect(server.imageIdFromUrl(url)).toBe(id);
	expect(client.imageReferenceError([url, url], [{ id }])).toBe('');
	expect(client.imageReferenceError([url], [])).toContain('不一致');
	expect(prepareArticleClipboard(`<p><img src="${url}"></p>`).styleVersion).toBe(storedVersion);
	expect(articleStyleVersion).toBe(1);
	expect(articleContentStyle('body')).toBe(storedStyle('body'));
});
