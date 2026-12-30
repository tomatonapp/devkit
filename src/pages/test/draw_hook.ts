/** A hook run as on a page, where Node has no browser: React draws a component that calls it and draws no element, so that its effects run. The clock and the timers are the test's, vitest's fake ones. */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';

/** What React asks of the element it draws into: to be one, and to be listened on. */
const makeContainer = () => {
	const ownerDocument = { nodeType: 9, addEventListener: () => undefined, removeEventListener: () => undefined };
	return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: () => undefined, removeEventListener: () => undefined };
};

/** Draws a component that calls `useHook`, given `props`: what the hook last gave, what draws it again with others, what lets `milliseconds` pass, and what takes the component away. The globals it puts in place are taken away by vitest's `unstubAllGlobals`. */
export const drawHook = async <Props, Value>({ useHook, props }: { readonly useHook: (props: Props) => Value; readonly props: Props }) => {
	vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
	// React looks for frames around what has the focus.
	vi.stubGlobal('window', { HTMLIFrameElement: class {}, addEventListener: () => undefined, removeEventListener: () => undefined });
	const given: { value?: Value } = {};
	const Page = ({ hookProps }: { readonly hookProps: Props }) => {
		given.value = useHook(hookProps);
		return null;
	};
	const root = createRoot(makeContainer() as unknown as HTMLElement);
	const drawWith = (hookProps: Props): Promise<void> => act(async () => root.render(createElement(Page, { hookProps })));
	await drawWith(props);
	return {
		valueNow: (): Value | undefined => given.value,
		drawWith,
		pass: (milliseconds: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(milliseconds))),
		remove: (): Promise<void> => act(async () => root.unmount()),
	};
};
