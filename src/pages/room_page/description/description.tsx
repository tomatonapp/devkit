/**
 * An app's description, drawn from its Markdown by react-markdown with
 * GitHub's tables. What an author wrote reaches the page only as react-markdown
 * makes it: HTML is shown as text, a picture is drawn only from the
 * app's own pictures, and a link only to an `https:` address, opened in
 * a new tab. The site keeps a copy of its own for an app's page
 * (`site/src/pages/apps/description/description.tsx`): the two are kept the
 * same.
 */
import { type ComponentProps, type ReactNode, useMemo } from 'react';
import Markdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** A picture as a description names it, `images/<name>.png`, with its name: the app's rule for a picture (`PICTURE_FILE` of `@tomatonapp/tomaton-app`), which a test holds it to. */
export const PICTURE_ADDRESS = /^images\/([a-z0-9-]+)\.png$/;

const REMARK_PLUGINS = [remarkGfm];

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

type HeadingTag = (typeof HEADING_TAGS)[number];

/** The tag of a heading of `level`, `headingShift` levels further down, and never beyond `h6`. */
const headingTagOf = ({ level, headingShift }: { readonly level: number; readonly headingShift: number }): HeadingTag =>
	HEADING_TAGS[Math.min(Math.max(level + Math.trunc(headingShift), 1), HEADING_TAGS.length) - 1] ?? 'h6';

/** Where the picture `src` names is served, under `picturesAddress`; undefined when `src` names no picture of the app, or no pictures are served. */
export const pictureAddressOf = ({ src, picturesAddress }: { readonly src: string; readonly picturesAddress: string | undefined }): string | undefined => {
	const name = PICTURE_ADDRESS.exec(src)?.[1];
	return name === undefined || picturesAddress === undefined ? undefined : `${picturesAddress}${name}.png`;
};

/** The address a link leads to when it is an absolute `https:` one, as `URL` writes it; undefined for any other. */
export const linkAddressOf = (href: string): string | undefined => {
	const url = URL.canParse(href) ? new URL(href) : undefined;
	return url?.protocol === 'https:' ? url.href : undefined;
};

/** What draws a picture: the app's picture at its address under `picturesAddress`, or else its words. */
const pictureComponentOf =
	(picturesAddress: string | undefined) =>
	({ src, alt }: ComponentProps<'img'> & ExtraProps): ReactNode => {
		const address = pictureAddressOf({ src: typeof src === 'string' ? src : '', picturesAddress });
		return address === undefined ? alt : <img src={address} alt={alt} loading="lazy" />;
	};

/** A link to an `https:` address, opened in a new tab that cannot reach back into the page or tell where the visitor came from; any other link is what it holds. */
const Link = ({ href, children }: ComponentProps<'a'> & ExtraProps): ReactNode => {
	const address = linkAddressOf(href ?? '');
	return address === undefined ? (
		children
	) : (
		<a href={address} target="_blank" rel="noopener noreferrer nofollow">
			{children}
		</a>
	);
};

/** What draws a heading of `level`, `headingShift` levels down. */
const headingComponentOf =
	({ level, headingShift }: { readonly level: number; readonly headingShift: number }) =>
	({ node: _node, ...props }: ComponentProps<'h1'> & ExtraProps): ReactNode => {
		const Heading = headingTagOf({ level, headingShift });
		return <Heading {...props} />;
	};

/** The components react-markdown draws a description with: pictures under `picturesAddress`, links, and headings `headingShift` levels down. */
const componentsOf = ({ picturesAddress, headingShift }: { readonly picturesAddress: string | undefined; readonly headingShift: number }): Components => ({
	img: pictureComponentOf(picturesAddress),
	a: Link,
	h1: headingComponentOf({ level: 1, headingShift }),
	h2: headingComponentOf({ level: 2, headingShift }),
	h3: headingComponentOf({ level: 3, headingShift }),
	h4: headingComponentOf({ level: 4, headingShift }),
	h5: headingComponentOf({ level: 5, headingShift }),
	h6: headingComponentOf({ level: 6, headingShift }),
});

/**
 * The description `markdown`, its pictures at `picturesAddress` (which ends
 * in `/`; undefined where no pictures are served, and each is then its
 * words), and its headings moved `headingShift` levels down, for text shown
 * under a heading of the page's own: 1 makes `##` an `h3`.
 */
export const Description = ({
	markdown,
	picturesAddress,
	headingShift,
}: {
	readonly markdown: string;
	readonly picturesAddress: string | undefined;
	readonly headingShift: number;
}): ReactNode => {
	const components = useMemo(() => componentsOf({ picturesAddress, headingShift }), [picturesAddress, headingShift]);
	return (
		<Markdown remarkPlugins={REMARK_PLUGINS} components={components}>
			{markdown}
		</Markdown>
	);
};
