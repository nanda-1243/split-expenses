/**
 * Just enough of a document for react-dom to mount into, so a component's real behaviour (state, effects,
 * commits) can be tested in Node without a browser package. It draws nothing: tests stand in for the
 * React Native components and read the props those were given.
 */
class MiniNode {
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];
  style: Record<string, unknown> & { setProperty: (k: string, v: unknown) => void } = { setProperty() {} };
  attributes: unknown[] = [];
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  tagName: string;
  constructor(
    readonly nodeName: string,
    readonly nodeType: number,
    readonly ownerDocument: MiniNode | null,
    public nodeValue: string | null = null,
  ) {
    this.tagName = nodeName;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): MiniNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  set textContent(text: string) {
    this.childNodes = text ? [new MiniNode('#text', 3, this.ownerDocument, text)] : [];
  }
  appendChild(n: MiniNode) {
    return this.insertBefore(n, null);
  }
  insertBefore(n: MiniNode, before: MiniNode | null) {
    n.parentNode?.removeChild(n);
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, n);
    n.parentNode = this;
    return n;
  }
  removeChild(n: MiniNode) {
    this.childNodes.splice(this.childNodes.indexOf(n), 1);
    n.parentNode = null;
    return n;
  }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
  contains() {
    return false;
  }
}

/** Installs the globals react-dom looks for and returns an element to mount into. */
export function installMiniDom(): Element {
  const doc = new MiniNode('#document', 9, null) as MiniNode & Record<string, unknown>;
  doc.createElement = (name: string) => new MiniNode(name.toUpperCase(), 1, doc);
  doc.createElementNS = (_ns: string, name: string) => new MiniNode(name, 1, doc);
  doc.createTextNode = (text: string) => new MiniNode('#text', 3, doc, text);
  doc.createComment = (text: string) => new MiniNode('#comment', 8, doc, text);
  doc.documentElement = new MiniNode('HTML', 1, doc);
  doc.body = new MiniNode('BODY', 1, doc);
  doc.activeElement = null;
  const win = { document: doc, addEventListener() {}, removeEventListener() {}, HTMLIFrameElement: class {}, HTMLElement: MiniNode, Node: MiniNode, getSelection: () => null, location: { protocol: 'http:' }, navigator: { userAgent: 'test' } };
  doc.defaultView = win;
  Object.assign(globalThis, { document: doc, window: win, HTMLIFrameElement: win.HTMLIFrameElement, IS_REACT_ACT_ENVIRONMENT: true });
  return new MiniNode('DIV', 1, doc) as unknown as Element;
}
