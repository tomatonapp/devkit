/**
 * A description as the tree react-markdown reads it into, with GitHub's
 * tables, so that an app's tests read what the room page will draw
 * (`@tomatonapp/devkit/description`).
 */
import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

export type { Nodes, Root, RootContent } from 'mdast';

const DESCRIPTION_PARSER = unified().use(remarkParse).use(remarkGfm);

/** The Markdown tree of the description `markdown`. It never fails: what Markdown does not know is text. */
export const descriptionTreeOf = (markdown: string): Root => DESCRIPTION_PARSER.parse(markdown);
