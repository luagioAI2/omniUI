import type {
  ButtonElement,
  Element,
  ElementKind,
  IconElement,
  LazyListElement,
  OverlayElement,
  ScrollElement,
  StackElement,
  TextElement,
  TextFieldElement,
  TextValue,
  ToggleElement,
} from '../../core/src/element.js';
import type { Effect, Translator } from '../../core/src/page.js';
import type { AppHost, Commit } from '../../core/src/runtime.js';
import { TokenResolver, baseTokens, type Tokens } from '../../core/src/tokens.js';
import { validateTree } from '../../core/src/validate.js';
import { ICONS } from './icons.js';
import { VirtualList } from './lazy.js';
import { boxStyle, buttonStyle, flexStyle, fontOf, textStyle, type CSS } from './style.js';

const px = (value: number): string => `${value}px`;

interface NodeState {
  kind: ElementKind;
  key: string;
  el: HTMLElement;
  css: CSS;
  action?: string;
  changeAction?: string;
  submitAction?: string;
  childMap: Map<string, HTMLElement>;
  virtual?: VirtualList;
  lastValue?: string;
  lastText?: string;
  rowMap?: Map<number, HTMLElement>;
}

const STATE = Symbol('omni');

function stateOf(el: HTMLElement): NodeState {
  const state = (el as unknown as Record<symbol, NodeState>)[STATE];
  if (!state) throw new Error('omni: node has no state');
  return state;
}

interface PageView {
  page: string;
  el: HTMLElement;
}

export interface WebRendererOptions {
  container: HTMLElement;
  tokens?: Tokens;
  translate?: Translator;
  /** Validate every committed frame and warn in the console. */
  dev?: boolean;
}

export interface WebRendererEvents {
  onEvent?: (event: import('../../core/src/page.js').OmniEvent) => void;
}

/**
 * DOM renderer.
 *
 * It owns three things and nothing else: the mapping from element kind to a
 * DOM node, the diff that keeps those nodes alive across frames, and the
 * virtual list geometry. It never reads application state.
 */
export class WebRenderer implements AppHost {
  private readonly container: HTMLElement;
  private readonly resolver: TokenResolver;
  private readonly translate: Translator;
  private readonly dev: boolean;
  private readonly views = new Map<number, PageView>();
  private scheme: 'light' | 'dark' = 'light';
  private host: WebRendererEvents = {};
  private readonly lazyStates = new Set<NodeState>();
  /** Max lazy-list row requests per commit cycle; prevents render loops. */
  private rangeBudget = 3;

  constructor(options: WebRendererOptions) {
    this.container = options.container;
    this.resolver = new TokenResolver(options.tokens ?? baseTokens);
    this.translate = options.translate ?? ((key) => key);
    this.dev = options.dev ?? false;
    this.installBaseStyles();
    this.container.dataset['omniRoot'] = '';
  }

  on(events: WebRendererEvents): void {
    this.host = events;
  }

  setScheme(scheme: 'light' | 'dark'): void {
    if (this.scheme === scheme) return;
    this.scheme = scheme;
    this.container.dataset['scheme'] = scheme;
  }

  get tokenWarnings(): string[] {
    return this.resolver.warnings;
  }

  /** AppHost: one call per frame. */
  commit(update: Commit): void {
    this.rangeBudget = 3;
    if (this.dev) {
      const issues = validateTree(update.frame.root);
      if (issues.length > 0) {
        console.warn(`[omniui] ${update.page}: invalid frame\n${issues.map((i) => `  ${i.path}: ${i.message}`).join('\n')}`);
      }
    }

    const view = this.ensureView(update.page, update.depth);
    this.showView(update.depth);
    this.applyTraits(view, update);

    const previous = view.el.firstElementChild as HTMLElement | null;
    const rendered = this.renderElement(update.frame.root, previous, undefined);
    if (rendered !== previous) {
      if (previous) previous.remove();
      view.el.appendChild(rendered);
    }
    // The root always fills the page box. This is a property of the host, not
    // of the page, so it is applied here instead of being a page-level prop.
    rendered.style.flex = '1 1 auto';
    rendered.style.minHeight = '0';

    for (const effect of update.effects) this.runEffect(effect);
    this.scheduleRangeCheck();
  }

  /** Remove every node and detach listeners. */
  dispose(): void {
    this.views.clear();
    this.container.replaceChildren();
  }

  private ensureView(page: string, depth: number): PageView {
    for (const [key, view] of this.views) {
      if (key > depth) {
        view.el.remove();
        this.views.delete(key);
      }
    }
    const existing = this.views.get(depth);
    if (existing && existing.page === page) return existing;

    existing?.el.remove();
    const el = document.createElement('div');
    el.dataset['omniPage'] = page;
    el.style.cssText =
      'position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;visibility:hidden;pointer-events:none;';
    this.container.appendChild(el);
    const view: PageView = { page, el };
    this.views.set(depth, view);
    return view;
  }

  /**
   * Hide inactive pages with `visibility` rather than `display`: a
   * `display:none` scroll container loses its scroll offset, which would reset
   * every list when you navigate back.
   */
  private showView(depth: number): void {
    for (const [key, view] of this.views) {
      const active = key === depth;
      view.el.style.visibility = active ? 'visible' : 'hidden';
      view.el.style.pointerEvents = active ? 'auto' : 'none';
      view.el.dataset['active'] = active ? 'true' : 'false';
    }
  }

  private applyTraits(view: PageView, update: Commit): void {
    const frame = update.frame;
    const scheme = frame.appearance === 'dark' ? 'dark' : frame.appearance === 'light' ? 'light' : this.scheme;
    this.setScheme(scheme);
    const pageColor = this.resolver.color('bg-page', scheme) ?? '#fff';
    view.el.style.background = pageColor;
    if (frame.title) document.title = frame.title;
    view.el.dataset['omniScheme'] = scheme;
  }

  private runEffect(effect: Effect): void {
    switch (effect.kind) {
      case 'clipboardWrite':
        void navigator.clipboard?.writeText(effect.text).catch(() => undefined);
        break;
      case 'openLink':
        window.open(effect.link, '_blank', 'noopener');
        break;
      case 'haptic':
        navigator.vibrate?.(effect.style === 'heavy' ? 24 : effect.style === 'medium' ? 14 : 8);
        break;
      case 'log':
        // eslint-disable-next-line no-console
        console[effect.level](`[omniui] ${effect.message}`);
        break;
      case 'toast':
        this.showToast(this.text(effect.text));
        break;
    }
  }

  private showToast(message: string): void {
    const toast = document.createElement('div');
    toast.dataset['omniToast'] = '';
    toast.textContent = message;
    toast.style.cssText = [
      'position:absolute',
      'left:50%',
      'bottom:96px',
      'transform:translateX(-50%)',
      'max-width:80%',
      'padding:10px 16px',
      'border-radius:999px',
      'font:500 13px/18px -apple-system,system-ui,sans-serif',
      'color:#fff',
      'background:rgba(20,20,24,0.92)',
      'pointer-events:none',
      'z-index:9999',
      'opacity:0',
      'transition:opacity 160ms ease',
      'white-space:nowrap',
      'overflow:hidden',
      'text-overflow:ellipsis',
    ].join(';');
    this.container.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 200);
    }, 1800);
  }

  private text(value: TextValue): string {
    if (typeof value === 'string') return value;
    return this.translate(value.key, value.args);
  }

  private emit(event: import('../../core/src/page.js').OmniEvent): void {
    this.host.onEvent?.(event);
  }

  // ---------------------------------------------------------------- rendering

  private renderElement(
    node: Element,
    existing: HTMLElement | null,
    parent: { axis?: 'horizontal' | 'vertical'; kind?: ElementKind } | undefined,
  ): HTMLElement {
    const reuse = existing !== null && stateOf(existing).kind === node.kind && stateOf(existing).key === node.key;
    const el = reuse ? existing : this.createElement(node);

    if (!reuse && existing) {
      existing.replaceWith(el);
    }

    const state = stateOf(el);
    state.action = node.action;
    if (node.kind === 'textField') {
      state.changeAction = node.changeAction;
      state.submitAction = node.submitAction;
    }
    if (node.kind === 'toggle') state.changeAction = node.changeAction;

    if (node.action) el.dataset['omniAction'] = node.action;
    else delete el.dataset['omniAction'];

    const css = this.composeCss(node, parent?.axis, parent?.kind);
    this.applyCss(el, css, state);

    switch (node.kind) {
      case 'stack':
        this.reconcile(el, node.children, state, { axis: node.axis, kind: 'stack' });
        break;
      case 'card':
        this.reconcile(el, node.children, state, { axis: node.axis ?? 'vertical', kind: 'card' });
        break;
      case 'button':
        this.reconcile(el, this.buttonChildren(node), state, { axis: 'horizontal', kind: 'button' });
        break;
      case 'scroll':
        this.reconcile(el, node.children, state, { axis: node.axis, kind: 'scroll' });
        break;
      case 'overlay':
        this.reconcile(el, node.children, state, { kind: 'overlay' });
        break;
      case 'text':
        this.patchText(el, node as TextElement, state);
        break;
      case 'icon':
        this.patchIcon(el, node as IconElement);
        break;
      case 'image': {
        const img = el as HTMLImageElement;
        if (img.getAttribute('src') !== node.src) img.src = node.src;
        img.style.objectFit = node.fit ?? 'cover';
        break;
      }
      case 'textField':
        this.patchField(el as HTMLInputElement, node as TextFieldElement, state);
        break;
      case 'toggle':
        this.patchToggle(el, node as ToggleElement);
        break;
      case 'richText':
        this.patchRichText(el, node);
        break;
      case 'lazyList':
        this.patchLazyList(el, node as LazyListElement, state);
        break;
      case 'native': {
        const src = (node.props?.['src'] as string | undefined) ?? '';
        el.dataset['nativeView'] = node.view;
        if (src) {
          el.style.overflow = 'hidden';
          if (!el.firstElementChild) {
            const frame = document.createElement('iframe');
            frame.style.cssText = 'border:0;width:100%;height:100%;display:block';
            el.appendChild(frame);
          }
          const frame = el.firstElementChild as HTMLIFrameElement;
          if (frame.getAttribute('src') !== src) frame.src = src;
        }
        break;
      }
      default:
        break;
    }

    return el;
  }

  private createElement(node: Element): HTMLElement {
    let el: HTMLElement;
    switch (node.kind) {
      case 'icon':
        if (node.action) {
          /*
           * A tappable icon is a button, not an SVG with a listener.
           *
           * Three things depend on the element actually being a button: the
           * platform fires `.click()` on it (SVG has no such method), keyboards
           * reach it with Tab and activate it with Enter, and screen readers
           * announce it as a control rather than an image. Wrapping costs one
           * element and fixes all three.
           */
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'omni-icon-button';
          button.appendChild(this.createIconSvg(node));
          el = button;
          break;
        }
        el = this.createIconSvg(node) as unknown as HTMLElement;
        break;
      case 'image':
        el = document.createElement('img');
        break;
      case 'textField':
        el = document.createElement('input');
        break;
      case 'lazyList': {
        const scroller = document.createElement('div');
        const spacer = document.createElement('div');
        const layer = document.createElement('div');
        scroller.dataset['omniScroll'] = '';
        scroller.style.cssText = 'position:relative;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;flex:1 1 0%;min-height:0;';
        spacer.style.cssText = 'position:relative;width:100%;';
        layer.style.cssText = 'position:absolute;inset:0;';
        spacer.appendChild(layer);
        scroller.appendChild(spacer);
        el = scroller;
        break;
      }
      case 'divider':
        el = document.createElement('div');
        break;
      default:
        el = document.createElement('div');
        break;
    }

    el.dataset['omniId'] = node.key;
    el.dataset['kind'] = node.kind;

    const state: NodeState = {
      kind: node.kind,
      key: node.key,
      el,
      css: {},
      childMap: new Map(),
    };
    (el as unknown as Record<symbol, NodeState>)[STATE] = state;

    this.bindEvents(el, node);
    return el;
  }

  private bindEvents(el: HTMLElement, node: Element): void {
    el.addEventListener('click', (event) => {
      const state = stateOf(el);
      if (!state.action) return;
      event.stopPropagation();
      this.emit({ kind: 'action', id: state.action });
    });

    if (node.kind === 'textField') {
      const input = el as HTMLInputElement;
      input.addEventListener('input', () => {
        const state = stateOf(el);
        if (!state.changeAction) return;
        this.emit({ kind: 'change', id: state.changeAction, value: input.value });
      });
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        const state = stateOf(el);
        if (!state.submitAction) return;
        this.emit({ kind: 'submit', id: state.submitAction, value: input.value });
      });
    }

    if (node.kind === 'toggle') {
      el.addEventListener('click', () => {
        const state = stateOf(el);
        if (!state.changeAction) return;
        const on = el.dataset['on'] === 'true';
        this.emit({ kind: 'toggle', id: state.changeAction, on: !on });
      });
    }

    if (node.kind === 'lazyList') {
      const scroller = el;
      let scheduled = false;
      scroller.addEventListener(
        'scroll',
        () => {
          if (scheduled) return;
          scheduled = true;
          requestAnimationFrame(() => {
            scheduled = false;
            const state = stateOf(el);
            const virtual = state.virtual;
            if (!virtual) return;
            virtual.layout();
            if (!virtual.updateRange()) return;
            this.emit({ kind: 'range', id: state.key, range: virtual.range, count: virtual.range.last + 1 });
          });
        },
        { passive: true },
      );
    }
  }

  /** A button built without children still renders its label. */
  private buttonChildren(node: ButtonElement): Element[] {
    if (node.children && node.children.length > 0) return node.children;
    const children: Element[] = [];
    if (node.icon) {
      children.push({
        kind: 'icon',
        key: 'icon',
        icon: node.icon,
        size: 'size-icon-row',
        color: node.color ?? this.defaultButtonColor(node),
      });
    }
    if (node.label !== undefined) {
      children.push({
        kind: 'text',
        key: 'label',
        text: node.label,
        textStyle: node.textStyle ?? 'headline',
        color: node.color ?? this.defaultButtonColor(node),
        maxLines: 1,
      });
    }
    return children;
  }

  private defaultButtonColor(node: ButtonElement): string {
    switch (node.role) {
      case 'primary':
      case 'destructive':
        return 'text-on-fill';
      case 'cancel':
      case 'plain':
      case 'text':
        return 'accent';
      default:
        return 'text-primary';
    }
  }

  private composeCss(
    node: Element,
    parentAxis: 'horizontal' | 'vertical' | undefined,
    parentKind: ElementKind | undefined,
  ): CSS {
    const scheme = this.scheme;
    const css: CSS = { ...boxStyle(node, this.resolver, scheme) };

    switch (node.kind) {
      case 'stack':
        Object.assign(css, flexStyle(node, this.resolver));
        break;
      case 'card':
        Object.assign(css, flexStyle({ axis: node.axis ?? 'vertical', spacing: node.spacing, mainAlignment: node.mainAlignment, crossAlignment: node.crossAlignment }, this.resolver));
        if (css['background'] === undefined) {
          const surface = this.resolver.color('bg-surface', scheme);
          if (surface) css['background'] = surface;
        }
        css['border-radius'] = css['border-radius'] ?? px(this.resolver.length('radius-card') ?? 14);
        css['padding'] = css['padding'] ?? px(this.resolver.length('space-16') ?? 16);
        break;
      case 'button':
        Object.assign(css, buttonStyle(node, this.resolver, scheme));
        break;
      case 'scroll': {
        Object.assign(css, flexStyle({ axis: node.axis, spacing: node.spacing, crossAlignment: node.crossAlignment }, this.resolver));
        if (node.axis === 'horizontal') {
          css['overflow-x'] = 'auto';
          css['overflow-y'] = 'hidden';
        } else {
          css['overflow-y'] = 'auto';
          css['overflow-x'] = 'hidden';
        }
        css['overscroll-behavior'] = 'contain';
        css['-webkit-overflow-scrolling'] = 'touch';
        css['position'] = 'relative';
        break;
      }
      case 'overlay': {
        css['display'] = 'grid';
        css['grid-template'] = '1fr / 1fr';
        const alignment = node.overlayAlignment ?? 'stretch';
        css['justify-items'] = alignment === 'start' ? 'start' : alignment === 'end' ? 'end' : alignment;
        css['align-items'] = alignment === 'start' ? 'start' : alignment === 'end' ? 'end' : alignment;
        break;
      }
      case 'text':
        Object.assign(css, textStyle(node, this.resolver, scheme));
        break;
      case 'icon': {
        const size = this.resolver.length(node.size ?? 'size-icon-md') ?? 20;
        const stroke = this.resolver.length(node.stroke ?? 'stroke-icon') ?? 1.75;
        css['width'] = px(size);
        css['height'] = px(size);
        css['display'] = 'block';
        css['flex-shrink'] = '0';
        css['stroke-width'] = String(stroke);
        css['color'] = this.resolver.color(node.color ?? 'icon-default', scheme) ?? 'currentColor';
        break;
      }
      case 'spacer': {
        const size = this.resolver.length(node.size);
        if (size === undefined) {
          css['flex-grow'] = '1';
          css['flex-basis'] = '0%';
        } else if (parentAxis === 'horizontal') {
          css['width'] = px(size);
          css['flex'] = '0 0 auto';
        } else {
          css['height'] = px(size);
          css['flex'] = '0 0 auto';
        }
        break;
      }
      case 'spinner': {
        const size = this.resolver.length(node.size ?? 'size-spinner-page') ?? 32;
        const color = this.resolver.color(node.color ?? 'accent', scheme) ?? '#2F6BFF';
        css['width'] = px(size);
        css['height'] = px(size);
        css['border-radius'] = '50%';
        css['border'] = `${Math.max(2, Math.round(size / 10))}px solid ${this.resolver.color('fill-tertiary', scheme) ?? '#eee'}`;
        css['border-top-color'] = color;
        css['animation'] = 'omni-spin 800ms linear infinite';
        css['flex-shrink'] = '0';
        break;
      }
      case 'divider': {
        const thickness = this.resolver.length(node.thickness ?? 'space-1') ?? 1;
        if (node.axis === 'vertical') {
          css['width'] = px(thickness);
          css['align-self'] = 'stretch';
        } else {
          css['height'] = px(thickness);
          css['width'] = '100%';
        }
        css['background'] = this.resolver.color(node.color ?? 'separator', scheme) ?? '#ddd';
        css['flex-shrink'] = '0';
        break;
      }
      case 'image':
        css['display'] = 'block';
        css['object-fit'] = node.fit ?? 'cover';
        if (node.width === undefined) css['width'] = '100%';
        if (node.height === undefined) css['height'] = 'auto';
        break;
      case 'textField': {
        const field = node as TextFieldElement;
        const font = this.resolver.font(field.textStyle ?? 'body');
        css['display'] = 'block';
        css['width'] = css['width'] ?? '100%';
        css['height'] = css['height'] ?? px(this.resolver.length('size-control') ?? 44);
        css['padding'] = css['padding'] ?? `0 ${px(this.resolver.length('space-12') ?? 12)}`;
        css['border-radius'] = css['border-radius'] ?? px(this.resolver.length('radius-field') ?? 10);
        css['background'] = css['background'] ?? this.resolver.color('fill-field', scheme) ?? '#f1f2f5';
        css['color'] = this.resolver.color(field.color ?? 'text-primary', scheme) ?? '#000';
        css['font-size'] = px(font.size);
        css['font-weight'] = String(font.weight);
        css['font-family'] = font.mono ? 'ui-monospace, Menlo, monospace' : 'inherit';
        css['border'] = 'none';
        css['outline'] = 'none';
        css['box-sizing'] = 'border-box';
        break;
      }
      case 'toggle': {
        css['display'] = 'flex';
        css['align-items'] = 'center';
        css['width'] = px(this.resolver.length('size-control-lg') ?? 52);
        css['height'] = px(this.resolver.length('space-32') ?? 32);
        css['border-radius'] = px(this.resolver.length('radius-pill') ?? 999);
        css['padding'] = px(2);
        css['background'] = this.resolver.color(node.on ? 'accent' : 'fill-track-off', scheme) ?? '#ccc';
        css['justify-content'] = node.on ? 'flex-end' : 'flex-start';
        css['cursor'] = 'pointer';
        break;
      }
      case 'richText': {
        const font = this.resolver.font('body');
        css['display'] = 'block';
        css['font-size'] = px(font.size);
        css['line-height'] = px(font.lineHeight);
        if (node.maxLines === 1) {
          css['white-space'] = 'nowrap';
          css['overflow'] = 'hidden';
          css['text-overflow'] = 'ellipsis';
        }
        break;
      }
      case 'native':
        css['display'] = 'block';
        css['overflow'] = 'hidden';
        break;
      case 'lazyList':
        css['flex-grow'] = '1';
        css['flex-basis'] = '0%';
        css['min-height'] = '0';
        break;
      default:
        break;
    }

    if (node.action) {
      css['cursor'] = 'pointer';
      css['touch-action'] = 'manipulation';
      css['-webkit-tap-highlight-color'] = 'transparent';
      /*
       * Anything tappable gets a minimum hit area, not just buttons.
       *
       * A 24px chevron with `action` is a 24px target, and a thumb cannot reliably
       * land on that. `hitSize` is the page's chance to say otherwise; the default
       * is the platform control size, which is the same token Android uses.
       */
      const hit = this.resolver.length(node.hitSize ?? 'size-control') ?? 44;
      const target = px(hit);
      if (node.kind !== 'button') {
        css['min-width'] = target;
        css['min-height'] = target;
        if (node.kind === 'icon') {
          // An icon is drawn at its own size; centre it inside the hit box so the
          // glyph does not stretch to fill it.
          css['display'] = 'inline-flex';
          css['align-items'] = 'center';
          css['justify-content'] = 'center';
        }
      }
      if (node.pressedBackground) {
        const pressed = this.resolver.color(node.pressedBackground, scheme);
        if (pressed) css['--omni-pressed-bg'] = pressed;
      }
    }

    if (parentKind === 'overlay') {
      css['grid-area'] = '1 / 1';
      css['min-width'] = '0';
      css['min-height'] = '0';
    }

    return css;
  }

  private applyCss(el: HTMLElement, next: CSS, state: NodeState): void {
    const previous = state.css;
    for (const key of Object.keys(previous)) {
      if (!(key in next)) el.style.removeProperty(key);
    }
    for (const [key, value] of Object.entries(next)) {
      if (previous[key] !== value) el.style.setProperty(key, value);
    }
    state.css = next;
  }

  private reconcile(
    host: HTMLElement,
    children: Element[],
    state: NodeState,
    parent: { axis?: 'horizontal' | 'vertical'; kind?: ElementKind },
  ): void {
    const previous = state.childMap;
    const next = new Map<string, HTMLElement>();
    const ordered: HTMLElement[] = [];

    for (const child of children) {
      const existing = previous.get(child.key) ?? null;
      const el = this.renderElement(child, existing, parent);
      next.set(child.key, el);
      ordered.push(el);
    }

    for (const [key, el] of previous) {
      if (!next.has(key)) el.remove();
    }

    ordered.forEach((el, index) => {
      if (host.children[index] !== el) host.insertBefore(el, host.children[index] ?? null);
    });

    state.childMap = next;
  }

  private patchText(el: HTMLElement, node: TextElement, state: NodeState): void {
    const value = this.text(node.text);
    if (state.lastText !== value) {
      el.textContent = value;
      state.lastText = value;
    }
  }

  /** The SVG itself, without any interaction wrapper. */
  private createIconSvg(node: Element): SVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    // Marks the drawing surface so styling does not have to guess at the wrapper.
    svg.setAttribute('data-omni-icon', node.key);
    return svg;
  }

  private patchIcon(el: HTMLElement, node: IconElement): void {
    // The element may be the SVG itself or a button wrapping one.
    const svg = (el.tagName.toLowerCase() === 'svg' ? el : el.querySelector('svg')) as SVGElement | null;
    if (!svg) return;
    const paths = ICONS[node.icon] ?? ICONS['info'] ?? [];
    const signature = `${node.icon}:${paths.length}`;
    if (svg.dataset['signature'] === signature) return;
    svg.dataset['signature'] = signature;
    svg.replaceChildren();
    for (const d of paths) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
    }
    if (!ICONS[node.icon]) {
      svg.dataset['missing'] = node.icon;
    }
  }

  private patchField(el: HTMLInputElement, node: TextFieldElement, state: NodeState): void {
    el.type = node.secure ? 'password' : 'text';
    const placeholder = node.placeholder ? this.text(node.placeholder) : '';
    if (el.placeholder !== placeholder) el.placeholder = placeholder;
    if (document.activeElement !== el && state.lastValue !== node.value) {
      el.value = node.value;
    }
    state.lastValue = node.value;
    el.autocomplete = 'off';
    if (node.autocapitalize) el.setAttribute('autocapitalize', node.autocapitalize);
    if (node.autocorrect !== undefined) el.spellcheck = node.autocorrect;
    const placeholderColor = this.resolver.color(node.placeholderColor ?? 'text-tertiary', this.scheme);
    if (placeholderColor) el.style.setProperty('--omni-placeholder', placeholderColor);
  }

  private patchToggle(el: HTMLElement, node: ToggleElement): void {
    el.dataset['on'] = String(node.on);
    let knob = el.firstElementChild as HTMLElement | null;
    if (!knob) {
      knob = document.createElement('div');
      knob.style.cssText = 'border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,0.25);';
      el.appendChild(knob);
    }
    const size = (this.resolver.length('space-32') ?? 32) - 4;
    knob.style.width = px(size);
    knob.style.height = px(size);
    const knobColor = this.resolver.color(node.knobColor ?? 'fill-knob', this.scheme);
    if (knobColor) knob.style.background = knobColor;
  }

  private patchRichText(el: HTMLElement, node: Extract<Element, { kind: 'richText' }>): void {
    const signature = JSON.stringify(node.spans);
    if (el.dataset['signature'] === signature) return;
    el.dataset['signature'] = signature;
    el.replaceChildren();
    for (const span of node.spans) {
      const run = document.createElement('span');
      run.textContent = span.text;
      const font = fontOf(this.resolver, span.textStyle);
      run.style.fontSize = px(font.size);
      run.style.fontWeight = String(font.weight);
      run.style.fontFamily = font.mono ? 'ui-monospace, Menlo, monospace' : 'inherit';
      const color = this.resolver.color(span.color, this.scheme);
      if (color) run.style.color = color;
      el.appendChild(run);
    }
  }

  private patchLazyList(el: HTMLElement, node: LazyListElement, state: NodeState): void {
    const spacer = el.firstElementChild as HTMLElement;
    const layer = spacer.firstElementChild as HTMLElement;
    if (!state.virtual) {
      state.virtual = new VirtualList(el, spacer, layer);
      this.lazyStates.add(state);
    }
    const virtual = state.virtual;
    const estimate = this.resolver.length(node.estimatedRowHeight ?? 'size-row') ?? 52;
    const spacing = this.resolver.length(node.spacing) ?? 0;
    virtual.setGeometry(node.rowCount, estimate, spacing);

    const rows = state.rowMap ?? new Map<number, HTMLElement>();
    const next = new Map<number, HTMLElement>();
    for (const row of node.rows) {
      const existing = rows.get(row.index) ?? null;
      const rowEl = this.renderElement(row.element, existing, { axis: 'vertical', kind: 'lazyList' });
      next.set(row.index, rowEl);
      if (rowEl.parentElement !== layer) layer.appendChild(rowEl);
      rowEl.dataset['index'] = String(row.index);
    }
    for (const [index, rowEl] of rows) {
      if (!next.has(index)) rowEl.remove();
    }
    state.rowMap = next;

    // Position first so rows have a width, then measure, then re-position with
    // the measured heights applied.
    virtual.layout();
    for (const [index, rowEl] of next) {
      const measured = rowEl.offsetHeight;
      if (measured > 0) virtual.measure(index, measured);
    }
    virtual.layout();

    if (typeof node.reveal === 'number') virtual.scrollToIndex(node.reveal);
  }

  /**
   * After a frame lands, ask for rows if the supplied set does not cover the
   * visible window.
   *
   * Two guards keep this from looping: `updateRange` only reports a change
   * once per distinct range, and `rangeBudget` caps how many times a single
   * commit cycle may ask for more rows.
   */
  private scheduleRangeCheck(): void {
    queueMicrotask(() => {
      if (this.rangeBudget <= 0) return;
      for (const state of this.lazyStates) {
        const virtual = state.virtual;
        if (!virtual) continue;
        if (!state.el.isConnected) {
          this.lazyStates.delete(state);
          continue;
        }
        if (!virtual.updateRange()) continue;
        if (this.covers(state, virtual.range)) continue;
        this.rangeBudget -= 1;
        this.emit({ kind: 'range', id: state.key, range: virtual.range, count: 0 });
        return;
      }
    });
  }

  /** True when the rows built this frame already span the visible range. */
  private covers(state: NodeState, range: { first: number; last: number }): boolean {
    const rows = state.rowMap;
    if (!rows || rows.size === 0) return false;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const index of rows.keys()) {
      if (index < min) min = index;
      if (index > max) max = index;
    }
    return min <= range.first && max >= range.last;
  }

  private installBaseStyles(): void {
    if (document.getElementById('omniui-base')) return;
    const style = document.createElement('style');
    style.id = 'omniui-base';
    style.textContent = `
[data-omni-root]{position:relative;overflow:hidden;-webkit-text-size-adjust:100%;user-select:none;-webkit-user-select:none;}
[data-omni-page]{contain:layout style;}
[data-omni-scroll]{scrollbar-width:none;-ms-overflow-style:none;}
[data-omni-scroll]::-webkit-scrollbar{width:0;height:0;display:none;}
[data-omni-id][data-kind="text"]{user-select:text;-webkit-user-select:text;}
[data-omni-id][data-kind="textField"]{user-select:text;-webkit-user-select:text;}
input::placeholder{color:var(--omni-placeholder,#9A9AA1);}
/* A tappable icon is a real <button>: strip the browser's chrome but keep its
   focus behaviour, which is what makes keyboard access work. */
.omni-icon-button{appearance:none;-webkit-appearance:none;background:none;border:0;padding:0;margin:0;
  font:inherit;color:inherit;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}
.omni-icon-button:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:8px;}
[data-omni-action]:active{filter:brightness(0.96);background:var(--omni-pressed-bg,revert);}
@media (prefers-reduced-motion: no-preference){
  [data-omni-action]{transition:transform 120ms ease,filter 120ms ease,background 120ms ease;}
  [data-omni-action]:active{transform:scale(0.97);}
}
@keyframes omni-spin{to{transform:rotate(360deg);}}
`;
    document.head.appendChild(style);
  }
}
