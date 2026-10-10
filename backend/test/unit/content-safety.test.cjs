const assert = require('node:assert/strict');
const { describe, it } = require('mocha');
const { JSDOM } = require('jsdom');
const { sanitizeArticleHtml } = require('../../dist/app/lib/sanitize-article-html');
const fixtures = require('../fixtures/article-html.json');

describe('server content cleaning without browser globals', () => {
	for (const fixture of fixtures) {
		it(`cleans ${fixture.name} with the same browser contract`, () => {
			assert.equal(Object.hasOwn(globalThis, 'window'), false);
			const result = sanitizeArticleHtml(fixture.html);
			const dom = new JSDOM(result.html);
			try {
				for (const text of fixture.text) {
					assert(dom.window.document.body.textContent.includes(text));
				}
				for (const selector of fixture.present) {
					assert(dom.window.document.querySelector(selector), selector);
				}
				for (const selector of fixture.absent) {
					assert.equal(dom.window.document.querySelector(selector), null, selector);
				}
				for (const notice of fixture.notices) {
					assert(result.notices.includes(notice), notice);
				}
				assert.equal(sanitizeArticleHtml(result.html).html, result.html);
				assert.equal(Object.hasOwn(globalThis, '__c08'), false);
			} finally {
				dom.window.close();
			}
		});
	}
});
