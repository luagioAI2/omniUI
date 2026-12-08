import {
  button,
  divider,
  icon,
  image,
  lazyList,
  overlay,
  spacer,
  stack,
  text,
  type Element,
  type LazyRow,
  type OmniEvent,
  type Page,
  type PageContext,
  type RenderResult,
} from '@omniui/core';
import { CATEGORIES, PRODUCTS, store, type CategoryId, type Product } from '../data.js';

export class HallPage implements Page {
  private filter: CategoryId = store.category;

  private items(): Product[] {
    if (this.filter === 'all') return PRODUCTS;
    return PRODUCTS.filter((product) => product.category === this.filter);
  }

  render(ctx: PageContext): RenderResult {
    const items = this.items();
    const range = ctx.range('feed');

    return {
      title: 'Aurora Store',
      root: stack({
        key: 'page',
        axis: 'vertical',
        background: 'bg-page',
        children: [
          this.header(),
          this.banner(),
          this.categories(),
          lazyList({
            key: 'feed',
            grow: true,
            count: items.length,
            range,
            estimatedRowHeight: 'size-row-product',
            spacing: 'space-12',
            row: (index) => this.productRow(items[index] as Product),
          }),
          divider({ key: 'tab-line', axis: 'horizontal', color: 'separator' }),
          this.tabBar(),
        ],
      }),
    };
  }

  dispatch(event: OmniEvent, ctx: PageContext): void {
    if (event.kind !== 'action') return;

    if (event.id.startsWith('cat:')) {
      this.filter = event.id.slice(4) as CategoryId;
      store.category = this.filter;
      ctx.effect({ kind: 'haptic', style: 'light' });
      return;
    }

    if (event.id === 'create') {
      ctx.push('create');
      return;
    }

    if (event.id.startsWith('item:')) {
      const product = PRODUCTS.find((candidate) => candidate.id === event.id.slice(5));
      if (product) {
        ctx.effect({ kind: 'toast', text: `已加入心愿单 · ${product.name}`, icon: 'check' });
      }
    }
  }

  private header(): Element {
    return stack({
      key: 'header',
      axis: 'horizontal',
      crossAlignment: 'center',
      spacing: 'space-12',
      padding: { top: 'space-12', leading: 'space-20', bottom: 'space-12', trailing: 'space-20' },
      children: [
        stack({
          key: 'greet',
          axis: 'vertical',
          grow: true,
          spacing: 'space-2',
          children: [
            text({ key: 'hello', text: '下午好', textStyle: 'caption', color: 'text-secondary' }),
            text({ key: 'who', text: '阿墨', textStyle: 'heading' }),
          ],
        }),
        stack({
          key: 'points',
          axis: 'horizontal',
          crossAlignment: 'center',
          spacing: 'space-6',
          background: 'accent-soft',
          radius: 'radius-pill',
          padding: { top: 'space-8', leading: 'space-12', bottom: 'space-8', trailing: 'space-14' },
          children: [
            icon({ key: 'icon', icon: 'sparkles', size: 'size-icon-sm', color: 'accent' }),
            text({ key: 'points-value', text: String(store.points), textStyle: 'label', color: 'accent' }),
            text({ key: 'unit', text: '积分', textStyle: 'caption', color: 'accent' }),
          ],
        }),
      ],
    });
  }

  private banner(): Element {
    return stack({
      key: 'bannerWrap',
      axis: 'vertical',
      padding: { leading: 'space-20', trailing: 'space-20' },
      children: [
        overlay({
          key: 'banner',
          height: 'size-banner',
          radius: 'radius-banner',
          children: [
            image({ key: 'art', src: './assets/ai-aurora.jpg', fit: 'cover' }),
            stack({
              key: 'scrim',
              axis: 'vertical',
              background: 'bg-scrim',
              mainAlignment: 'end',
              crossAlignment: 'start',
              spacing: 'space-4',
              padding: { top: 'space-16', leading: 'space-18', bottom: 'space-16', trailing: 'space-18' },
              children: [
                text({ key: 'title', text: 'AI 创作已上线', textStyle: 'headline', color: 'text-on-fill' }),
                text({
                  key: 'sub',
                  text: '选一个风格，20 积分生成一张',
                  textStyle: 'caption',
                  color: 'text-on-fill',
                }),
                stack({
                  key: 'cta',
                  axis: 'horizontal',
                  background: 'bg-surface',
                  radius: 'radius-pill',
                  padding: { top: 'space-8', leading: 'space-14', bottom: 'space-8', trailing: 'space-16' },
                  action: 'create',
                  children: [
                    icon({ key: 'cta-icon', icon: 'wand', size: 'size-icon-sm', color: 'accent' }),
                    text({ key: 'cta-label', text: '去创作', textStyle: 'label', color: 'text-primary' }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  }

  private categories(): Element {
    return stack({
      key: 'cats',
      axis: 'horizontal',
      spacing: 'space-8',
      padding: { top: 'space-4', leading: 'space-20', bottom: 'space-4', trailing: 'space-20' },
      children: CATEGORIES.map((category) => {
        const active = category.id === this.filter;
        return button({
          key: `cat-${category.id}`,
          label: category.label,
          role: active ? 'primary' : 'standard',
          textStyle: 'label',
          hitSize: 'size-chip',
          action: `cat:${category.id}`,
        });
      }),
    });
  }

  private productRow(product: Product): LazyRow['element'] {
    return stack({
      key: `item-${product.id}`,
      axis: 'horizontal',
      spacing: 'space-12',
      background: 'bg-surface',
      radius: 'radius-card',
      padding: { top: 'space-10', leading: 'space-10', bottom: 'space-10', trailing: 'space-14' },
      action: `item:${product.id}`,
      children: [
        image({
          key: 'thumb',
          src: product.image,
          width: 'size-thumb',
          height: 'size-thumb',
          radius: 'radius-tile',
          fit: 'cover',
        }),
        stack({
          key: 'info',
          axis: 'vertical',
          grow: true,
          spacing: 'space-4',
          mainAlignment: 'center',
          children: [
            text({ key: 'name', text: product.name, textStyle: 'row-title', maxLines: 1 }),
            text({
              key: 'blurb',
              text: product.blurb,
              textStyle: 'caption',
              color: 'text-secondary',
              maxLines: 1,
            }),
            stack({
              key: 'price',
              axis: 'horizontal',
              crossAlignment: 'center',
              spacing: 'space-8',
              children: [
                text({
                  key: 'cash',
                  text: `¥${product.price}`,
                  textStyle: 'price-tag',
                  color: 'price',
                }),
                spacer({ key: 'gap' }),
                text({
                  key: 'pts',
                  text: `${product.points} 积分`,
                  textStyle: 'caption',
                  color: 'text-tertiary',
                }),
              ],
            }),
          ],
        }),
      ],
    });
  }

  private tabBar(): Element {
    const tab = (key: string, label: string, iconName: string, action: string, active: boolean): Element =>
      button({
        key,
        label,
        icon: iconName,
        role: active ? 'plain' : 'plain',
        color: active ? 'accent' : 'text-tertiary',
        textStyle: 'label',
        action,
        grow: true,
        background: 'bg-surface',
      });

    return stack({
      key: 'tabs',
      axis: 'horizontal',
      height: 'size-tab',
      screenEdges: 'bottom',
      spacing: 'space-8',
      background: 'bg-surface',
      padding: { leading: 'space-20', trailing: 'space-20' },
      children: [
        tab('tab-mall', '商城', 'home', 'noop', true),
        tab('tab-ai', '创作', 'sparkles', 'create', false),
      ],
    });
  }
}
