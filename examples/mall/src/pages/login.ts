import {
  button,
  card,
  image,
  stack,
  text,
  textField,
  type Element,
  type OmniEvent,
  type Page,
  type PageContext,
  type RenderResult,
} from '@omniui/core';

/**
 * Login.
 *
 * Note what is absent: no widths, no heights, no font sizes, no colours.
 * The page describes structure and intent; the renderer resolves the rest.
 */
export class LoginPage implements Page {
  private phone = '';
  private code = '';
  private error = '';

  render(_ctx: PageContext): RenderResult {
    const fields: Element[] = [
      textField({
        key: 'phone',
        value: this.phone,
        placeholder: '手机号',
        keyboard: 'phone',
        changeAction: 'phone',
      }),
      textField({
        key: 'code',
        value: this.code,
        placeholder: '验证码（演示可留空）',
        keyboard: 'number',
        changeAction: 'code',
      }),
    ];

    if (this.error) {
      fields.push(
        text({
          key: 'error',
          text: this.error,
          textStyle: 'footnote',
          color: 'price',
        }),
      );
    }

    return {
      title: 'Aurora Store',
      root: stack({
        key: 'page',
        axis: 'vertical',
        background: 'bg-page',
        children: [
          image({ key: 'hero', src: './assets/ai-aurora.jpg', height: 'size-hero', fit: 'cover' }),
          stack({
            key: 'content',
            axis: 'vertical',
            grow: true,
            spacing: 'space-20',
            padding: { top: 'space-24', leading: 'space-20', bottom: 'space-24', trailing: 'space-20' },
            children: [
              stack({
                key: 'block',
                axis: 'vertical',
                grow: true,
                mainAlignment: 'center',
                spacing: 'space-20',
                children: [
                  stack({
                    key: 'brand',
                    axis: 'vertical',
                    spacing: 'space-6',
                    children: [
                      text({ key: 'name', text: 'Aurora Store', textStyle: 'title' }),
                      text({
                        key: 'tagline',
                        text: '积分兑换 · AI 创作 · 一站完成',
                        textStyle: 'footnote',
                        color: 'text-secondary',
                      }),
                    ],
                  }),
                  card({
                    key: 'form',
                    axis: 'vertical',
                    spacing: 'space-14',
                    padding: {
                      top: 'space-20',
                      leading: 'space-18',
                      bottom: 'space-20',
                      trailing: 'space-18',
                    },
                    shadow: 'shadow-card',
                    children: [
                      text({ key: 'form-title', text: '手机号登录', textStyle: 'headline' }),
                      ...fields,
                      button({
                        key: 'submit',
                        label: '登录',
                        role: 'primary',
                        action: 'submit',
                      }),
                    ],
                  }),
                ],
              }),
              text({
                key: 'terms',
                text: '登录即代表同意《用户协议》与《隐私政策》',
                textStyle: 'caption',
                color: 'text-tertiary',
                textAlignment: 'center',
              }),
            ],
          }),
        ],
      }),
    };
  }

  dispatch(event: OmniEvent, ctx: PageContext): void {
    if (event.kind === 'change') {
      if (event.id === 'phone') this.phone = event.value;
      if (event.id === 'code') this.code = event.value;
      this.error = '';
      return;
    }

    if (event.kind === 'action' && event.id === 'submit') {
      const phone = this.phone.trim();
      if (phone.length < 6) {
        this.error = '请输入正确的手机号';
        return;
      }
      this.error = '';
      ctx.effect({ kind: 'haptic', style: 'light' });
      ctx.push('hall');
    }
  }
}
