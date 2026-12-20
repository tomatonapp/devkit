/** The tree a description is read into for an app's tests (`description_tree.ts`). */
import { describe, expect, it } from 'vitest';
import { descriptionTreeOf } from '../description_tree.ts';

describe('descriptionTreeOf', () => {
	it('reads headings, paragraphs, lists of both kinds and tables, as react-markdown does', () => {
		const tree = descriptionTreeOf('Text.\n\n## A\n\n- a\n\n1. b\n\n| H |\n|---|\n| d |');
		expect(tree.children.map((node) => node.type)).toEqual(['paragraph', 'heading', 'list', 'list', 'table']);
		expect(tree.children.flatMap((node) => (node.type === 'list' ? [node.ordered] : []))).toEqual([false, true]);
	});

	it('reads HTML, a picture and a link as what they are', () => {
		const [paragraph] = descriptionTreeOf('<b>x</b> ![p](images/p.png) [l](https://example.com)').children;
		expect(paragraph?.type === 'paragraph' ? paragraph.children.map((node) => node.type) : []).toEqual(['html', 'text', 'html', 'text', 'image', 'text', 'link']);
	});
});
