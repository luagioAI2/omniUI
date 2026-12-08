/* End-to-end probe: drives the real app in a real browser and records what
   actually happened. Results land in <body data-probe="...">. */
(() => {
  const steps = [];
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Pages stay mounted while hidden so back-navigation keeps its scroll state,
  // so every query has to be scoped to the visible page.
  const visiblePage = () => document.querySelector('[data-omni-page][data-active="true"]');
  const $ = (selector) => visiblePage()?.querySelector(selector) ?? null;
  const $$ = (selector) => Array.from(visiblePage()?.querySelectorAll(selector) ?? []);
  const record = (name, data) => steps.push({ name, ...data });

  async function waitFor(predicate, label, attempts = 200) {
    for (let i = 0; i < attempts; i += 1) {
      const value = predicate();
      if (value) return value;
      await sleep(30);
    }
    throw new Error(`timeout waiting for ${label}`);
  }

  const page = () => visiblePage()?.getAttribute('data-omni-page');
  const textOf = (selector) => $(selector)?.textContent?.trim() ?? null;
  const bgOf = (selector) => {
    const el = $(selector);
    return el ? getComputedStyle(el).backgroundColor : null;
  };

  async function typeInto(id, value) {
    const input = $(`input[data-omni-id="${id}"]`);
    if (!input) throw new Error(`no input ${id}`);
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(20);
  }

  async function run() {
    await waitFor(() => page() === 'login', 'login page');
    record('boot', { page: page(), nodes: $$('[data-omni-id]').length });

    $('[data-omni-action="submit"]').click();
    await sleep(60);
    record('empty_submit_blocked', {
      page: page(),
      error: textOf('[data-omni-id="error"]'),
    });

    await typeInto('phone', '13800001111');
    $('[data-omni-action="submit"]').click();
    await waitFor(() => page() === 'hall', 'hall page');
    await sleep(120);
    record('login_ok', { page: page() });

    const scroller = $('[data-omni-id="feed"]');
    const rows = () => $$('[data-omni-id="feed"] [data-index]').map((el) => Number(el.dataset.index));
    const initial = rows();
    record('virtual_initial', {
      rows: initial.length,
      first: Math.min(...initial),
      last: Math.max(...initial),
      contentHeight: Math.round(scroller.scrollHeight),
      viewport: Math.round(scroller.clientHeight),
      nodes: $$('[data-omni-id]').length,
    });

    scroller.scrollTop = 900;
    scroller.dispatchEvent(new Event('scroll'));
    await sleep(200);
    const afterScroll = rows();
    record('virtual_scrolled', {
      rows: afterScroll.length,
      first: Math.min(...afterScroll),
      last: Math.max(...afterScroll),
      scrollTop: Math.round(scroller.scrollTop),
      nodes: $$('[data-omni-id]').length,
    });

    $('[data-omni-action="cat:digital"]').click();
    await sleep(150);
    const filtered = rows();
    record('filter_digital', {
      first: Math.min(...filtered),
      last: Math.max(...filtered),
      contentHeight: Math.round($('[data-omni-id="feed"]').scrollHeight),
    });

    $('[data-omni-action="cat:all"]').click();
    await sleep(150);

    const scroller1 = $('[data-omni-id="feed"]');
    scroller1.scrollTop = 240;
    scroller1.dispatchEvent(new Event('scroll'));
    await sleep(200);
    record('scroll_before_create', { scrollTop: Math.round(scroller1.scrollTop) });

    $('[data-omni-action="create"]').click();
    await waitFor(() => page() === 'create', 'create page');
    await sleep(120);
    const pointsBefore = textOf('[data-omni-id="points-value"]');
    record('open_create', { page: page(), points: pointsBefore });

    $('[data-omni-action="style:ink"]').click();
    // Chips animate their fill over 120ms. Sampling inside that window returns an
    // interpolated colour (observed: rgb(86,100,255) vs the real rgb(76,91,255)),
    // which is neither the old value nor the new one.
    await sleep(200);
    // Proves the click actually re-assigned `role`, rather than just counting
    // chips: the selected chip must paint accent, the previous one standard.
    const inkBg = bgOf('[data-omni-action="style:ink"]');
    const auroraBg = bgOf('[data-omni-action="style:aurora"]');
    record('style_switch', {
      ink: inkBg,
      aurora: auroraBg,
      distinct: inkBg !== auroraBg,
      // Compare against the token, not just against each other: two chips could
      // be equally wrong and still be `distinct`.
      inkIsAccent: inkBg === 'rgb(76, 91, 255)',
      emptyState: textOf('[data-omni-id="empty-text"]'),
    });

    $('[data-omni-action="generate"]').click();
    await sleep(60);
    record('generating', {
      spinner: $$('[data-omni-id="spin"]').length,
      label: textOf('[data-omni-action="generate"] [data-omni-id="label"]'),
    });

    await sleep(1300);
    record('generated', {
      points: textOf('[data-omni-id="points-value"]'),
      count: textOf('[data-omni-id="result-count"]'),
      spinner: $$('[data-omni-id="spin"]').length,
      // The caption belongs to the style chosen above, so it also proves the
      // selected style survived the generate round-trip.
      hint: textOf('[data-omni-id="hint"]'),
      emptyState: textOf('[data-omni-id="empty-text"]'),
    });

    // Query by behaviour, not by element kind: the header may render its back
    // affordance as a button or a bare icon, and both must be tappable.
    $('[data-omni-action="back"]').click();
    await waitFor(() => page() === 'hall', 'back to hall');
    await sleep(120);
    record('back_to_hall', {
      page: page(),
      points: textOf('[data-omni-id="points-value"]'),
      scrollKept: Math.round($('[data-omni-id="feed"]').scrollTop),
    });

    const scroller2 = $('[data-omni-id="feed"]');
    record('scrollbar', {
      overflow: scroller2.offsetWidth - scroller2.clientWidth,
      bodyScrollable: document.documentElement.scrollHeight > window.innerHeight + 1,
    });
  }

  run()
    .then(() => {
      document.body.dataset.probe = JSON.stringify(steps);
    })
    .catch((error) => {
      document.body.dataset.probe = JSON.stringify([
        ...steps,
        { name: 'FAILED', message: String(error && error.message ? error.message : error) },
      ]);
    });
})();
