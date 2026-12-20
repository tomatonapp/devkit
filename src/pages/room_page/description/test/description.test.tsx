/** A description drawn by `Description`, rendered to HTML in Node with `react-dom/server`. */
import { PICTURE_FILE } from '@tomatonapp/tomaton-app';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Description, linkAddressOf, PICTURE_ADDRESS, pictureAddressOf } from '../description.tsx';

const PICTURES_ADDRESS = 'http://localhost:5182/metadata/images/';

/** `markdown` drawn as HTML, its pictures under `picturesAddress` and its headings `headingShift` levels down. */
const htmlOf = ({ markdown, picturesAddress = PICTURES_ADDRESS, headingShift = 0 }: { readonly markdown: string; readonly picturesAddress?: string; readonly headingShift?: number }): string =>
	renderToStaticMarkup(<Description markdown={markdown} picturesAddress={picturesAddress} headingShift={headingShift} />);

describe('Description', () => {
	it('moves the headings down by headingShift, and no further than h6', () => {
		expect(htmlOf({ markdown: '# A\n## B\n### C', headingShift: 1 })).toBe('<h2>A</h2>\n<h3>B</h3>\n<h4>C</h4>');
		expect(htmlOf({ markdown: '### C', headingShift: 5 })).toBe('<h6>C</h6>');
	});

	it('draws a table, bold, italic and code', () => {
		expect(htmlOf({ markdown: '| H |\n|---|\n| d |' })).toBe('<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>d</td></tr></tbody></table>');
		expect(htmlOf({ markdown: 'A **b** *i* `c`' })).toBe('<p>A <strong>b</strong> <em>i</em> <code>c</code></p>');
	});

	it('shows HTML as text, in a paragraph or as a block of its own', () => {
		expect(htmlOf({ markdown: 'A <b>x</b>\n\n<div onclick="x()">y</div>' })).toBe('<p>A &lt;b&gt;x&lt;/b&gt;</p>\n&lt;div onclick=&quot;x()&quot;&gt;y&lt;/div&gt;');
	});

	it('draws a link to an https: address as a link that opens in a new tab and tells nothing of the page', () => {
		expect(htmlOf({ markdown: '[the rules](https://example.com/rules) and https://example.org' })).toBe(
			'<p><a href="https://example.com/rules" target="_blank" rel="noopener noreferrer nofollow">the rules</a> and <a href="https://example.org/" target="_blank" rel="noopener noreferrer nofollow">https://example.org</a></p>',
		);
	});

	it('draws any other link as what it holds, and no link', () => {
		const markdown = '[a](http://example.com) [b](mailto:a@example.com) [c](/apps) [d](rules.md) [e](#end) [**f**](javascript:alert(1)) www.example.com';
		expect(htmlOf({ markdown })).toBe('<p>a b c d e <strong>f</strong> www.example.com</p>');
	});

	it('draws a picture of the app at its address under picturesAddress, with its words, loaded when it is near', () => {
		expect(htmlOf({ markdown: '![The lake, with three boats](images/lake-2.png)' })).toBe(`<p><img src="${PICTURES_ADDRESS}lake-2.png" alt="The lake, with three boats" loading="lazy"/></p>`);
	});

	it('draws a picture that names anything else as its words', () => {
		const markdown = ['![One](https://example.com/lake.png)', '![Two](images/../lake.png)', '![Three](metadata/images/lake.png)', '![Four](images/Lake.png)', '![Five](images/lake.jpg)'].join('\n\n');
		expect(htmlOf({ markdown })).toBe('<p>One</p>\n<p>Two</p>\n<p>Three</p>\n<p>Four</p>\n<p>Five</p>');
	});

	it('draws every picture as its words where no pictures are served', () => {
		expect(renderToStaticMarkup(<Description markdown="![The lake](images/lake.png)" picturesAddress={undefined} headingShift={0} />)).toBe('<p>The lake</p>');
	});
});

describe('PICTURE_ADDRESS', () => {
	it("names a picture as the app's rule does, under metadata/", () => {
		const names = ['lake', 'lake-2', '0', '-', 'Lake', 'lake_2', 'lake.2', '../lake', 'a/lake', '', 'läke', 'lake '];
		const addresses = names.flatMap((name) => [`images/${name}.png`, `images/${name}.PNG`, `images/${name}.jpg`, `${name}.png`]);
		expect(addresses.filter((address) => PICTURE_ADDRESS.test(address) !== PICTURE_FILE.test(`metadata/${address}`))).toEqual([]);
		expect(addresses.filter((address) => PICTURE_ADDRESS.test(address))).toEqual(['images/lake.png', 'images/lake-2.png', 'images/0.png', 'images/-.png']);
	});
});

describe('pictureAddressOf', () => {
	it('gives where a picture of the app is served, and nothing for anything else or where none is', () => {
		expect(pictureAddressOf({ src: 'images/lake.png', picturesAddress: '/api/apps/g/metadata/images/' })).toBe('/api/apps/g/metadata/images/lake.png');
		expect(pictureAddressOf({ src: 'https://example.com/lake.png', picturesAddress: PICTURES_ADDRESS })).toBeUndefined();
		expect(pictureAddressOf({ src: 'images/lake.png', picturesAddress: undefined })).toBeUndefined();
	});
});

describe('linkAddressOf', () => {
	it('gives an absolute https: address as URL writes it, and nothing for any other', () => {
		expect(linkAddressOf('HTTPS://Example.com/a b')).toBe('https://example.com/a%20b');
		expect(['http://example.com', 'mailto:a@example.com', '/apps', 'rules.md', '#end', '//example.com', 'javascript:alert(1)', ''].map(linkAddressOf)).toEqual(Array(8).fill(undefined));
	});
});
