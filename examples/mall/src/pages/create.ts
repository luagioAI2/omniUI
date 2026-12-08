import {
  button,
  card,
  icon,
  image,
  spacer,
  spinner,
  stack,
  text,
  textField,
  type Element,
  type OmniEvent,
  type Page,
  type PageContext,
  type RenderResult,
} from '@omniui/core';
import { AI_STYLES, COST_PER_IMAGE, store, type AiStyle } from '../data.js';

/**
 * AI creation.
 *
 * Shows three things the old absolute-coordinate model could not do without
 * hand-rolled bookkeeping: a real spinner while work is in flight, a button
 * that disables itself, and text that wraps to whatever height it needs.
 */
export class CreatePage implements Page {
  private busy = false;
  private note = '';

  render(_ctx: PageContext): RenderResult {
    const style = AI_STYLES.find((candidate) => candidate.id === store.style) ?? (AI_STYLES[0] as AiStyle);

    return {
      title: 'AI 创作',
      root: stack({
        key: 'page',
        axis: 'vertical',
        background: 'bg-page',
        children: [
          this.topBar(),
          stack({
            key: 'body',
            axis: 'vertical',
            grow: true,
            spacing: 'space-16',
            padding: { top: 'space-4', leading: 'space-20', bottom: 'space-24', trailing: 'space-20' },
            children: [
              card({
                key: 'form',
                axis: 'vertical',
                spacing: 'space-10',
                shadow: 'shadow-card',
                children: [
                  text({ key: 'label-prompt', text: '描述画面', textStyle: 'label', color: 'text-secondary' }),
                  textField({
                    key: 'prompt',
                    value: store.prompt,
                    placeholder: '例如：赛博城市上空的极光',
                    changeAction: 'prompt',
                  }),
                  text({ key: 'label-style', text: '风格', textStyle: 'label', color: 'text-secondary' }),
                  stack({
                    key: 'styles',
                    axis: 'horizontal',
                    spacing: 'space-8',
                    children: AI_STYLES.map((option) =>
                      button({
                        key: `style-${option.id}`,
                        label: option.label,
                        role: option.id === store.style ? 'primary' : 'standard',
                        textStyle: 'label',
                        hitSize: 'size-chip',
                        action: `style:${option.id}`,
                      }),
                    ),
                  }),
                ],
              }),
              button({
                key: 'generate',
                label: this.busy ? '生成中…' : '生成图片',
                icon: 'wand',
                role: 'primary',
                action: 'generate',
                enabled: !this.busy,
              }),
              text({
                key: 'cost',
                text: this.note || `本次消耗 ${COST_PER_IMAGE} 积分 · 当前 ${store.points}`,
                textStyle: 'caption',
                color: this.note ? 'price' : 'text-tertiary',
                textAlignment: 'center',
              }),
              card({
                key: 'result',
                axis: 'vertical',
                spacing: 'space-12',
                shadow: 'shadow-card',
                children: [
                  stack({
                    key: 'result-head',
                    axis: 'horizontal',
                    crossAlignment: 'center',
                    spacing: 'space-8',
                    children: [
                      text({ key: 'result-title', text: '生成结果', textStyle: 'subhead' }),
                      spacer({ key: 'gap' }),
                      text({
                        key: 'result-count',
                        text: `累计 ${store.generated} 张`,
                        textStyle: 'caption',
                        color: 'text-tertiary',
                      }),
                    ],
                  }),
                  this.preview(style),
                  ...(store.generated > 0 && !this.busy
                    ? [
                        text({
                          key: 'hint',
                          text: style.hint,
                          textStyle: 'caption',
                          color: 'text-secondary',
                          textAlignment: 'center',
                        }),
                      ]
                    : []),
                ],
              }),
            ],
          }),
        ],
      }),
    };
  }

  dispatch(event: OmniEvent, ctx: PageContext): void {
    if (event.kind === 'change' && event.id === 'prompt') {
      store.prompt = event.value;
      return;
    }

    if (event.kind === 'timer' && event.id === 'generate') {
      this.busy = false;
      store.points -= COST_PER_IMAGE;
      store.generated += 1;
      this.note = '';
      ctx.effect({ kind: 'haptic', style: 'success' });
      return;
    }

    if (event.kind !== 'action') return;

    if (event.id === 'back') {
      ctx.pop();
      return;
    }

    if (event.id.startsWith('style:')) {
      store.style = event.id.slice(6);
      this.note = '';
      return;
    }

    if (event.id === 'generate') {
      if (this.busy) return;
      if (store.points < COST_PER_IMAGE) {
        this.note = `积分不足，还差 ${COST_PER_IMAGE - store.points}`;
        ctx.effect({ kind: 'toast', text: this.note, icon: 'warning' });
        return;
      }
      this.busy = true;
      this.note = '';
      ctx.startTimer('generate', 900);
    }
  }

  /**
   * Three states, one function. Before the first run there is nothing to show,
   * so the card says so instead of passing off the style's sample image as a
   * result the user generated.
   */
  private preview(style: AiStyle): Element {
    if (this.busy) {
      return stack({
        key: 'preview',
        axis: 'vertical',
        height: 'size-hero',
        mainAlignment: 'center',
        crossAlignment: 'center',
        background: 'fill-secondary',
        radius: 'radius-tile',
        children: [spinner({ key: 'spin', size: 'size-spinner-page', color: 'accent' })],
      });
    }
    if (store.generated === 0) {
      return stack({
        key: 'preview',
        axis: 'vertical',
        height: 'size-hero',
        mainAlignment: 'center',
        crossAlignment: 'center',
        spacing: 'space-8',
        background: 'fill-secondary',
        radius: 'radius-tile',
        children: [
          icon({ key: 'empty-icon', icon: 'image', size: 'size-icon-lg', color: 'text-tertiary' }),
          text({ key: 'empty-text', text: '还没有生成结果', textStyle: 'caption', color: 'text-tertiary' }),
        ],
      });
    }
    return image({
      key: 'preview',
      src: style.image,
      height: 'size-hero',
      radius: 'radius-tile',
      fit: 'cover',
    });
  }

  private topBar(): Element {
    return stack({
      key: 'topbar',
      axis: 'horizontal',
      crossAlignment: 'center',
      spacing: 'space-8',
      padding: { top: 'space-10', leading: 'space-12', bottom: 'space-10', trailing: 'space-20' },
      children: [
        button({ key: 'back', icon: 'back', role: 'plain', color: 'text-primary', action: 'back' }),
        text({ key: 'title', text: 'AI 创作', textStyle: 'headline' }),
        spacer({ key: 'gap' }),
        text({
          key: 'points-value',
          text: `${store.points} 积分`,
          textStyle: 'label',
          color: 'accent',
        }),
      ],
    });
  }
}
